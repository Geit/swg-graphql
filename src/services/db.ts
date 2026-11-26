import knex from 'knex';
import oracledb from 'oracledb';

import {
  ORA_CONN_STRING,
  ORA_DATABASE,
  ORA_DOMAIN,
  ORA_HOST,
  ORA_PASS,
  ORA_POOL_MAX,
  ORA_POOL_MIN,
  ORA_USER,
  ENABLE_SEPARATE_LOGIN_DB,
  ORA_LOGIN_CONN_STRING,
  ORA_LOGIN_DATABASE,
  ORA_LOGIN_DOMAIN,
  ORA_LOGIN_HOST,
  ORA_LOGIN_PASS,
  ORA_LOGIN_POOL_MAX,
  ORA_LOGIN_POOL_MIN,
  ORA_LOGIN_USER,
  ORA_USE_THIN_CLIENT,
} from '../config';

import { TimeoutAwareOracledbClient } from './TimeoutAwareOracledbClient';

if (!ORA_USE_THIN_CLIENT) oracledb.initOracleClient();

/**
 * Creates a simple Knex object connected to our Oracle DB. Queries honour the round-trip limit set with
 * `withDbCallTimeout` (see dbCallTimeout.ts).
 */
const defaultDbConnector = knex({
  client: TimeoutAwareOracledbClient,
  connection: {
    host: ORA_HOST,
    user: ORA_USER,
    password: ORA_PASS,
    database: ORA_DATABASE,
    domain: ORA_DOMAIN,
    connectionString: ORA_CONN_STRING,
  },
  pool: {
    min: ORA_POOL_MIN,
    max: ORA_POOL_MAX,
  },
});

export const loginDb = ENABLE_SEPARATE_LOGIN_DB
  ? knex({
      client: TimeoutAwareOracledbClient,
      connection: {
        host: ORA_LOGIN_HOST,
        user: ORA_LOGIN_USER,
        password: ORA_LOGIN_PASS,
        database: ORA_LOGIN_DATABASE,
        domain: ORA_LOGIN_DOMAIN,
        connectionString: ORA_LOGIN_CONN_STRING,
      },
      pool: {
        min: ORA_LOGIN_POOL_MIN,
        max: ORA_LOGIN_POOL_MAX,
      },
    })
  : defaultDbConnector;

export default defaultDbConnector;
