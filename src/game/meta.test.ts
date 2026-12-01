import { describe, expect, it } from 'vitest';
import { ANCHOR_UPGRADES, echoesForRun, emptyTally, nextRankCost, upgradeDef, type RunTally } from './meta';

describe('nextRankCost', () => {
  it('returns the price of the next rank', () => {
    expect(nextRankCost('vitality', 0)).toBe(10);
    expect(nextRankCost('vitality', 1)).toBe(20);
    expect(nextRankCost('vitality', 4)).toBe(80);
    expect(nextRankCost('mercy', 1)).toBe(140);
  });

  it('returns null once an upgrade is maxed', () => {
    for (const u of ANCHOR_UPGRADES) {
      expect(nextRankCost(u.id, u.costs.length)).toBeNull();
      expect(nextRankCost(u.id, u.costs.length + 3)).toBeNull();
    }
    expect(nextRankCost('insight', 1)).toBeNull(); // single-rank upgrade
  });

  it('returns null for an unknown upgrade', () => {
    expect(nextRankCost('nope', 0)).toBeNull();
  });

  // Suspected bug (edge case): a negative rank count (e.g. a corrupt save)
  // falls through to costs[-1] and returns undefined instead of null or a price.
  it.fails('never returns undefined, even for a negative rank count', () => {
    expect(nextRankCost('vitality', -1)).not.toBeUndefined();
  });

  it('every upgrade has unique id and rising costs', () => {
    expect(new Set(ANCHOR_UPGRADES.map((u) => u.id)).size).toBe(ANCHOR_UPGRADES.length);
    for (const u of ANCHOR_UPGRADES) {
      expect(upgradeDef(u.id)).toBe(u);
      for (let i = 1; i < u.costs.length; i++) expect(u.costs[i]).toBeGreaterThan(u.costs[i - 1]);
    }
  });
});

describe('echoesForRun', () => {
  const tally = (over: Partial<RunTally> = {}): RunTally => ({ ...emptyTally(), ...over });
  const fullRun = tally({ fights: 5, elites: 2, bossChapters: [1, 2], rooms: 12, deepest: 3 });

  it('pays nothing for an empty run', () => {
    expect(echoesForRun(emptyTally(), 0, 0, false)).toEqual({ lines: [], total: 0 });
  });

  it('itemises a lost run', () => {
    // 5 fights + 2 elites ×4 + bosses (6+1×3)+(6+2×3) + 110g/25 = 5+8+21+4
    expect(echoesForRun(fullRun, 110, 0, false)).toEqual({
      lines: [
        ['Battles won ×5', 5],
        ['Elites slain ×2', 8],
        ['Guardians felled ×2', 21],
        ['Gold melted (110g)', 4],
      ],
      total: 38,
    });
  });

  it('a cleared run adds 40 for reaching the bottom', () => {
    const r = echoesForRun(fullRun, 110, 0, true);
    expect(r.lines.at(-1)).toEqual(['Reached the bottom', 40]);
    expect(r.total).toBe(78);
  });

  it('leftover gold below 25 melts into nothing', () => {
    const r = echoesForRun(tally({ fights: 1 }), 24, 0, false);
    expect(r.lines).toEqual([['Battles won ×1', 1]]);
    expect(r.total).toBe(1);
  });

  it('ascension adds 25% per tier as its own line', () => {
    const cleared = echoesForRun(fullRun, 110, 2, true); // 78 + round(78×0.5)
    expect(cleared.lines.at(-1)).toEqual(['Ascension 2 bonus', 39]);
    expect(cleared.total).toBe(117);

    const lost = echoesForRun(fullRun, 110, 1, false); // 38 + round(9.5)
    expect(lost.lines.at(-1)).toEqual(['Ascension 1 bonus', 10]);
    expect(lost.total).toBe(48);
  });

  it('ascension adds no bonus line when nothing was earned', () => {
    expect(echoesForRun(emptyTally(), 0, 3, false)).toEqual({ lines: [], total: 0 });
  });

  it('the total always equals the sum of the lines', () => {
    for (const asc of [0, 1, 4]) for (const cleared of [false, true]) {
      const r = echoesForRun(fullRun, 333, asc, cleared);
      expect(r.total).toBe(r.lines.reduce((s, [, n]) => s + n, 0));
    }
  });
});
