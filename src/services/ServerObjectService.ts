import DataLoader from 'dataloader';
import { Service } from 'typedi';
import { chunk } from 'lodash';

import { ServerObject, TAG_TO_TYPE_MAP } from '../types';
import { PlayerCreatureObject } from '../types/PlayerCreatureObject';
import TAGIFY from '../utils/tagify';
import { ORA_QUERY_TIMEOUT_MS } from '../config';

import knexDb from './db';
import { withDefaultDbCallTimeout } from './dbCallTimeout';
import { TangibleObjectRecord } from './TangibleObjectService';

/**
 * Derived from objects.tab
 *
 * See {@link ServerObject} for descriptions of each field.
 */
interface ServerObjectRecord {
  OBJECT_ID: number;
  X: number | null;
  Y: number | null;
  Z: number | null;
  QUATERNION_W: number | null;
  QUATERNION_X: number | null;
  QUATERNION_Y: number | null;
  QUATERNION_Z: number | null;
  NODE_X: number | null;
  NODE_Y: number | null;
  NODE_Z: number | null;
  TYPE_ID: number | null;
  SCENE_ID: string | null;
  CONTROLLER_TYPE: number | null;
  DELETED: number | null;
  OBJECT_NAME: string | null;
  VOLUME: number | null;
  CONTAINED_BY: string | null;
  SLOT_ARRANGEMENT: number | null;
  PLAYER_CONTROLLED: string | null;
  CACHE_VERSION: number | null;
  LOAD_CONTENTS: string | null;
  CASH_BALANCE: number | null;
  BANK_BALANCE: number | null;
  COMPLEXITY: number | null;
  NAME_STRING_TABLE: string | null;
  NAME_STRING_TEXT: string | null;
  OBJECT_TEMPLATE_ID: number | null;
  STATIC_ITEM_NAME: string | null;
  STATIC_ITEM_VERSION: number | null;
  CONVERSION_ID: number | null;
  DELETED_DATE: Date | null;
  LOAD_WITH: string | null;
  SCRIPT_LIST: string | null;
  OBJECT_SCALE: number | null;
}

/**
 * Values of OBJECTS.DELETED, from DeleteReasons in the game server's ServerObject.h.
 */
const DELETE_REASON = {
  NOT_DELETED: 0,
  CHARACTER_DELETED: 6,
  CONTAINER_DELETED: 7,
  HOUSE: 13,
} as const;

/**
 * CONNECT BY condition for `pruneDeleted`: walk live rows and rows deleted with their container. House and
 * CharacterDeleted cascades keep the container's reason instead of using ContainerDeleted.
 */
const PRUNE_DELETED_WALK_CONDITION =
  `(NVL(DELETED, ${DELETE_REASON.NOT_DELETED}) IN (${DELETE_REASON.NOT_DELETED}, ${DELETE_REASON.CONTAINER_DELETED})` +
  ` OR (DELETED IN (${DELETE_REASON.CHARACTER_DELETED}, ${DELETE_REASON.HOUSE}) AND DELETED = PRIOR DELETED))`;

interface GetManyFilters {
  excludeDeleted?: boolean;
  limit?: number;
  containedById: string;
  containedByIdRecursive: string;
  /** Only used with `containedByIdRecursive`: see {@link PRUNE_DELETED_WALK_CONDITION}. */
  pruneDeleted?: boolean;
  loadsWithIds: string[];
  searchText: string;
  objectIds: string[];
  ownedBy: string[];
  objectTypes: number[] | null;
}

@Service()
export class ServerObjectService {
  private db = knexDb;

  prepareManyQuery(filters: Partial<GetManyFilters>) {
    const query = this.db.select().from<ServerObjectRecord>('OBJECTS');

    if (filters.containedById) {
      query.andWhere('CONTAINED_BY', '=', filters.containedById);
    }

    if (filters.containedByIdRecursive) {
      // Excludes creatures and vendors below the root, but not the root itself.
      const walkConditions = [
        'PRIOR OBJECT_ID = CONTAINED_BY',
        `TYPE_ID != ${TAGIFY('CREO')}`,
        "NOT script_list LIKE '%terminal.vendor%'",
      ];

      if (filters.pruneDeleted) walkConditions.push(PRUNE_DELETED_WALK_CONDITION);

      query
        .whereRaw(
          `OBJECT_ID in (SELECT OBJECT_ID FROM SWG.OBJECTS CONNECT BY ${walkConditions.join(' AND ')} START WITH OBJECT_ID = ?)`,
          filters.containedByIdRecursive
        )
        // Exclude the object we're directly searching for - we only want the children
        .andWhereNot('OBJECT_ID', filters.containedByIdRecursive);
    }

    if (filters.loadsWithIds) {
      query.whereIn('LOAD_WITH', filters.loadsWithIds);
    }

    if (filters.objectIds) {
      query.andWhere(qb => {
        if (!filters.objectIds) return;

        // Always include at least one `whereIn` clause if objectIds is provided.
        // This clause should never return an item.
        qb.orWhereIn('OBJECTS.OBJECT_ID', ['-1']);

        // Keep number of items in each `whereIn` below 1000 because of Oracle Limit.
        const objectIdParts = chunk(filters.objectIds, 999);

        objectIdParts.forEach(objectIdsPart => {
          qb.orWhereIn('OBJECTS.OBJECT_ID', objectIdsPart);
        });
      });
    }

    if (filters.ownedBy) {
      query
        .innerJoin<TangibleObjectRecord>('TANGIBLE_OBJECTS', 'OBJECTS.OBJECT_ID', 'TANGIBLE_OBJECTS.OBJECT_ID')
        .whereIn('OWNER_ID', filters.ownedBy);
    }

    if (filters.objectTypes) {
      query.whereIn('TYPE_ID', filters.objectTypes);
    }

    if (filters.searchText) {
      const searchText = filters.searchText.trim();

      query
        .where(wb => {
          wb.where('OBJECT_ID', '=', searchText)
            .orWhere('CONTAINED_BY', '=', searchText)
            .orWhere('LOAD_WITH', '=', searchText);
        })
        // Poor man's sort to put the actual OID at the top of the results
        .orderByRaw('case when OBJECT_ID = ? then 1 else 2 end, OBJECT_ID', [searchText]);
    }

    if (filters.excludeDeleted) {
      query.whereNull('DELETED_DATE');
    }

    return query;
  }

  getMany(filters: Partial<GetManyFilters>) {
    const query = this.prepareManyQuery(filters).limit(filters.limit ?? 50);

    return ServerObjectService.limitRecursiveWalk(filters, () =>
      query.then(records => records.map(ServerObjectService.convertRecordToObject))
    );
  }

  countMany(filters: Partial<GetManyFilters>) {
    const query = this.prepareManyQuery(filters).count('OBJECT_ID', { as: 'count' });

    return ServerObjectService.limitRecursiveWalk(filters, () => query.then(rows => Number(rows[0].count)));
  }

  /** The recursive walk gets the query time limit unless the caller has already set one. */
  private static limitRecursiveWalk<T>(filters: Partial<GetManyFilters>, run: () => Promise<T>): Promise<T> {
    return filters.containedByIdRecursive ? withDefaultDbCallTimeout(ORA_QUERY_TIMEOUT_MS, run) : run();
  }

  private static convertRecordToObject(record: ServerObjectRecord): Omit<ServerObject, 'contents' | 'objVars'> {
    // Refine the type based on the TYPE_ID column.
    let objectSubClass = (record.TYPE_ID && TAG_TO_TYPE_MAP[record.TYPE_ID]) || ServerObject;

    if (record.TYPE_ID === TAGIFY('CREO') && record.PLAYER_CONTROLLED === 'Y') {
      objectSubClass = PlayerCreatureObject;
    }

    return Object.assign(new objectSubClass(), {
      id: String(record.OBJECT_ID),
      name: record.OBJECT_NAME,
      location: [record.X, record.Y, record.Z],
      rotation: [record.QUATERNION_W, record.QUATERNION_X, record.QUATERNION_Y, record.QUATERNION_Z],
      nodeLocation: [record.NODE_X, record.NODE_Y, record.NODE_Z],
      typeId: record.TYPE_ID,
      scene: record.SCENE_ID,
      controllerType: record.CONTROLLER_TYPE,
      deletionReason: record.DELETED,
      deletionDate: record.DELETED_DATE?.toISOString(),
      volume: record.VOLUME,
      containedById: record.CONTAINED_BY,
      slotArrangement: record.SLOT_ARRANGEMENT,
      playerControlled: record.PLAYER_CONTROLLED === 'Y',
      cacheVersion: record.CACHE_VERSION,
      loadContents: record.LOAD_CONTENTS === 'Y',
      cashBalance: record.CASH_BALANCE,
      bankBalance: record.BANK_BALANCE,
      complexity: record.COMPLEXITY,
      nameStringTable: record.NAME_STRING_TABLE,
      nameStringText: record.NAME_STRING_TEXT,
      templateId: record.OBJECT_TEMPLATE_ID,
      staticItemName: record.STATIC_ITEM_NAME,
      staticItemVersion: record.STATIC_ITEM_VERSION,
      conversionId: record.CONVERSION_ID,
      loadWithId: record.LOAD_WITH,
      scriptList: record.SCRIPT_LIST?.split(':').filter(Boolean) ?? null,
    });
  }

  private dataloader = new DataLoader(ServerObjectService.batchFunction, { cache: false, maxBatchSize: 999 });
  getOne = this.dataloader.load.bind(this.dataloader);

  static async batchFunction(keys: readonly string[]) {
    const results = await knexDb.select().from<ServerObjectRecord>('OBJECTS').whereIn('OBJECT_ID', keys);

    const byId = new Map(results.map(result => [String(result.OBJECT_ID), result]));
    return keys.map(key => {
      const foundRecord = byId.get(String(key));

      return foundRecord ? ServerObjectService.convertRecordToObject(foundRecord) : null;
    });
  }
}
