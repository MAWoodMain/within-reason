import type { StrategyAnalysis, StrategyInput, StrategySeat } from '@within-reason/shared';

// Match the complete analysis, never the truncated browser preview. A game
// can support several labels and each label may have evidence from both seats.
interface Observations {
  builds: { unit: string; role: string; seconds: number; armed: boolean }[];
  crossings: { lane: string }[];
  firstConstructorSeconds: number | null;
  firstEconomicHitSeconds: number | null;
}

interface Pattern extends Omit<StrategyInput, 'evidence'> {
  id: string;
  matches(seat: StrategySeat, facts?: Observations): boolean;
}

const patterns: Pattern[] = [
  {
    id: 'auto-three-mex-v1', name: 'Three extractors before factory',
    description: 'At least three extractors finished before the first factory. Ties are excluded.',
    tags: ['economy', 'opening'],
    steps: ['Complete three extractors.', 'Finish the first factory.'],
    matches: (p, facts) => {
      const factory = p.factorySeconds;
      return factory !== null && (facts?.builds.filter(b =>
        b.role === 'economy.extractor' && b.seconds < factory).length ?? 0) >= 3;
    },
  },
  {
    id: 'auto-early-flea-v1', name: 'Two Fleas before constructor',
    description: 'The first two observed armed or construction units were Fleas. This describes production only.',
    tags: ['armada', 'scouts', 'opening'],
    steps: ['Finish an Armada bot lab.', 'Produce two Fleas before the first construction bot.'],
    matches: (p, facts) => {
      if (!facts || p.factory !== 'armlab') return false;
      const [first, second, third] = facts.builds.filter(b => b.armed || b.role === 'builder.mobile');
      return first?.unit === 'armflea' && second?.unit === 'armflea' &&
        first.seconds < second.seconds && second.seconds !== third?.seconds;
    },
  },
  {
    id: 'auto-expansion-v1', name: 'Six extractors at three minutes',
    description: 'At least six completed extractors remained alive at the three-minute sample.',
    tags: ['economy', 'expansion'],
    steps: ['Build or replace extractors to hold six at three minutes.'],
    matches: p => p.extractors180 !== null && p.extractors180 >= 6,
  },
  {
    id: 'auto-constructor-v1', name: 'Constructor before combat',
    description: 'A mobile constructor finished before the first armed mobile unit. Both milestones were observed.',
    tags: ['opening', 'construction'],
    steps: ['Finish the first factory.', 'Complete a constructor before the first armed mobile unit.'],
    matches: (p, facts) => p.factory !== null && p.armedSeconds !== null &&
      facts?.firstConstructorSeconds != null && facts.firstConstructorSeconds < p.armedSeconds,
  },
  {
    id: 'auto-economic-contact-v1', name: 'Early economic contact',
    description: 'An opposing extractor or mobile builder took damage by three minutes. Defensive fire can also qualify.',
    tags: ['pressure', 'economy'],
    steps: ['Damage an opposing extractor or mobile builder by three minutes.'],
    matches: (_, facts) => facts?.firstEconomicHitSeconds != null && facts.firstEconomicHitSeconds <= 180,
  },
  {
    id: 'auto-split-ravaged-v1', name: 'Inner and outer crossings',
    description: 'On Ravaged Remake, armed units crossed the midline through both corridors by three minutes. Positions are sampled every five seconds.',
    tags: ['movement', 'routes'],
    steps: ['Send an armed unit across the inner corridor.', 'Cross the outer corridor with another unit, in either order.'],
    matches: (_, facts) => new Set(facts?.crossings.map(c => c.lane)).size === 2,
  },
];

export function detectPatterns(game: StrategyAnalysis): Array<StrategyInput & { id: string }> {
  const facts = game.detail.players as Observations[] | undefined;
  return patterns.flatMap(({ matches, ...pattern }) => {
    const evidence = game.players.filter(p => matches(p, facts?.[p.seat])).map(p => ({ gameId: game.id, seat: p.seat }));
    return evidence.length ? [{ ...pattern, evidence }] : [];
  });
}
