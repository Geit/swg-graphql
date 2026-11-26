import type { Knex } from 'knex';

import { DbQueryTimeoutError, getDbCallTimeout, isCallTimeoutError } from './dbCallTimeout';

// knex publishes no types for its dialect modules.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const OracledbClient: typeof Knex.Client = require('knex/lib/dialects/oracledb');

interface PooledOracleConnection {
  callTimeout: number;

  __knex__disposed?: unknown;
}

/**
 * knex's oracledb client, with each query's `connection.callTimeout` taken from {@link withDbCallTimeout}. On timeout
 * the driver breaks the call and Oracle cancels the statement (knex's own `.timeout()` can't cancel Oracle queries).
 */
export class TimeoutAwareOracledbClient extends OracledbClient {
  query(connection: PooledOracleConnection, queryParam: unknown): Promise<unknown> {
    /* eslint-disable no-param-reassign, camelcase -- sets state on the pooled connection */
    const timeoutMs = getDbCallTimeout();
    if (connection.callTimeout !== timeoutMs) connection.callTimeout = timeoutMs;

    const pending: Promise<unknown> = super.query(connection, queryParam);

    return pending.catch((err: unknown) => {
      if (!isCallTimeoutError(err)) throw err;

      // The session may not survive the break, so have the pool replace it.
      connection.__knex__disposed = err;
      throw new DbQueryTimeoutError(timeoutMs, err);
    });
    /* eslint-enable no-param-reassign, camelcase */
  }
}
