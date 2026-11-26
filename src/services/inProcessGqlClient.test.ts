import { describe, it, expect, vi } from 'vitest';
import { GraphQLInt, GraphQLObjectType, GraphQLSchema, parse } from 'graphql';
import type { TypedDocumentNode } from '@graphql-typed-document-node/core';

import { ORA_QUERY_TIMEOUT_MS } from '../config';

import { getDbCallTimeout } from './dbCallTimeout';
import { runQuery, setInProcessGqlSchema } from './inProcessGqlClient';

vi.mock('@core/auth', () => ({
  getAuthRegistry: () => ({ allPermissions: [] }),
}));

/** Reports the database time limit in force when each resolver runs. */
const limitField = {
  type: GraphQLInt,
  resolve: async () => {
    await Promise.resolve();
    return getDbCallTimeout();
  },
};

const schema = new GraphQLSchema({
  query: new GraphQLObjectType({
    name: 'Query',
    fields: {
      limit: limitField,
      container: {
        type: new GraphQLObjectType({ name: 'Container', fields: { limit: limitField } }),
        resolve: () => Promise.resolve({}),
      },
    },
  }),
});

type LimitsQuery = { limit: number; container: { limit: number } };

describe('runQuery', () => {
  it('runs root and nested resolvers under the database time limit', async () => {
    setInProcessGqlSchema(schema);

    const result = await runQuery(
      parse('{ limit container { limit } }') as TypedDocumentNode<LimitsQuery, Record<string, never>>,
      {}
    );

    expect(ORA_QUERY_TIMEOUT_MS).toBeGreaterThan(0);
    expect(result).toEqual({ limit: ORA_QUERY_TIMEOUT_MS, container: { limit: ORA_QUERY_TIMEOUT_MS } });
    expect(getDbCallTimeout()).toBe(0);
  });

  it('runs without a limit when dbCallTimeoutMs is 0', async () => {
    setInProcessGqlSchema(schema);

    const result = await runQuery(
      parse('{ limit container { limit } }') as TypedDocumentNode<LimitsQuery, Record<string, never>>,
      {},
      { dbCallTimeoutMs: 0 }
    );

    expect(result).toEqual({ limit: 0, container: { limit: 0 } });
  });
});
