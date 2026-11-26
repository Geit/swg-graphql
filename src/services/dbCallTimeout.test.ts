import { describe, it, expect } from 'vitest';
import { execute, GraphQLObjectType, GraphQLSchema, GraphQLString, parse } from 'graphql';

import {
  DbQueryTimeoutError,
  getDbCallTimeout,
  isCallTimeoutError,
  withDbCallTimeout,
  withDefaultDbCallTimeout,
} from './dbCallTimeout';

const callTimeoutError = (message = 'NJS-123: call timeout of 15000 ms exceeded') =>
  Object.assign(new Error(message), { code: 'NJS-123' });

describe('dbCallTimeout', () => {
  describe('withDbCallTimeout', () => {
    it('has no limit outside a scope', () => {
      expect(getDbCallTimeout()).toBe(0);
    });

    it('exposes the limit across awaits and timers started inside the scope', async () => {
      const seen = await withDbCallTimeout(1500, async () => {
        await Promise.resolve();
        const afterAwait = getDbCallTimeout();
        const inTimer = await new Promise<number>(resolve => setTimeout(() => resolve(getDbCallTimeout()), 1));

        return { afterAwait, inTimer };
      });

      expect(seen).toEqual({ afterAwait: 1500, inTimer: 1500 });
      expect(getDbCallTimeout()).toBe(0);
    });

    it('lets the innermost scope win', () => {
      const seen = withDbCallTimeout(15000, () => [getDbCallTimeout(), withDbCallTimeout(0, getDbCallTimeout)]);

      expect(seen).toEqual([15000, 0]);
    });
  });

  describe('withDefaultDbCallTimeout', () => {
    it('applies the limit when the caller has none', () => {
      expect(withDefaultDbCallTimeout(15000, getDbCallTimeout)).toBe(15000);
    });

    it("keeps the caller's limit, including no limit", () => {
      expect(withDbCallTimeout(0, () => withDefaultDbCallTimeout(15000, getDbCallTimeout))).toBe(0);
      expect(withDbCallTimeout(5000, () => withDefaultDbCallTimeout(15000, getDbCallTimeout))).toBe(5000);
    });
  });

  describe('isCallTimeoutError', () => {
    it('matches the oracledb call timeout code, even after knex prefixes the SQL', () => {
      expect(isCallTimeoutError(callTimeoutError('select * from OBJECTS - NJS-123: call timeout of 15000 ms'))).toBe(
        true
      );
    });

    it('matches a thick-mode DPI-1067 message that carries no code', () => {
      expect(isCallTimeoutError(new Error('DPI-1067: call timeout of 15000 ms exceeded with ORA-3156'))).toBe(true);
    });

    it('ignores other database errors, including a plain cancellation', () => {
      const missingTable = Object.assign(new Error('ORA-00942: table or view does not exist'), { code: 'ORA-00942' });
      const cancelled = Object.assign(new Error('ORA-01013: user requested cancel of current operation'), {
        code: 'ORA-01013',
      });

      expect(isCallTimeoutError(missingTable)).toBe(false);
      expect(isCallTimeoutError(cancelled)).toBe(false);
      expect(isCallTimeoutError('NJS-123')).toBe(false);
    });
  });

  describe('DbQueryTimeoutError', () => {
    it('reaches GraphQL clients with a DB_QUERY_TIMEOUT code and without the SQL', async () => {
      const driverError = callTimeoutError('SELECT * FROM OBJECTS WHERE OBJECT_ID = 1 - NJS-123: call timeout');
      const schema = new GraphQLSchema({
        query: new GraphQLObjectType({
          name: 'Query',
          fields: {
            contents: {
              type: GraphQLString,
              resolve: () => {
                throw new DbQueryTimeoutError(15000, driverError);
              },
            },
          },
        }),
      });

      const result = await execute({ schema, document: parse('{ contents }') });

      expect(result.data).toEqual({ contents: null });
      expect(result.errors).toHaveLength(1);
      expect(result.errors?.[0].message).toBe('Database query cancelled after exceeding the 15000 ms time limit');
      expect(result.errors?.[0].extensions).toEqual({ code: 'DB_QUERY_TIMEOUT', timeoutMs: 15000 });
      expect(result.errors?.[0].originalError?.cause).toBe(driverError);
    });
  });
});
