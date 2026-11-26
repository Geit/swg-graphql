/**
 * Connection string used to pass custom properties to the underlying connection.
 *
 * By default connections will be recycled after 5 minutes of inactivity.
 */
export const ORA_CONN_STRING = process.env.ORA_CONN_STRING ?? '(DESCRIPTION=(EXPIRE_TIME=5))';

/**
 * Host where the Oracle DB for SWG is.
 */
export const ORA_HOST = process.env.ORA_HOST ?? '127.0.0.1';

/**
 * Username for the Oracle DB with the SWG Game DB.
 */
export const ORA_USER = process.env.ORA_USER ?? 'swg';

/**
 * Password for the Oracle DB.
 */
export const ORA_PASS = process.env.ORA_PASS ?? 'swg';

/**
 * Database to use within Oracle.
 */
export const ORA_DATABASE = process.env.ORA_DATABASE ?? 'swg';

/**
 * Domain to use within Oracle.
 */
export const ORA_DOMAIN = process.env.ORA_DOMAIN ?? 'swg';

/**
 * Whether to use the thin client for Oracle. Only supported for Oracle 12+
 */
export const ORA_USE_THIN_CLIENT = process.env.ORA_USE_THIN_CLIENT === '1';

/**
 * Minimum number of connections to keep open in the Oracle DB pool.
 */
export const ORA_POOL_MIN = parseInt(process.env.ORA_POOL_MIN ?? '') || 2;

/**
 * Maximum number of connections the Oracle DB pool will open. Each connecting process
 * holds its own pool, so the effective load on Oracle is (max * number of processes).
 * Keep this comfortably below Oracle's `PROCESSES` budget to avoid ORA-12516.
 */
export const ORA_POOL_MAX = parseInt(process.env.ORA_POOL_MAX ?? '') || 5;

/**
 * Limit in ms for each Oracle round trip made by a GraphQL operation or a recursive containment walk. Calls that run
 * over are cancelled and fail with DB_QUERY_TIMEOUT. galaxySearch indexing is exempt. 0 disables.
 */
export const ORA_QUERY_TIMEOUT_MS = (() => {
  const parsed = parseInt(process.env.ORA_QUERY_TIMEOUT_MS ?? '');
  return Number.isNaN(parsed) ? 15_000 : Math.max(0, parsed);
})();

/**
 * The port to expose the GraphQL server on.
 */
export const PORT = parseInt(process.env.PORT ?? '4000');

/**
 * The text search features require a specific index to be set up within your database.
 * If these indexes are not available, you should disable (full) text search.
 */
export const ENABLE_TEXT_SEARCH = Boolean(process.env.ENABLE_TEXT_SEARCH);

/**
 * Whether to disable the authorisation layer.
 */
export const DISABLE_AUTH = process.env.DISABLE_AUTH === '1';

/**
 * Elastic HTTP host, used by the authorisation layer to validate incoming requests.
 */
export const ELASTIC_SEARCH_URL = process.env.ELASTIC_SEARCH_URL ?? 'http://localhost:9200/';
export const ELASTIC_SEARCH_AUTH =
  process.env.ELASTIC_SEARCH_AUTH ?? '{ "username": "elastic", "password": "changeme" }';

/**
 * Required Elastic privilege the requesters must have in order to make queries.
 */
export const ELASTIC_REQUIRED_PRIVILEGE = process.env.ELASTIC_REQUIRED_PRIVILEGE ?? 'feature_galaxySearch.all';

/**
 * The index to check for privleges within.
 */
export const ELASTIC_KIBANA_INDEX = process.env.elasticKibanaIndex ?? '.kibana';

export const STATION_ID_TO_ACCOUNT_NAME_SERVICE_URL = process.env.STATION_ID_TO_ACCOUNT_NAME_SERVICE_URL;

export const GET_ALL_ACCOUNT_NAMES_SERVICE_URL = process.env.GET_ALL_ACCOUNT_NAMES_SERVICE_URL;

/**
 * Frequency (in ms) at which to update swg-graphql's internal guild representation.
 */
export const GUILD_UPDATE_INTERVAL = parseInt(process.env.GUILD_UPDATE_INTERVAL ?? '') || 60 * 1000;

/**
 * Frequency (in ms) at which to update swg-graphql's internal city representation.
 */
export const CITY_UPDATE_INTERVAL = parseInt(process.env.CITY_UPDATE_INTERVAL ?? '') || 60 * 1000;

//#region Login Database Connection Details
/**
 * Whether to use a seperate DB connection for accessing login related tables
 */
export const ENABLE_SEPARATE_LOGIN_DB = Boolean(process.env.ENABLE_SEPARATE_LOGIN_DB) || false;

/**
 * Connection string used to pass custom properties to the underlying connection.
 *
 * By default connections will be recycled after 5 minutes of inactivity.
 */
export const ORA_LOGIN_CONN_STRING = process.env.ORA_LOGIN_CONN_STRING ?? '(DESCRIPTION=(EXPIRE_TIME=5))';

/**
 * Host where the Oracle DB for SWG's Login Tables are.
 */
export const ORA_LOGIN_HOST = process.env.ORA_LOGIN_HOST ?? '127.0.0.1';

/**
 * Username for the Oracle DB with the SWG's Login db.
 */
export const ORA_LOGIN_USER = process.env.ORA_LOGIN_USER ?? 'swg';

/**
 * Password for the Oracle DB for Login
 */
export const ORA_LOGIN_PASS = process.env.ORA_LOGIN_PASS ?? 'swg';

/**
 * Database to use within Oracle for Login.
 */
export const ORA_LOGIN_DATABASE = process.env.ORA_LOGIN_DATABASE ?? 'swg';

/**
 * Domain to use within Oracle for Login.
 */
export const ORA_LOGIN_DOMAIN = process.env.ORA_LOGIN_DOMAIN ?? 'swg';

/**
 * Minimum number of connections to keep open in the Oracle Login DB pool.
 */
export const ORA_LOGIN_POOL_MIN = parseInt(process.env.ORA_LOGIN_POOL_MIN ?? '') || 2;

/**
 * Maximum number of connections the Oracle Login DB pool will open.
 */
export const ORA_LOGIN_POOL_MAX = parseInt(process.env.ORA_LOGIN_POOL_MAX ?? '') || 10;
//#endregion

export const ENABLE_STRUCTURE_SHORTCUT = Boolean(process.env.ENABLE_STRUCTURE_SHORTCUT) || false;

export const REDIS_HOST = process.env.REDIS_HOST ?? 'localhost';
export const REDIS_PORT = parseInt(process.env.REDIS_PORT ?? '') || 6379;

//#region WebSocket / Planet Watcher
/**
 * Whether to enable WebSocket permessage-deflate. Set to `0` or `false` to disable.
 */
export const WS_PER_MESSAGE_DEFLATE = !['0', 'false'].includes(
  (process.env.WS_PER_MESSAGE_DEFLATE ?? '').toLowerCase()
);

/**
 * zlib level (1-9) for WebSocket permessage-deflate.
 */
export const WS_DEFLATE_LEVEL = Math.min(9, Math.max(1, parseInt(process.env.WS_DEFLATE_LEVEL ?? '') || 1));

/**
 * Maximum concurrent zlib operations for WebSocket compression.
 */
export const WS_DEFLATE_CONCURRENCY = parseInt(process.env.WS_DEFLATE_CONCURRENCY ?? '') || 10;

/**
 * Time (in ms) to keep a planet server connection and its cache alive after the last subscriber leaves.
 */
export const PLANET_WATCHER_IDLE_GRACE_MS = parseInt(process.env.PLANET_WATCHER_IDLE_GRACE_MS ?? '') || 120 * 1000;

/**
 * Maximum time (in ms) live object updates and frame ends are buffered before publishing.
 */
export const PLANET_WATCHER_FLUSH_INTERVAL_MS = parseInt(process.env.PLANET_WATCHER_FLUSH_INTERVAL_MS ?? '') || 50;

/**
 * Number of buffered object updates that triggers an immediate publish.
 */
export const PLANET_WATCHER_FLUSH_MAX_ITEMS = parseInt(process.env.PLANET_WATCHER_FLUSH_MAX_ITEMS ?? '') || 5000;

/**
 * Items per message when replaying cached objects and nodes to a new subscriber.
 */
export const PLANET_WATCHER_REPLAY_CHUNK_SIZE = parseInt(process.env.PLANET_WATCHER_REPLAY_CHUNK_SIZE ?? '') || 2500;
//#endregion
