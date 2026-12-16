import { Field, Int, ObjectType } from 'type-graphql';

@ObjectType({ description: 'An entertainer buff builder category (datatable CATEGORY).' })
export class BuffBuilderCategory {
  @Field(() => String, { description: 'Category id, e.g. "attributes".' })
  id: string;

  @Field(() => String, { nullable: true, description: 'Localized category name (buff_builder STF), or null.' })
  name: string | null;
}

@ObjectType({ description: 'One buff component an entertainer can add to an inspiration buff (buff_builder.iff row).' })
export class BuffBuilderBuff {
  @Field(() => String, { description: 'Component id (NAME), e.g. "kinetic". Stable across table reorders.' })
  id: string;

  @Field(() => String, { description: 'Category id this component belongs to.' })
  category: string;

  @Field(() => String, { nullable: true, description: 'Localized component name (buff_builder STF), or null.' })
  name: string | null;

  @Field(() => Int, { description: 'Points one package costs (COST).' })
  cost: number;

  @Field(() => Int, { description: 'Most packages of this component one buff can hold (MAX_TIMES_APPLIED).' })
  maxTimesApplied: number;

  @Field(() => Int, { description: 'Base effect per package before entertainer expertise (AFFECT_AMOUNT).' })
  affectAmount: number;

  @Field(() => String, { description: 'Skill mod or effect key the component drives (AFFECTS).' })
  affects: string;

  @Field(() => String, {
    nullable: true,
    description:
      'Entertainer expertise the buffer needs before the component is offered (REQUIRED_EXPERTISE), e.g. "holism" for expertise_en_holism_1. Null when ungated.',
  })
  requiredExpertise: string | null;

  @Field(() => String, {
    nullable: true,
    description: 'Total-effect text (STF <id>_prose) with the %DI number placeholder intact, or null.',
  })
  prose: string | null;

  @Field(() => String, {
    nullable: true,
    description: 'Per-package text (STF <id>_d_prose) with the %DI number placeholder intact, or null.',
  })
  perPackageProse: string | null;
}

@ObjectType({ description: 'The entertainer buff builder dataset: point budget, categories and components.' })
export class BuffBuilder {
  @Field(() => Int, {
    description: 'Points every entertainer has before Creativity expertise (engine constant, client + server).',
  })
  basePoints: number;

  @Field(() => [BuffBuilderCategory], { description: 'Categories in datatable order of first appearance.' })
  categories: BuffBuilderCategory[];

  @Field(() => [BuffBuilderBuff], { description: 'Components in datatable order.' })
  buffs: BuffBuilderBuff[];
}
