import { describe, expect, it } from 'vitest';
import { makeParty } from './content';
import {
  TALENTS, TALENT_EVERY, applyTalent, rollTalentChoices, talentEligible, talentPerks, talentPicksBetween,
  type Talent,
} from './talents';
import type { Combatant } from './types';

function hero(id: 'kael' | 'lyra' | 'mira'): Combatant {
  return makeParty().find((c) => c.id === id)!;
}

/** Small seeded PRNG (mulberry32) so rolls are repeatable. */
function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const ownTalents = (id: string) => Object.values(TALENTS).filter((t) => t.hero === id);

describe('talentEligible', () => {
  it('only offers a hero their own talents and the generic fillers', () => {
    const kael = hero('kael');
    expect(talentEligible(kael, TALENTS.k_cleave)).toBe(true);
    expect(talentEligible(kael, TALENTS.l_hexstorm)).toBe(false);
    expect(talentEligible(kael, TALENTS.m_haste)).toBe(false);
    expect(talentEligible(kael, TALENTS.any_hardy)).toBe(true);
  });

  it('does not offer a non-repeatable talent twice', () => {
    const kael = hero('kael');
    kael.talents = ['k_riposte'];
    expect(talentEligible(kael, TALENTS.k_riposte)).toBe(false);
  });

  it('keeps offering repeatable fillers after they are taken', () => {
    const kael = hero('kael');
    kael.talents = ['any_hardy', 'any_hardy'];
    expect(talentEligible(kael, TALENTS.any_hardy)).toBe(true);
  });

  it('treats a missing talents list as none taken', () => {
    const kael = hero('kael');
    delete kael.talents;
    expect(talentEligible(kael, TALENTS.k_riposte)).toBe(true);
  });

  it('only offers an upgrade while the hero still has the spell it replaces', () => {
    const kael = hero('kael');
    expect(talentEligible(kael, TALENTS.k_bash_plus)).toBe(true);
    kael.spells = [];
    expect(talentEligible(kael, TALENTS.k_bash_plus)).toBe(false);
  });

  it('does not offer a skill the hero already knows', () => {
    const kael = hero('kael');
    kael.spells.push('cleave');
    expect(talentEligible(kael, TALENTS.k_cleave)).toBe(false);
  });
});

describe('rollTalentChoices', () => {
  it('returns three distinct, eligible talents by default', () => {
    for (const id of ['kael', 'lyra', 'mira'] as const) {
      const h = hero(id);
      const picks = rollTalentChoices(h, 3, seeded(42));
      expect(picks).toHaveLength(3);
      expect(new Set(picks.map((p) => p.id)).size).toBe(3);
      for (const p of picks) {
        expect(p.hero).toBe(id);
        expect(talentEligible(h, p)).toBe(true);
      }
    }
  });

  it('is deterministic for the same seed', () => {
    const a = rollTalentChoices(hero('lyra'), 3, seeded(7)).map((t) => t.id);
    const b = rollTalentChoices(hero('lyra'), 3, seeded(7)).map((t) => t.id);
    expect(a).toEqual(b);
  });

  it('a roll of 0 takes the first talent left in the pool each time', () => {
    expect(rollTalentChoices(hero('kael'), 3, () => 0).map((t) => t.id))
      .toEqual(['k_cleave', 'k_bash_plus', 'k_flurry']);
  });

  it('a roll just under 1 takes the last talent left in the pool each time', () => {
    expect(rollTalentChoices(hero('kael'), 3, () => 0.999999).map((t) => t.id))
      .toEqual(['k_ironskin', 'k_vanguard', 'k_stalwart']);
  });

  it('honours a larger count (Insight shows 4)', () => {
    expect(rollTalentChoices(hero('mira'), 4, seeded(1))).toHaveLength(4);
  });

  it('skips talents that are no longer eligible', () => {
    const kael = hero('kael');
    kael.talents = ['k_cleave', 'k_bash_plus'];
    for (let seed = 0; seed < 50; seed++) {
      const ids = rollTalentChoices(kael, 3, seeded(seed)).map((t) => t.id);
      expect(ids).not.toContain('k_cleave');
      expect(ids).not.toContain('k_bash_plus');
    }
  });

  it('tops up with generic fillers when the hero has run out of own talents', () => {
    const kael = hero('kael');
    const own = ownTalents('kael');
    kael.talents = own.slice(0, -1).map((t) => t.id); // one own talent left
    kael.spells = []; // no 'bash' left either, so Guardbreak+ is out regardless
    const picks = rollTalentChoices(kael, 3, () => 0);
    expect(picks.map((t) => t.id)).toEqual([own[own.length - 1].id, 'any_hardy', 'any_might']);
  });

  it('offers only fillers when every own talent is taken', () => {
    const kael = hero('kael');
    kael.talents = ownTalents('kael').map((t) => t.id);
    const picks = rollTalentChoices(kael, 3, seeded(3));
    expect(picks.map((t) => t.hero)).toEqual(['any', 'any', 'any']);
    expect(new Set(picks.map((t) => t.id)).size).toBe(3);
  });

  it('returns fewer than count when even the fillers run out', () => {
    const kael = hero('kael');
    kael.talents = ownTalents('kael').map((t) => t.id);
    expect(rollTalentChoices(kael, 5, seeded(3))).toHaveLength(3);
  });
});

describe('applyTalent', () => {
  it('records the pick and learns a new skill', () => {
    const kael = hero('kael');
    applyTalent(kael, 'k_cleave');
    expect(kael.talents).toEqual(['k_cleave']);
    expect(kael.spells).toEqual(['bash', 'cleave']);
  });

  it('an upgrade replaces the old spell in the same slot', () => {
    const lyra = hero('lyra');
    applyTalent(lyra, 'l_frost_plus');
    expect(lyra.spells).toEqual(['fire', 'frost_plus']);
  });

  it('an upgrade whose base spell is gone just adds the new spell', () => {
    const lyra = hero('lyra');
    lyra.spells = ['fire'];
    applyTalent(lyra, 'l_frost_plus');
    expect(lyra.spells).toEqual(['fire', 'frost_plus']);
  });

  it('does not learn a spell twice', () => {
    const kael = hero('kael');
    kael.spells.push('cleave');
    applyTalent(kael, 'k_cleave');
    expect(kael.spells).toEqual(['bash', 'cleave']);
  });

  it('adds flat stats; max MP also fills current MP', () => {
    const lyra = hero('lyra');
    const before = { ...lyra.stats };
    applyTalent(lyra, 'l_font'); // +8 max MP
    expect(lyra.stats.maxMp).toBe(before.maxMp + 8);
    expect(lyra.stats.mp).toBe(before.mp + 8);
    applyTalent(lyra, 'any_might'); // +3 STR, +3 INT
    expect(lyra.stats.str).toBe(before.str + 3);
    expect(lyra.stats.int).toBe(before.int + 3);
  });

  it('adds a rounded percentage of max HP to both max and current HP', () => {
    const kael = hero('kael'); // 60 max HP
    kael.stats.hp = 30;
    applyTalent(kael, 'k_ironskin'); // +20% HP, +4 VIT
    expect(kael.stats.maxHp).toBe(72);
    expect(kael.stats.hp).toBe(42);
    expect(kael.stats.vit).toBe(14);
    applyTalent(kael, 'any_hardy'); // +12% of 72 = 8.64 → 9
    expect(kael.stats.maxHp).toBe(81);
    expect(kael.stats.hp).toBe(51);
  });

  it('a percentage HP talent does not revive a fallen hero', () => {
    const kael = hero('kael');
    kael.stats.hp = 0;
    applyTalent(kael, 'any_hardy');
    expect(kael.stats.maxHp).toBe(67);
    expect(kael.stats.hp).toBe(0);
  });

  it('repeatable fillers stack in the talents list', () => {
    const mira = hero('mira');
    applyTalent(mira, 'any_swift');
    applyTalent(mira, 'any_swift');
    expect(mira.talents).toEqual(['any_swift', 'any_swift']);
    expect(mira.stats.agi).toBe(7 + 6);
  });

  it('ignores an unknown id', () => {
    const kael = hero('kael');
    const snapshot = JSON.stringify(kael);
    applyTalent(kael, 'nope');
    expect(JSON.stringify(kael)).toBe(snapshot);
  });

  // Suspected bug (latent: no talent uses a flat maxHp stat today). The hpPct
  // branch only adds current HP while hp > 0, but the flat-stats branch adds
  // to hp unconditionally, so a flat +maxHp talent would revive a KO'd hero.
  it.fails('a flat max-HP talent does not revive a fallen hero', () => {
    const probe: Talent = { id: '__test_flat_hp', hero: 'any', kind: 'stat', stats: { maxHp: 10 }, name: 'Probe', desc: '' };
    TALENTS[probe.id] = probe;
    try {
      const kael = hero('kael');
      kael.stats.hp = 0;
      applyTalent(kael, probe.id);
      expect(kael.stats.hp).toBe(0);
    } finally {
      delete TALENTS[probe.id];
    }
  });
});

describe('talentPerks', () => {
  it('is empty for no talents, stat talents and unknown ids', () => {
    expect(talentPerks([])).toEqual({});
    expect(talentPerks(['k_ironskin', 'any_might', 'nope'])).toEqual({});
  });

  it('collects numeric and boolean perks', () => {
    expect(talentPerks(['k_riposte', 'k_rhythm', 'm_angel'])).toEqual({
      counterChance: 0.4, attackMpBonus: 2, killMp: 2, deathSave: true,
    });
  });

  it('adds numeric perks together', () => {
    expect(talentPerks(['l_font', 'm_light'])).toEqual({ mpRegen: 4 });
  });

  it('multiplies spell damage multipliers instead of adding them', () => {
    expect(talentPerks(['l_overload'])).toEqual({ spellDmgMult: 1.3 });
    expect(talentPerks(['l_overload', 'l_overload']).spellDmgMult).toBeCloseTo(1.69);
  });

  it('does not include one-off stat changes from passive talents', () => {
    expect(talentPerks(['m_zealot'])).toEqual({ holyAttack: true });
  });
});

describe('talentPicksBetween', () => {
  it(`earns a pick on every level divisible by ${TALENT_EVERY}`, () => {
    expect(TALENT_EVERY).toBe(2);
    expect(talentPicksBetween(1, 2)).toBe(1);
    expect(talentPicksBetween(2, 3)).toBe(0);
    expect(talentPicksBetween(1, 5)).toBe(2);
    expect(talentPicksBetween(1, 6)).toBe(3);
  });

  it('counts the target level but not the starting one', () => {
    expect(talentPicksBetween(2, 4)).toBe(1);
    expect(talentPicksBetween(3, 4)).toBe(1);
  });

  it('is zero when no level is gained (or levels go down)', () => {
    expect(talentPicksBetween(4, 4)).toBe(0);
    expect(talentPicksBetween(5, 3)).toBe(0);
  });
});
