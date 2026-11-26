/**
 * 推理的结构：每一条读数都和两种解释相容，单类证据下不了结论，四类齐了一定下得了。
 * 这些性质只取决于 content/truths.ts 里的真相表，与数值无关。
 */
import { describe, expect, it } from 'vitest';
import { FEATURE_IDS, TRUTHS, TRUTH_IDS, possible } from '../src/content/truths';
import type { Feature, TruthId } from '../src/content/truths';
import { compatible, readProbes, readings, remaining } from '../src/core/deduce';
import { createGame, leadPlace, publicView, reduce } from '../src/core/game';
import type { ProbeReport } from '../src/core/types';
import { rich } from './helpers';

/** 一种真相下所有可能的世界：每个“两样都可能”的特征各取两种。 */
function worlds(truth: TruthId): Record<Feature, boolean>[] {
  let out: Record<Feature, boolean>[] = [{} as Record<Feature, boolean>];
  for (const f of FEATURE_IDS) out = out.flatMap((w) => possible(truth, f).map((v) => ({ ...w, [f]: v })));
  return out;
}

describe('推理的结构', () => {
  it('每个特征上恰好有一种真相“两样都可能”，三种真相各至少有一处', () => {
    for (const f of FEATURE_IDS) expect(TRUTH_IDS.filter((t) => TRUTHS[t].features[f] === 'either')).toHaveLength(1);
    for (const t of TRUTH_IDS) expect(FEATURE_IDS.some((f) => TRUTHS[t].features[f] === 'either')).toBe(true);
  });

  it('任何一条读数都恰好和两种解释相容：单类证据下不了结论', () => {
    for (const f of FEATURE_IDS) {
      for (const v of [true, false]) expect(compatible({ [f]: v })).toHaveLength(2);
    }
  });

  it('四类证据齐了，每一种可能的世界都只剩一种解释，而且是对的', () => {
    for (const t of TRUTH_IDS) for (const w of worlds(t)) expect(compatible(w)).toEqual([t]);
  });

  it('两类证据就够的世界占多数，但不是全部：有时要第三类', () => {
    let pairs = 0;
    let enough = 0;
    for (const t of TRUTH_IDS) {
      for (const w of worlds(t)) {
        for (let i = 0; i < FEATURE_IDS.length; i++) {
          for (let j = i + 1; j < FEATURE_IDS.length; j++) {
            const a = FEATURE_IDS[i]!;
            const b = FEATURE_IDS[j]!;
            pairs++;
            if (compatible({ [a]: w[a], [b]: w[b] }).length === 1) enough++;
          }
        }
      }
    }
    expect(enough / pairs).toBeGreaterThan(0.4);
    expect(enough / pairs).toBeLessThan(0.9);
  });

  it('每一局开局时定下的读数，都在这种真相允许的范围里', () => {
    for (let seed = 1; seed <= 100; seed++) {
      for (const t of TRUTH_IDS) {
        const w = createGame(seed, t).world.readings;
        for (const f of FEATURE_IDS) expect(possible(t, f)).toContain(w[f]);
      }
    }
  });

  it('“两样都可能”的特征，两样都会出现，大约各半', () => {
    for (const t of TRUTH_IDS) {
      for (const f of FEATURE_IDS) {
        if (TRUTHS[t].features[f] !== 'either') continue;
        const yes = Array.from({ length: 200 }, (_, i) => createGame(i + 1, t).world.readings[f]).filter(Boolean).length;
        expect(yes).toBeGreaterThan(60);
        expect(yes).toBeLessThan(140);
      }
    }
  });
});

describe('从观测里读', () => {
  const report = (lostAt: number | null): ProbeReport => ({ from: 'home', launchedYear: 0, reportYear: 100, distance: 80, lostAt });

  it('探测器：有一艘掠过就是“能掠过”；两艘在同一处没了声音才是“同一距离失联”；只有一艘失联读不出', () => {
    expect(readProbes([report(null)])).toBe(false);
    expect(readProbes([report(3.2)])).toBeNull();
    expect(readProbes([report(3.2), report(41.7)])).toBeNull();
    expect(readProbes([report(3.2), report(3.2)])).toBe(true);
    expect(readProbes([report(3.2), report(null)])).toBe(false);
  });

  it('粗的图读不出；细的结果和开局定下的读数一致', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const start = rich(createGame(seed, 'hunter'));
      const ruins = leadPlace(start, 'ruins')!;
      let s = reduce(start, { type: 'depart', to: ruins.system });
      s = reduce(s, { type: 'investigate', mode: 'ai', body: ruins.body });
      expect(readings(publicView(s).evidence).ruins).toBeUndefined();
      expect(remaining(publicView(s))).toHaveLength(3);
      if (s.pending) s = reduce(s, { type: 'rule', item: s.pending, decision: 'veto' });
      s = reduce(s, { type: 'investigate', mode: 'self', body: ruins.body });
      expect(readings(publicView(s).evidence).ruins).toBe(s.world.readings.ruins);
      expect(remaining(publicView(s))).toHaveLength(2);
      expect(remaining(publicView(s))).toContain('hunter');
    }
  });
});
