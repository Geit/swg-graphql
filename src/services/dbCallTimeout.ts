import { AsyncLocalStorage } from 'async_hooks';

/** Oracle round-trip limit (ms) for database calls in the current async scope. */
const callTimeoutScope = new AsyncLocalStorage<number>();

/** The round-trip limit for database calls made from here, in ms. 0 means none. */
export function getDbCallTimeout(): number {
  return callTimeoutScope.getStore() ?? 0;
}

/**
 * Runs `fn` with a round-trip limit of `timeoutMs` (0 = none) on every database call it starts. Innermost scope wins.
 * Start knex queries inside `fn` (`() => query.then(...)`): a builder only runs when `.then` is called.
 */
export function withDbCallTimeout<T>(timeoutMs: number, fn: () => T): T {
  return callTimeoutScope.run(timeoutMs, fn);
}

/** Like {@link withDbCallTimeout}, but keeps the caller's limit if one is already set. */
export function withDefaultDbCallTimeout<T>(timeoutMs: number, fn: () => T): T {
  return callTimeoutScope.getStore() === undefined ? withDbCallTimeout(timeoutMs, fn) : fn();
}

/** oracledb's error for a round trip over `callTimeout`: NJS-123 (DPI-1067 in thick mode). */
export function isCallTimeoutError(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  if ('code' in err && err.code === 'NJS-123') return true;
  return /\b(NJS-123|DPI-1067)\b/.test(err.message);
}

/**
 * Replaces the driver error when a database call runs over its limit. GraphQL clients get `extensions`; the driver
 * error, which includes the SQL, stays in `cause`.
 */
export class DbQueryTimeoutError extends Error {
  readonly extensions: { code: 'DB_QUERY_TIMEOUT'; timeoutMs: number };

  constructor(
    readonly timeoutMs: number,
    cause: unknown
  ) {
    super(`Database query cancelled after exceeding the ${timeoutMs} ms time limit`, { cause });
    this.name = 'DbQueryTimeoutError';
    this.extensions = { code: 'DB_QUERY_TIMEOUT', timeoutMs };
  }
}
