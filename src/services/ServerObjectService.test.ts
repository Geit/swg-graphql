import { describe, it, expect, vi, beforeEach } from 'vitest';

import { ORA_QUERY_TIMEOUT_MS } from '../config';

import { ServerObjectService } from './ServerObjectService';
import { getDbCallTimeout, withDbCallTimeout } from './dbCallTimeout';
import { tracker } from './__mocks__/db';

vi.mock('./db');

// Mock tagify
vi.mock('../utils/tagify', () => ({
  default: vi.fn((tag: string) => {
    const tagMap: Record<string, number> = { CREO: 1129465679 };
    return tagMap[tag] || 0;
  }),
}));

describe('ServerObjectService', () => {
  let service: ServerObjectService;

  beforeEach(() => {
    tracker.reset();
    service = new ServerObjectService();
  });

  describe('getMany', () => {
    it('should query OBJECTS table with default limit', async () => {
      tracker.on.select('OBJECTS').response([]);

      const result = await service.getMany({});

      expect(result).toEqual([]);
    });

    it('should apply custom limit', async () => {
      tracker.on.select('OBJECTS').response([]);

      await service.getMany({ limit: 10 });

      const query = tracker.history.select[0];
      expect(query.sql).toContain('limit');
      expect(query.bindings).toContain(10);
    });

    it('should filter by containedById', async () => {
      tracker.on.select('OBJECTS').response([]);

      await service.getMany({ containedById: '12345' });

      const query = tracker.history.select[0];
      expect(query.sql).toContain('CONTAINED_BY');
      expect(query.bindings).toContain('12345');
    });

    it('should filter by excludeDeleted', async () => {
      tracker.on.select('OBJECTS').response([]);

      await service.getMany({ excludeDeleted: true });

      const query = tracker.history.select[0];
      expect(query.sql).toContain('DELETED');
    });

    it('should filter by objectTypes', async () => {
      tracker.on.select('OBJECTS').response([]);

      await service.getMany({ objectTypes: [1, 2, 3] });

      const query = tracker.history.select[0];
      expect(query.sql).toContain('TYPE_ID');
      expect(query.bindings).toEqual(expect.arrayContaining([1, 2, 3]));
    });

    it('should convert records to ServerObject format', async () => {
      const mockResults = [
        {
          OBJECT_ID: 12345,
          X: 100.5,
          Y: 200.5,
          Z: 300.5,
          QUATERNION_W: 1,
          QUATERNION_X: 0,
          QUATERNION_Y: 0,
          QUATERNION_Z: 0,
          NODE_X: 10,
          NODE_Y: 20,
          NODE_Z: 30,
          TYPE_ID: 1129465679,
          SCENE_ID: 'tatooine',
          CONTROLLER_TYPE: 1,
          DELETED: null,
          OBJECT_NAME: 'Test Object',
          VOLUME: 1,
          CONTAINED_BY: '111',
          SLOT_ARRANGEMENT: 0,
          PLAYER_CONTROLLED: 'N',
          CACHE_VERSION: 1,
          LOAD_CONTENTS: 'Y',
          CASH_BALANCE: 100,
          BANK_BALANCE: 1000,
          COMPLEXITY: 1,
          NAME_STRING_TABLE: 'obj_n',
          NAME_STRING_TEXT: 'object',
          OBJECT_TEMPLATE_ID: 12345,
          STATIC_ITEM_NAME: null,
          STATIC_ITEM_VERSION: null,
          CONVERSION_ID: null,
          DELETED_DATE: null,
          LOAD_WITH: '222',
          SCRIPT_LIST: 'script1:script2:',
          OBJECT_SCALE: 1.0,
        },
      ];
      tracker.on.select('OBJECTS').response(mockResults);

      const result = await service.getMany({});

      expect(result).toHaveLength(1);
      expect(result[0].id).toBe('12345');
      expect(result[0].location).toEqual([100.5, 200.5, 300.5]);
      expect(result[0].scene).toBe('tatooine');
      expect(result[0].scriptList).toEqual(['script1', 'script2']);
    });
  });

  describe('containedByIdRecursive', () => {
    /** The CONNECT BY clause of the recursive subquery, i.e. the conditions each walked row must meet. */
    const walkConditions = (sql: string) => sql.slice(sql.indexOf('CONNECT BY'), sql.indexOf('START WITH'));

    it('should walk the containment tree below the root, leaving out creatures and vendors', async () => {
      tracker.on.select('OBJECTS').response([]);

      await service.getMany({ containedByIdRecursive: '12345' });

      const query = tracker.history.select[0];
      expect(walkConditions(query.sql)).toBe(
        "CONNECT BY PRIOR OBJECT_ID = CONTAINED_BY AND TYPE_ID != 1129465679 AND NOT script_list LIKE '%terminal.vendor%' "
      );
      expect(query.sql).toContain('START WITH OBJECT_ID = ?)');
      // Once for START WITH, once to leave the root itself out of the results
      expect(query.bindings.filter(binding => binding === '12345')).toHaveLength(2);
    });

    it('should walk deleted objects by default', async () => {
      tracker.on.select('OBJECTS').response([]);

      await service.getMany({ containedByIdRecursive: '12345', excludeDeleted: true });

      const query = tracker.history.select[0];
      expect(walkConditions(query.sql)).not.toContain('DELETED');
      // excludeDeleted only filters the results, after the walk
      expect(query.sql).toContain('"DELETED_DATE" is null');
    });

    it('should only walk live objects and those deleted with their container when pruneDeleted is set', async () => {
      tracker.on.select('OBJECTS').response([]);

      await service.getMany({ containedByIdRecursive: '12345', pruneDeleted: true });

      const walk = walkConditions(tracker.history.select[0].sql);
      expect(walk).toContain('TYPE_ID != 1129465679');
      expect(walk).toContain('AND (NVL(DELETED, 0) IN (0, 7) OR (DELETED IN (6, 13) AND DELETED = PRIOR DELETED))');
    });

    it('should ignore pruneDeleted without containedByIdRecursive', async () => {
      tracker.on.select('OBJECTS').response([]);

      await service.getMany({ containedById: '12345', pruneDeleted: true });

      expect(tracker.history.select[0].sql).not.toContain('DELETED');
    });

    it('should run the walk under the query time limit', async () => {
      let limitDuringQuery: number | undefined;
      tracker.on.select('OBJECTS').response(() => {
        limitDuringQuery = getDbCallTimeout();
        return [];
      });

      await service.getMany({ containedByIdRecursive: '12345' });

      expect(ORA_QUERY_TIMEOUT_MS).toBeGreaterThan(0);
      expect(limitDuringQuery).toBe(ORA_QUERY_TIMEOUT_MS);
    });

    it('should keep a limit the caller has already set', async () => {
      let limitDuringQuery: number | undefined;
      tracker.on.select('OBJECTS').response(() => {
        limitDuringQuery = getDbCallTimeout();
        return [];
      });

      await withDbCallTimeout(0, () => service.getMany({ containedByIdRecursive: '12345' }));

      expect(limitDuringQuery).toBe(0);
    });

    it('should not add a time limit to other queries', async () => {
      let limitDuringQuery: number | undefined;
      tracker.on.select('OBJECTS').response(() => {
        limitDuringQuery = getDbCallTimeout();
        return [];
      });

      await service.getMany({ containedById: '12345' });

      expect(limitDuringQuery).toBe(0);
    });

    it('should count with the same walk and time limit', async () => {
      let limitDuringQuery: number | undefined;
      tracker.on.select('OBJECTS').response(() => {
        limitDuringQuery = getDbCallTimeout();
        return [{ count: 3 }];
      });

      const result = await service.countMany({ containedByIdRecursive: '12345', pruneDeleted: true });

      const query = tracker.history.select[0];
      expect(result).toBe(3);
      expect(query.sql).toContain('count("OBJECT_ID")');
      expect(walkConditions(query.sql)).toContain('DELETED = PRIOR DELETED');
      expect(limitDuringQuery).toBe(ORA_QUERY_TIMEOUT_MS);
    });
  });

  describe('countMany', () => {
    it('should return count of matching objects', async () => {
      tracker.on.select('OBJECTS').response([{ count: 100 }]);

      const result = await service.countMany({});

      expect(result).toBe(100);
    });
  });

  describe('batchFunction', () => {
    it('should query OBJECTS with provided keys', async () => {
      const mockResults = [
        { OBJECT_ID: 12345, TYPE_ID: 1, SCENE_ID: 'tatooine', SCRIPT_LIST: null },
        { OBJECT_ID: 67890, TYPE_ID: 2, SCENE_ID: 'naboo', SCRIPT_LIST: null },
      ];
      tracker.on.select('OBJECTS').response(mockResults);

      const result = await ServerObjectService.batchFunction(['12345', '67890']);

      expect(result).toHaveLength(2);
    });

    it('should return null for keys not found in results', async () => {
      const mockResults = [{ OBJECT_ID: 12345, TYPE_ID: 1, SCENE_ID: 'tatooine', SCRIPT_LIST: null }];
      tracker.on.select('OBJECTS').response(mockResults);

      const result = await ServerObjectService.batchFunction(['12345', '99999']);

      expect(result[0]).not.toBeNull();
      expect(result[1]).toBeNull();
    });
  });

  describe('getOne', () => {
    it('should be bound to the dataloader', () => {
      expect(service.getOne).toBeDefined();
      expect(typeof service.getOne).toBe('function');
    });
  });
});
