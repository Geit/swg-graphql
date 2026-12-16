import { describe, it, expect, vi } from 'vitest';

import { BuffBuilderService } from './BuffBuilderService';
import { DataTableService } from './DataTableService';
import { StringFileLoader } from './StringFileLoader';

vi.mock('./db');

// Integration tests over the real datatable/strings shipped in data/.
describe('BuffBuilderService.getBuffBuilder (real datatables)', () => {
  const service = new BuffBuilderService(new DataTableService(), new StringFileLoader());

  it('returns the engine base budget and the five categories in table order', async () => {
    const data = await service.getBuffBuilder();

    expect(data.basePoints).toBe(8);
    expect(data.categories.map(c => c.id)).toEqual(['attributes', 'resistances', 'trade', 'combat', 'misc']);
    expect(data.categories.find(c => c.id === 'misc')?.name).toBe('Miscellaneous');
  });

  it('maps a row to typed numbers, trimmed keys and STF text', async () => {
    const data = await service.getBuffBuilder();
    const kinetic = data.buffs.find(b => b.id === 'kinetic');

    expect(kinetic).toEqual({
      id: 'kinetic',
      category: 'resistances',
      name: 'Kinetic',
      cost: 1,
      maxTimesApplied: 5,
      affectAmount: 250,
      affects: 'expertise_innate_protection_kinetic',
      requiredExpertise: null,
      prose: '+%DI to Kinetic protection.',
      perPackageProse: '%DI to resistance per package',
    });
  });

  it('trims expertise gates, including ones padded in the source table', async () => {
    const data = await service.getBuffBuilder();
    const gate = (id: string) => data.buffs.find(b => b.id === id)?.requiredExpertise;

    expect(gate('hand_sampling')).toBe('harvest_faire');
    expect(gate('healing')).toBe('holism');
    expect(gate('reactive_go_with_the_flow')).toBe('go_with_the_flow');
    expect(gate('flush_with_success')).toBe('flush_with_success');
    expect(gate('strength')).toBeNull();
  });

  it('gives every component a name and both prose strings', async () => {
    const data = await service.getBuffBuilder();

    expect(data.buffs.length).toBeGreaterThanOrEqual(24);
    for (const buff of data.buffs) {
      expect(buff.name, buff.id).toBeTruthy();
      expect(buff.prose, buff.id).toContain('%DI');
      expect(buff.perPackageProse, buff.id).toBeTruthy();
      expect(buff.cost, buff.id).toBeGreaterThan(0);
      expect(buff.maxTimesApplied, buff.id).toBeGreaterThan(0);
    }
  });
});

describe('BuffBuilderService.getBuffBuilder (mocked sources)', () => {
  const row = (overrides: Record<string, unknown> = {}) => ({
    NAME: 'kinetic',
    CATEGORY: 'resistances',
    AFFECTS: 'expertise_innate_protection_kinetic',
    MAX_TIMES_APPLIED: 5,
    COST: 1,
    AFFECT_AMOUNT: 250,
    REQUIRED_EXPERTISE: '',
    ...overrides,
  });

  const setup = (rows: unknown[], strings: Record<string, string> = {}) => {
    const dataTable = { load: vi.fn().mockResolvedValue(rows) };
    const stringService = { load: vi.fn().mockResolvedValue(strings) };
    const service = new BuffBuilderService(
      dataTable as unknown as DataTableService,
      stringService as unknown as StringFileLoader
    );
    return { service, dataTable, stringService };
  };

  it('loads buff_builder.iff without camelcasing and the buff_builder STF', async () => {
    const { service, dataTable, stringService } = setup([row()]);

    await service.getBuffBuilder();

    expect(dataTable.load).toHaveBeenCalledWith({ fileName: 'buff/buff_builder.iff', camelcase: false });
    expect(stringService.load).toHaveBeenCalledWith('buff_builder');
  });

  it('skips rows with a blank NAME or CATEGORY and dedupes categories in first-seen order', async () => {
    const { service } = setup([
      row({ NAME: ' ', CATEGORY: 'ghost' }),
      row({ NAME: 'strength', CATEGORY: 'attributes' }),
      row({ NAME: 'orphan', CATEGORY: '' }),
      row({ NAME: 'kinetic', CATEGORY: 'resistances ' }),
      row({ NAME: 'agility', CATEGORY: 'attributes' }),
    ]);

    const data = await service.getBuffBuilder();

    expect(data.buffs.map(b => b.id)).toEqual(['strength', 'kinetic', 'agility']);
    expect(data.categories.map(c => c.id)).toEqual(['attributes', 'resistances']);
  });

  it('returns null text when STF keys are missing', async () => {
    const { service } = setup([row()], { kinetic: 'Kinetic' });

    const data = await service.getBuffBuilder();

    expect(data.categories[0].name).toBeNull();
    expect(data.buffs[0]).toMatchObject({ name: 'Kinetic', prose: null, perPackageProse: null });
  });

  it('assembles once and reuses the result', async () => {
    const { service, dataTable } = setup([row()]);

    const first = await service.getBuffBuilder();
    const second = await service.getBuffBuilder();

    expect(second).toBe(first);
    expect(dataTable.load).toHaveBeenCalledTimes(1);
  });

  it('does not cache a failed assembly', async () => {
    const { service, dataTable } = setup([row()]);
    dataTable.load.mockRejectedValueOnce(new Error('missing iff'));

    await expect(service.getBuffBuilder()).rejects.toThrow('missing iff');
    const data = await service.getBuffBuilder();

    expect(dataTable.load).toHaveBeenCalledTimes(2);
    expect(data.buffs).toHaveLength(1);
  });
});
