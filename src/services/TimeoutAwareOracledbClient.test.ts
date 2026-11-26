import knex from 'knex';
import { describe, it, expect, vi } from 'vitest';

import { DbQueryTimeoutError, withDbCallTimeout } from './dbCallTimeout';
import { TimeoutAwareOracledbClient } from './TimeoutAwareOracledbClient';

/** Fake pooled connection that records the `callTimeout` in force when the statement is sent. */
function createFakeConnection(execute: () => Promise<unknown> = () => Promise.resolve({ rows: [] })) {
  const connection = {
    oracleServerVersionString: '19.3.0.0.0',
    callTimeout: 0,
    // eslint-disable-next-line camelcase -- knex's property name
    __knex__disposed: undefined as unknown,
    callTimeoutAtExecute: undefined as number | undefined,
    executeAsync: vi.fn(() => {
      connection.callTimeoutAtExecute = connection.callTimeout;
      return execute();
    }),
    commitAsync: vi.fn(() => Promise.resolve()),
  };

  return connection;
}

// No connection settings: queries run on the connection passed to `.connection()`.
const db = knex({ client: TimeoutAwareOracledbClient });

const selectObject = (connection: ReturnType<typeof createFakeConnection>) =>
  db.select().from('OBJECTS').where('OBJECT_ID', '12345').connection(connection);

describe('TimeoutAwareOracledbClient', () => {
  it('sets the limit from the current scope on the connection before executing', async () => {
    const connection = createFakeConnection();

    await withDbCallTimeout(15000, () => selectObject(connection).then(rows => rows));

    expect(connection.executeAsync).toHaveBeenCalledTimes(1);
    expect(connection.callTimeoutAtExecute).toBe(15000);
  });

  it('clears a limit left on the connection by its previous borrower', async () => {
    const connection = createFakeConnection();
    connection.callTimeout = 15000;

    await selectObject(connection);

    expect(connection.callTimeoutAtExecute).toBe(0);
  });

  it('replaces a call timeout with DbQueryTimeoutError and retires the connection', async () => {
    const driverError = Object.assign(new Error('NJS-123: call timeout of 15000 ms exceeded'), { code: 'NJS-123' });
    const connection = createFakeConnection(() => Promise.reject(driverError));

    const error = await withDbCallTimeout(15000, () =>
      selectObject(connection).then(
        () => null,
        (err: unknown) => err
      )
    );

    expect(error).toBeInstanceOf(DbQueryTimeoutError);
    expect((error as DbQueryTimeoutError).extensions).toEqual({ code: 'DB_QUERY_TIMEOUT', timeoutMs: 15000 });
    expect((error as DbQueryTimeoutError).message).not.toContain('OBJECTS');
    expect((error as DbQueryTimeoutError).cause).toBe(driverError);
    expect(connection.__knex__disposed).toBe(driverError);
  });

  it('passes other database errors through and keeps the connection', async () => {
    const driverError = Object.assign(new Error('ORA-00942: table or view does not exist'), { code: 'ORA-00942' });
    const connection = createFakeConnection(() => Promise.reject(driverError));

    const error = await withDbCallTimeout(15000, () =>
      selectObject(connection).then(
        () => null,
        (err: unknown) => err
      )
    );

    expect(error).toBe(driverError);
    expect(connection.__knex__disposed).toBeUndefined();
  });
});
