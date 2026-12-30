// Growing stronger: embers spent at a bonfire raise one of four gifts by a point.

export type Gift = 'vigour' | 'endurance' | 'strength' | 'ember';
export type Growth = Record<Gift, number>;

/** The most points one gift can take. */
export const MOST = 20;

export const GIFTS: { key: Gift; name: string; of: string; at: (n: number) => number; unit: string }[] = [
  { key: 'vigour', name: 'Vigour', of: 'Health', at: (n) => 100 + 7 * n, unit: '' },
  { key: 'endurance', name: 'Endurance', of: 'Stamina', at: (n) => 100 + 5 * n, unit: '' },
  { key: 'strength', name: 'Strength', of: 'Damage', at: (n) => 100 + 4 * n, unit: '%' },
  { key: 'ember', name: 'Ember', of: 'Flask heals', at: (n) => 45 + 4 * n, unit: '' },
];
export const worth = (g: Gift, n: number) => GIFTS.find((x) => x.key === g)!.at(n);

export const unproven = (): Growth => ({ vigour: 0, endurance: 0, strength: 0, ember: 0 });
export const levelOf = (g: Growth) => 1 + g.vigour + g.endurance + g.strength + g.ember;
/** Embers to go up from `level`: the road once through pays for about three at first. */
export const priceOf = (level: number) => Math.round((120 + 50 * level + 4 * level * level) / 10) * 10;
