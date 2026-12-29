const stock = ['armada', 'cortex', 'legion'];
export const factions = ['dust', 'order', ...stock];
export const challengers = ['pelagic', 'union'];

// Preserve campaign order and the five original opponents in challenger sweeps.
// Explicit --away allows the two challengers to face each other.
export function campaignPairs(home, away) {
  const matrix = challengers.includes(home)
    ? [...factions, ...challengers.filter(side => side !== home && side === away)].map(right => [home, right])
    : factions.flatMap(left => stock.slice(stock.indexOf(left) + 1).map(right => [left, right]));
  return matrix.filter(([left, right]) => (!home || home === left) && (!away || away === right));
}
