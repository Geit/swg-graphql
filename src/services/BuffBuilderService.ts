import { Service } from 'typedi';

import { BuffBuilder, BuffBuilderBuff, BuffBuilderCategory } from '../types/BuffBuilder';

import { DataTableService } from './DataTableService';
import { StringFileLoader } from './StringFileLoader';

/** buff_builder.iff row. The source .tab's DESCRIPTION column is a comment (`c`) and is dropped when compiled. */
interface BuffBuilderRow {
  NAME: string;
  CATEGORY: string;
  AFFECTS: string;
  MAX_TIMES_APPLIED: number;
  COST: number;
  AFFECT_AMOUNT: number;
  REQUIRED_EXPERTISE: string;
}

/** Hardcoded in both SwgCuiBuffBuilderBuffer::ms_basePoints and buff_handler.buildabuffAddBuffHandler. */
const BASE_POINTS = 8;

@Service({ global: true })
export class BuffBuilderService {
  private dataset: Promise<BuffBuilder> | null = null;

  constructor(
    private readonly dataTable: DataTableService,
    private readonly stringService: StringFileLoader
  ) {}

  /** The dataset is static, so it is assembled once; a failed assembly is dropped so the next call retries. */
  getBuffBuilder(): Promise<BuffBuilder> {
    this.dataset ??= this.assemble().catch(err => {
      this.dataset = null;
      throw err;
    });
    return this.dataset;
  }

  private async assemble(): Promise<BuffBuilder> {
    const [rows, strings] = await Promise.all([
      this.dataTable.load<BuffBuilderRow>({ fileName: 'buff/buff_builder.iff', camelcase: false }),
      this.stringService.load('buff_builder'),
    ]);

    const text = (key: string) => strings[key] ?? null;

    const categories = new Map<string, BuffBuilderCategory>();
    const buffs: BuffBuilderBuff[] = [];

    for (const row of rows) {
      // Several source cells carry trailing whitespace (e.g. REQUIRED_EXPERTISE "harvest_faire  "); the client trims too.
      const id = row.NAME.trim();
      const category = row.CATEGORY.trim();
      if (!id || !category) continue;

      if (!categories.has(category)) categories.set(category, { id: category, name: text(category) });

      buffs.push({
        id,
        category,
        name: text(id),
        cost: row.COST,
        maxTimesApplied: row.MAX_TIMES_APPLIED,
        affectAmount: row.AFFECT_AMOUNT,
        affects: row.AFFECTS.trim(),
        requiredExpertise: row.REQUIRED_EXPERTISE.trim() || null,
        prose: text(`${id}_prose`),
        perPackageProse: text(`${id}_d_prose`),
      });
    }

    return { basePoints: BASE_POINTS, categories: [...categories.values()], buffs };
  }
}
