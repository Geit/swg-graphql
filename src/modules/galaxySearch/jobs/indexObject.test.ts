import { describe, it, expect, vi } from 'vitest';
import type { Job } from 'bullmq';
import { runQuery } from '@core/services/inProcessGqlClient';

import { GetLoadingWithObjectDetailsDocument } from '../gqlSdk';

import { indexObject } from './indexObject';

import type { GalaxySearchJobs } from '.';

vi.mock('@core/services/inProcessGqlClient', () => ({
  runQuery: vi.fn().mockResolvedValue({ root: [], contents: [] }),
}));

vi.mock('./index', async importOriginal => ({
  ...(await importOriginal<typeof import('./index')>()),
  createGalaxySearchQueue: vi.fn(() => ({ addBulk: vi.fn() })),
}));

describe('indexObject', () => {
  it('fetches the object and its contents without the database time limit', async () => {
    const job = {
      data: { jobName: 'indexObject', objectId: '12345' },
      log: vi.fn().mockResolvedValue(undefined),
    } as unknown as Job<GalaxySearchJobs>;

    await indexObject(job);

    expect(runQuery).toHaveBeenCalledWith(
      GetLoadingWithObjectDetailsDocument,
      { excludeDeleted: true, limit: 10000, rootId: '12345' },
      { dbCallTimeoutMs: 0 }
    );
  });
});
