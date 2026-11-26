import { Arg, Int, Query, Resolver, ID, Field, ObjectType, Authorized } from 'type-graphql';
import { Inject, Service } from 'typedi';

import { ServerObjectService } from '../services/ServerObjectService';
import { PlayerCreatureObjectService } from '../services/PlayerCreatureObjectService';
import { ResourceTypeService } from '../services/ResourceTypeService';
import { IServerObject, UnenrichedServerObject, Account, PlayerCreatureObject } from '../types';
import { ResourceType, ResourceTypeResult } from '../types/ResourceType';
import TAGIFY from '../utils/tagify';

import { PRUNE_DELETED_DESCRIPTION } from './ServerObjectResolver';

import { PERMISSIONS } from '@core/auth';

@ObjectType()
class RecentLoginsResult {
  @Field(() => Int)
  totalResults: number;

  @Field(() => [PlayerCreatureObject])
  @Authorized([PERMISSIONS.OBJECTS_READ])
  results: PlayerCreatureObject[];
}

const CONTAINED_BY_ID_RECURSIVE_DESCRIPTION =
  'Return everything below this object in the containment tree, not including the object itself. Creatures and ' +
  'vendors below it are left out along with their contents, but the object itself is not checked: a creature or ' +
  'vendor here returns all of its contents, so check its type first. `excludeDeleted` and `limit` apply after the ' +
  'walk, so use `pruneDeleted` to keep it small. Each database round trip is limited to ORA_QUERY_TIMEOUT_MS ' +
  '(15 s by default); a walk that runs over is cancelled and fails with a DB_QUERY_TIMEOUT error.';

@Service()
@Resolver()
export class RootResolver {
  @Inject()
  private readonly objectService: ServerObjectService;
  @Inject()
  private readonly resourceTypeService: ResourceTypeService;
  @Inject()
  private readonly playerCreatureService: PlayerCreatureObjectService;

  @Query(() => IServerObject, { nullable: true })
  @Authorized([PERMISSIONS.OBJECTS_READ])
  object(@Arg('objectId', { nullable: false }) objectId: string): Promise<Partial<IServerObject> | null> {
    return this.objectService.getOne(objectId);
  }

  @Query(() => [IServerObject], { nullable: true })
  @Authorized([PERMISSIONS.OBJECTS_READ])
  objects(
    @Arg('limit', () => Int, { defaultValue: 50 }) limit: number,
    @Arg('excludeDeleted', { defaultValue: false }) excludeDeleted: boolean,
    @Arg('objectIds', () => [ID], { nullable: true }) objectIds?: string[],
    @Arg('loadsWithIds', () => [ID], { nullable: true }) loadsWithIds?: string[],
    @Arg('containedByIdRecursive', () => ID, { nullable: true, description: CONTAINED_BY_ID_RECURSIVE_DESCRIPTION })
    containedByIdRecursive?: string,
    @Arg('searchText', { nullable: true }) searchText?: string,
    @Arg('pruneDeleted', {
      defaultValue: false,
      description: `Only applies with \`containedByIdRecursive\`. ${PRUNE_DELETED_DESCRIPTION}`,
    })
    pruneDeleted?: boolean
  ): Promise<Partial<UnenrichedServerObject[]> | null> {
    return this.objectService.getMany({
      searchText,
      limit,
      excludeDeleted,
      objectIds,
      loadsWithIds,
      containedByIdRecursive,
      pruneDeleted,
    });
  }

  @Query(() => Account, { nullable: true })
  @Authorized([PERMISSIONS.ACCOUNTS_READ, PERMISSIONS.OBJECTS_READ])
  account(@Arg('stationId', { nullable: false }) accountId: string) {
    return Object.assign(new Account(), {
      id: parseInt(accountId),
    });
  }

  @Query(() => ResourceTypeResult)
  @Authorized([PERMISSIONS.RESOURCES_READ])
  async resources(
    @Arg('limit', () => Int, { defaultValue: 50 }) limit: number,
    @Arg('offset', () => Int, { defaultValue: 0 }) offset: number
  ) {
    const filters = { limit, offset };

    const [count, results] = await Promise.all([
      this.resourceTypeService.countMany(filters),
      this.resourceTypeService.getMany(filters),
    ]);

    return {
      totalResults: count,
      results,
    };
  }

  @Query(() => ResourceType, { nullable: true })
  @Authorized([PERMISSIONS.RESOURCES_READ])
  resource(@Arg('resourceId', { nullable: false }) id: string) {
    return this.resourceTypeService.getOne(id);
  }

  @Query(() => RecentLoginsResult)
  @Authorized([PERMISSIONS.LOGINS_READ])
  async recentLogins(
    @Arg('limit', () => Int, { defaultValue: 1000 }) limit: number,
    @Arg('offset', () => Int, { defaultValue: 0 }) offset: number,
    @Arg('durationSeconds', () => Int, { defaultValue: 10 * 60 }) durationSeconds: number
  ): Promise<RecentLoginsResult> {
    if (limit > 1000 || limit < 0) throw new Error('Bad `limit` argument');
    if (offset < 0) throw new Error('Bad `offset` argument');

    const results = await this.playerCreatureService.getRecentlyLoggedInCharacters(durationSeconds);

    const limitedResults = results.slice(offset, offset + limit);

    const objects = (await this.objectService.getMany({
      objectIds: limitedResults.map(r => r.CHARACTER_OBJECT.toString()),
      objectTypes: [TAGIFY('CREO')],
      limit,
    })) as PlayerCreatureObject[];

    return {
      totalResults: results.length,
      results: objects,
    };
  }
}
