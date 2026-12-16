import { Query, Resolver } from 'type-graphql';
import { Inject, Service } from 'typedi';

import { BuffBuilderService } from '../services/BuffBuilderService';
import { BuffBuilder } from '../types/BuffBuilder';

@Service()
@Resolver()
export class BuffBuilderResolver {
  @Inject()
  private readonly buffBuilderService: BuffBuilderService;

  @Query(() => BuffBuilder, {
    description:
      'Entertainer buff builder reference data: base point budget, categories and every buff component with its cost, cap, base amount, expertise gate and effect text.',
  })
  buffBuilder(): Promise<BuffBuilder> {
    return this.buffBuilderService.getBuffBuilder();
  }
}
