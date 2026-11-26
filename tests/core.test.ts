import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { COURT, COURT_IDS } from '../src/content/court';
import { LEADS, PLACED_LEADS } from '../src/content/leads';
import { RELICS } from '../src/content/relics';
import { SYSTEMS, SYSTEM_IDS, findBody } from '../src/content/systems';
import type { SystemId } from '../src/content/systems';
import { RESPONSE_IDS, TRUTHS } from '../src/content/truths';
import type { Feature, TruthId } from '../src/content/truths';
import { observe } from '../src/core/evidence';
import { LEAD_LAYOUTS, augmentsAvailable, can, computePerYear, cost, createGame, fate, judge, leadPlace, publicView, reduce, replay } from '../src/core/game';
import type { Action, EndingId, EvidenceState, GameState, ProbeState } from '../src/core/types';
import { NORMAL, play as playBot } from '../scripts/bot';
import { ALL_TRUTHS, B, allKeys, carefulRoute, deepFreeze, everyEnding, goTo, pendingWith, play, randomWalk, rich } from './helpers';

const SEED = 20261111;

/** 一段与真相无关的开局：建阵列，看风景，飞到双日。 */
const OPENING: Action[] = [
  { type: 'view', body: 'home-2' },
  { type: 'build', mode: 'self', skill: 0.5 },
  { type: 'research', allocation: { propulsion: 3, longevity: 1, harvest: 1, cosmology: 1 } },
  { type: 'slingshot', skill: 0.7 },
  { type: 'depart', to: 'g2' },
];

describe('确定性', () => {
  it('同一个种子和操作序列得到完全相同的状态', () => {
    for (const truth of ALL_TRUTHS) {
      const a = carefulRoute(createGame(SEED, truth));
      const b = carefulRoute(createGame(SEED, truth));
      expect(a).toEqual(b);
    }
  });

  it('重放操作序列得到同一个状态', () => {
    const actions: Action[] = [];
    const walked = randomWalk(createGame(7), 99, 200, (_before, action) => actions.push(action));
    expect(replay(7, undefined, actions)).toEqual(walked);
  });

  it('真相由种子决定，三种都会出现', () => {
    const seen = new Set<TruthId>();
    for (let seed = 1; seed <= 60; seed++) {
      seen.add(createGame(seed).truth);
      expect(createGame(seed).truth).toBe(createGame(seed).truth);
    }
    expect(seen.size).toBe(3);
  });

  it('状态可以存成 JSON 再读回来，之后的结果不变', () => {
    const mid = play(createGame(SEED, 'hunter'), ...OPENING);
    const loaded = JSON.parse(JSON.stringify(mid)) as GameState;
    expect(loaded).toEqual(mid);
    const next: Action = { type: 'view', body: 'g2-1' };
    expect(reduce(loaded, next)).toEqual(reduce(mid, next));
  });

  it('reduce 不修改传入的状态', () => {
    const start = deepFreeze(createGame(SEED, 'dream'));
    const snapshot = JSON.stringify(start);
    const end = randomWalk(start, 5, 120, (before) => deepFreeze(before));
    expect(JSON.stringify(start)).toBe(snapshot);
    expect(end).not.toBe(start);
  });

  it('日志按年份排列', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const years = randomWalk(createGame(seed), seed * 17, 300).log.map((e) => e.year);
      expect(years).toEqual([...years].sort((a, b) => a - b));
    }
  });

  it('不合法的操作被拒绝，原因与 can 一致', () => {
    const s = createGame(SEED);
    const bad: Action = { type: 'depart', to: 'home' };
    expect(can(s, bad)).toBe('舰队已经在这里。');
    expect(() => reduce(s, bad)).toThrow('舰队已经在这里。');
  });
});

describe('视图不泄密', () => {
  it('开局时三种真相的视图完全相同', () => {
    const views = ALL_TRUTHS.map((t) => publicView(createGame(SEED, t)));
    expect(views[1]).toEqual(views[0]);
    expect(views[2]).toEqual(views[0]);
  });

  it('做完与真相无关的操作后，视图只在命运的格数上不同', () => {
    const states = ALL_TRUTHS.map((t) => play(createGame(SEED, t), ...OPENING));
    expect(new Set(states.map((s) => fate(s))).size).toBe(3);
    const rest = states.map((s) => ({ ...publicView(s), fateLevel: 0 }));
    expect(rest[1]).toEqual(rest[0]);
    expect(rest[2]).toEqual(rest[0]);
  });

  it('命运在视图里只有格数：建一座阵列、发一艘探测器的当下，三种真相的视图完全相同', () => {
    const views = ALL_TRUTHS.map((t) => publicView(play(createGame(SEED, t), { type: 'build', mode: 'self', skill: 0.5 }, { type: 'probe' })));
    expect(views[0]!.fateLevel).toBe(0);
    expect(views[1]).toEqual(views[0]);
    expect(views[2]).toEqual(views[0]);
  });

  it('在途的探测器：视图里只有预计的年份，看不出它会不会失联', () => {
    for (const truth of ALL_TRUTHS) {
      const s = play(createGame(SEED, truth), { type: 'probe' });
      const seen = publicView(s).probes[0]!;
      expect(Object.keys(seen).sort()).toEqual(['etaYear', 'from', 'launchedYear', 'reported']);
      expect(seen.etaYear).toBe(play(createGame(SEED, 'dream'), { type: 'probe' }).probes[0]!.etaYear);
    }
  });

  it('结局之前的视图里没有真相、种子和随机数状态', () => {
    for (const truth of ALL_TRUTHS) {
      let s = createGame(SEED, truth);
      s = randomWalk(s, 11, 60, (_b, _a, after) => {
        if (after.ending) return;
        const view = publicView(after);
        const keys = allKeys(view);
        expect(view.ending).toBeNull();
        for (const forbidden of ['truth', 'seed', 'rng', 'weights', 'trap', 'fate', 'silenceRadius', 'world', 'readings']) expect(keys.has(forbidden)).toBe(false);
      });
    }
  });

  it('干扰项在视图里和真正的信号用同一个标记', () => {
    let s = play(rich(createGame(SEED)), { type: 'depart', to: 'p12' });
    const anomalies = publicView(s).bodies.map((b) => b.anomaly);
    expect(anomalies).toContain('signal');
    expect(JSON.stringify(publicView(s).bodies)).not.toContain('pulsar');
    s = play(s, { type: 'tune', mode: 'ai', body: 'p12-1' });
    const seen = publicView(s).evidence[0]!;
    expect(seen.kind === 'signal' && seen.natural).toBeNull();
  });

  it('结局时揭开真相', () => {
    for (const truth of ALL_TRUTHS) {
      const end = play(createGame(SEED, truth), { type: 'conclude', conclusion: 'dream', response: 'ban' });
      expect(publicView(end).ending?.truth).toBe(truth);
    }
  });
});

describe('证据只看读数', () => {
  const R = (over: Partial<Record<Feature, boolean>> = {}): Record<Feature, boolean> => ({ signal: false, infrared: false, ruins: false, probe: false, ...over });
  const fine: EvidenceState = {
    signal: { clarity: 1, seed: 1, year: 0 },
    infrared: { fine: true, seed: 2, year: 0 },
    ruins: { fine: true, seed: 3, year: 0 },
  };
  const one = (readings: Record<Feature, boolean>, evidence: EvidenceState, id: string) => observe(readings, evidence).find((o) => o.id === id)!;

  it('细的结果：每类证据的两种读数看得出不同，读数也写在观测里', () => {
    for (const f of ['signal', 'infrared', 'ruins'] as const) {
      const yes = one(R({ [f]: true }), fine, f);
      const no = one(R({ [f]: false }), fine, f);
      expect(JSON.stringify(yes)).not.toBe(JSON.stringify(no));
      expect('reading' in yes && yes.reading).toBe(true);
      expect('reading' in no && no.reading).toBe(false);
    }
  });

  it('一类证据只受它自己那个读数影响', () => {
    for (const f of ['signal', 'infrared', 'ruins'] as const) {
      for (const other of ['signal', 'infrared', 'ruins', 'probe'] as const) {
        if (other === f) continue;
        expect(one(R({ [other]: true }), fine, f)).toEqual(one(R(), fine, f));
      }
    }
  });

  it('换一个噪声种子，图不同，读数不变', () => {
    const again: EvidenceState = { signal: { clarity: 1, seed: 77, year: 0 }, infrared: { fine: true, seed: 78, year: 0 }, ruins: { fine: true, seed: 79, year: 0 } };
    for (const readings of [R(), R({ signal: true, infrared: true, ruins: true })]) {
      const a = observe(readings, fine);
      const b = observe(readings, again);
      expect(b.map((o) => ('reading' in o ? o.reading : null))).toEqual(a.map((o) => ('reading' in o ? o.reading : null)));
      expect(JSON.stringify(b)).not.toBe(JSON.stringify(a));
    }
  });

  it('读数相同的两种真相，玩家看到的证据一模一样', () => {
    // 找一个种子：猎手局的旧信号没有攀升、红外里有点源，和入梦局一样。
    let seed = 1;
    while (createGame(seed, 'hunter').world.readings.signal || !createGame(seed, 'hunter').world.readings.infrared) seed++;
    const collect = (truth: TruthId): unknown => {
      let s = rich(createGame(seed, truth));
      for (const lead of ['signal', 'infrared'] as const) {
        const place = leadPlace(s, lead)!;
        if (s.location !== place.system) s = goTo(s, place.system);
        if (!s.bodies[place.body]!.anomalyKnown) s = goTo(goTo(s, 'home'), place.system);
        s = play(s, lead === 'signal' ? { type: 'tune', mode: 'self', body: place.body, skill: 1 } : { type: 'investigate', mode: 'self', body: place.body });
        while (s.pending) s = reduce(s, { type: 'rule', item: s.pending, decision: 'veto' });
      }
      return publicView(s).evidence;
    };
    expect(collect('hunter')).toEqual(collect('dream'));
  });

  it('粗的结果：图的分辨率低、噪声大，没有读数；两种读数写出来是同一句话', () => {
    const coarse: EvidenceState = { infrared: { fine: false, seed: 2, year: 0 }, ruins: { fine: false, seed: 3, year: 0 } };
    for (const o of observe(R({ infrared: true, ruins: true }), coarse)) {
      if (o.kind === 'infrared') {
        expect(o.grid.length).toBe(B.evidence.infraredSize / B.evidence.infraredCoarseBlock);
        expect(o.reading).toBeNull();
      }
      if (o.kind === 'ruins') {
        expect(o.cells.length).toBe(B.evidence.ruinsSize / B.evidence.ruinsCoarseBlock);
        expect(o.reading).toBeNull();
      }
    }
    const facts = (readings: Record<Feature, boolean>): string[][] => observe(readings, coarse).map((o) => o.facts);
    expect(facts(R({ infrared: true, ruins: true }))).toEqual(facts(R()));
  });

  it('旧信号：清晰度够高才量得出功率的变化', () => {
    const at = (clarity: number) => one(R({ signal: true }), { signal: { clarity, seed: 1, year: 0 } }, 'signal');
    const low = at(B.tune.detailAt - 0.01);
    const high = at(B.tune.detailAt);
    expect(low.kind === 'signal' && low.reading).toBeNull();
    expect(low.facts.join('')).toContain('量不出');
    expect(high.kind === 'signal' && high.reading).toBe(true);
    expect(high.facts.join('')).toMatch(/是首段的 [\d.]+ 倍/);
  });

  it('干扰项要清晰度 0.5 以上才认得出是自然现象，而且与读数无关', () => {
    const at = (readings: Record<Feature, boolean>, clarity: number) => one(readings, { pulsar: { clarity, seed: 9, year: 0 } }, 'pulsar');
    const natural = (clarity: number): boolean | null => {
      const o = at(R(), clarity);
      return o.kind === 'signal' ? o.natural : null;
    };
    expect(natural(B.tune.ai)).toBeNull();
    expect(natural(0.5)).toBe(true);
    expect(at(R({ signal: true, infrared: true, ruins: true, probe: true }), 0.8)).toEqual(at(R(), 0.8));
  });
});

describe('两种时间', () => {
  /** 到遗迹所在的星系，手里有足够的能源。 */
  const start = (): GameState => play(rich(createGame(SEED, 'hunter')), { type: 'build', mode: 'self', skill: 0.5 });
  const ruins = leadPlace(createGame(SEED, 'hunter'), 'ruins')!;
  const base = (): GameState => goTo(start(), ruins.system);

  const pairs: [string, Action, Action][] = [
    ['调查', { type: 'investigate', mode: 'self', body: ruins.body }, { type: 'investigate', mode: 'ai', body: ruins.body }],
    ['采集', { type: 'harvest', mode: 'self', body: ruins.body }, { type: 'harvest', mode: 'ai', body: ruins.body }],
    ['建阵列', { type: 'build', mode: 'self', skill: 0.5 }, { type: 'build', mode: 'ai' }],
  ];

  for (const [name, self, ai] of pairs) {
    it(`${name}：亲自做只花清醒日，交给 AI 只花世界年`, () => {
      const s = base();
      const a = reduce(s, self);
      expect(a.year).toBe(s.year);
      expect(a.wakeDays).toBeLessThan(s.wakeDays);
      expect(a.delegatedYears).toBe(s.delegatedYears);

      const b = reduce(s, ai);
      expect(b.wakeDays).toBe(s.wakeDays);
      expect(b.year).toBeGreaterThan(s.year);
      expect(b.delegatedYears - s.delegatedYears).toBe(b.year - s.year);
    });
  }

  it('观景只能亲自去', () => {
    const s = createGame(SEED);
    const a = reduce(s, { type: 'view', body: 'home-3' });
    expect([a.year, s.wakeDays - a.wakeDays]).toEqual([0, B.view.days]);
  });

  it('巡航和等待花世界年，但不算放权', () => {
    const s = createGame(SEED);
    const a = play(s, { type: 'wait', years: 40 }, { type: 'depart', to: 'g2' });
    expect(a.year).toBeGreaterThan(40);
    expect(a.wakeDays).toBe(s.wakeDays);
    expect(a.delegatedYears).toBe(0);
    expect(a.sleptYears).toBe(a.year);
  });
});

describe('命运的驱动', () => {
  const pct = (value: number, full: number): number => (100 * value) / full;

  it('时间：只让世界过去若干年，命运按时间权重上涨', () => {
    for (const truth of ALL_TRUTHS) {
      const s = play(createGame(SEED, truth), { type: 'wait', years: 160 });
      expect(fate(s)).toBeCloseTo(TRUTHS[truth].weights.time * pct(160, B.fate.timeFullYears), 6);
    }
  });

  it('显眼度延迟显现：建成的当下命运不变，过了暴露期才按权重算满', () => {
    const E = B.fate.exposureYears;
    for (const truth of ALL_TRUTHS) {
      const w = TRUTHS[truth].weights;
      const built = play(createGame(SEED, truth), { type: 'build', mode: 'self', skill: 0.5 });
      expect(fate(built)).toBe(0);
      const half = play(built, { type: 'wait', years: E / 2 });
      expect(fate(half)).toBeCloseTo(w.time * pct(E / 2, B.fate.timeFullYears) + w.conspicuity * pct(B.fate.conspicuityPerArray / 2, B.fate.conspicuityFull), 6);
      const full = play(half, { type: 'wait', years: E / 2 }, { type: 'wait', years: 40 });
      expect(fate(full)).toBeCloseTo(w.time * pct(E + 40, B.fate.timeFullYears) + w.conspicuity * pct(B.fate.conspicuityPerArray, B.fate.conspicuityFull), 6);
    }
  });

  it('放权度：交给 AI 做事，命运按时间和放权度两个权重上涨', () => {
    for (const truth of ALL_TRUTHS) {
      const w = TRUTHS[truth].weights;
      const s = play(createGame(SEED, truth), { type: 'harvest', mode: 'ai', body: 'home-1' });
      const expected = w.time * pct(B.harvest.years, B.fate.timeFullYears) + w.delegation * pct(B.harvest.years, B.fate.delegationFullYears);
      expect(fate(s)).toBeCloseTo(expected, 6);
    }
  });

  it('每个驱动各有一种真相最怕它', () => {
    const after = (truth: TruthId, ...actions: Action[]): number => fate(play(createGame(SEED, truth), ...actions));
    const most = (...actions: Action[]): TruthId => [...ALL_TRUTHS].sort((a, b) => after(b, ...actions) - after(a, ...actions))[0]!;
    expect(most({ type: 'wait', years: 100 })).toBe('blackball');
    expect(most({ type: 'build', mode: 'self', skill: 0.5 }, { type: 'probe' }, { type: 'wait', years: 100 })).toBe('hunter');
    // 同样是过去 60 年：交给 AI 做事和冷眠等待，差别只在放权度。
    const delegated = (t: TruthId): number =>
      after(t, { type: 'harvest', mode: 'ai', body: 'home-1' }, { type: 'harvest', mode: 'ai', body: 'home-1' }, { type: 'harvest', mode: 'ai', body: 'home-1' }) -
      after(t, { type: 'wait', years: 60 });
    expect(delegated('dream')).toBeGreaterThan(0);
    expect(delegated('hunter')).toBeCloseTo(0, 6);
    expect(delegated('blackball')).toBeCloseTo(0, 6);
  });

  it('命运只增不减，并且封顶在 100', () => {
    for (const truth of ALL_TRUTHS) {
      randomWalk(createGame(3, truth), 21, 300, (before, _action, after) => {
        expect(fate(after)).toBeGreaterThanOrEqual(fate(before) - 1e-9);
        expect(fate(after)).toBeLessThanOrEqual(100);
      });
    }
  });
});

describe('朝堂', () => {
  const sign = (item: (typeof COURT_IDS)[number]): Action => ({ type: 'rule', item, decision: 'sign' });
  const veto = (item: (typeof COURT_IDS)[number]): Action => ({ type: 'rule', item, decision: 'veto' });

  it('取得第一类证据之后才提出第一件事；有待决事项时不能启航；同一类证据看得更细不会再提', () => {
    let s = rich(createGame(SEED, 'dream'));
    const ruins = leadPlace(s, 'ruins')!;
    s = reduce(s, { type: 'depart', to: ruins.system });
    expect(s.pending).toBeNull();
    s = reduce(s, { type: 'investigate', mode: 'ai', body: ruins.body });
    expect(s.pending).toBe(s.world.court[0]);
    expect(can(s, { type: 'depart', to: 'home' })).toBe('有待决事项时不能启航。');
    const ruled = reduce(s, veto(s.pending!));
    expect(ruled.pending).toBeNull();
    expect(can(ruled, { type: 'depart', to: 'home' })).toBeNull();
    expect(reduce(ruled, { type: 'investigate', mode: 'self', body: ruins.body }).pending).toBeNull();
  });

  it('第二、三类证据之后提出第二、三件；三件事的先后每局不同，每一件都会排在第一个', () => {
    let s = rich(createGame(SEED, 'dream'));
    const veto = (x: GameState): GameState => (x.pending ? reduce(x, { type: 'rule', item: x.pending, decision: 'veto' }) : x);
    for (const lead of ['ruins', 'signal'] as const) {
      const place = leadPlace(s, lead)!;
      s = reduce(rich(s), { type: 'depart', to: place.system });
      s = veto(reduce(s, lead === 'signal' ? { type: 'tune', mode: 'ai', body: place.body } : { type: 'investigate', mode: 'ai', body: place.body }));
    }
    s = reduce(rich(s), { type: 'probe' });
    s = reduce(s, { type: 'wait', years: B.wait.maxYears });
    expect(s.pending).toBe(s.world.court[2]);
    const proposed = s.log.flatMap((e) => (e.t === 'court' ? [e.item] : []));
    expect(proposed).toEqual(s.world.court);
    const first = new Set(Array.from({ length: 60 }, (_, i) => createGame(i + 1).world.court[0]));
    expect(first.size).toBe(3);
  });

  it('信标：远望派出能源，回波加推进科研；守成派不满。否决当场折损权威', () => {
    const s = pendingWith('dream', 'beacon');
    const signed = reduce(s, sign('beacon'));
    expect(signed.beaconYears).toEqual([signed.year]);
    expect(publicView(signed).beacons).toBe(1);
    expect(signed.energy).toBe(s.energy);
    expect(signed.research.points.propulsion - s.research.points.propulsion).toBeCloseTo(60, 6);
    expect(signed.support.outward).toBe(s.support.outward + 15);
    expect(signed.support.guard).toBe(s.support.guard - 15);
    expect(signed.authority).toBeCloseTo(s.authority + COURT.beacon.sign.authority, 6);

    const vetoed = reduce(s, veto('beacon'));
    expect(vetoed.beaconYears).toEqual([]);
    expect(vetoed.support.outward).toBe(s.support.outward - 20);
    expect(vetoed.authority).toBeCloseTo(s.authority + COURT.beacon.veto.authority, 6);
    expect(COURT.beacon.veto.authority).toBeLessThan(0);
  });

  it('万象：科研速度降为七成，清醒日加 6', () => {
    const s = pendingWith('hunter', 'wanxiang');
    const signed = reduce(s, sign('wanxiang'));
    expect(computePerYear(signed)).toBeCloseTo(computePerYear(s) * 0.7, 6);
    expect(signed.wakeDays).toBe(s.wakeDays + 6);
    expect(signed.support.inward).toBe(s.support.inward + 15);
  });

  it('日冕：签字后四条科研线各加 80 点', () => {
    const s = pendingWith('dream', 'corona');
    const signed = reduce(s, sign('corona'));
    for (const line of ['propulsion', 'longevity', 'harvest', 'cosmology'] as const) {
      expect(signed.research.points[line]).toBeCloseTo(s.research.points[line] + 80, 6);
    }
    expect(signed.support.outward).toBe(s.support.outward + 10);
  });

  it('每一件事在恰好一种真相下是陷阱', () => {
    for (const item of COURT_IDS) {
      // 信标的害处有一部分要过了暴露期才显现，所以裁决之后再等一百年来比。
      const harm = (truth: TruthId): number => {
        const s = pendingWith(truth, item);
        const later = (decision: 'sign' | 'veto'): number => {
          const ruled = reduce(s, { type: 'rule', item, decision });
          return fate(ruled.ending ? ruled : reduce(ruled, { type: 'wait', years: 100 }));
        };
        return later('sign') - later('veto');
      };
      const trapped = ALL_TRUTHS.filter((t) => harm(t) >= 20);
      expect(trapped).toEqual([COURT[item].trap.truth]);
    }
  });

  it('签下陷阱，再下对的结论，是迟悟', () => {
    for (const item of COURT_IDS) {
      const truth = COURT[item].trap.truth;
      const s = reduce(pendingWith(truth, item), sign(item));
      const end = s.ending ? s : reduce(s, { type: 'conclude', conclusion: truth, response: TRUTHS[truth].response });
      expect(['late', 'undecided']).toContain(end.ending!.id);
    }
  });

  it('支持度过低的一派，下一程自行其是：权威折损，算作放权；露面之后不满慢慢平复', () => {
    const vetoed = reduce(pendingWith('blackball', 'beacon'), veto('beacon'));
    expect(vetoed.support.outward).toBeLessThan(B.factions.lowSupport);
    const depart: Action = { type: 'depart', to: 'home' };
    const calmState = { ...vetoed, support: { outward: 50, guard: 50, inward: 50 } };
    const angry = reduce(vetoed, depart);
    const calm = reduce(calmState, depart);
    expect(angry.outwardYears).toEqual([vetoed.year]);
    expect(calm.outwardYears).toEqual([]);
    expect(calm.authority - angry.authority).toBeCloseTo(B.factions.rogueAuthority, 6);
    expect(angry.delegatedYears - vetoed.delegatedYears).toBe(B.factions.rogueDelegatedYears);
    expect(calm.delegatedYears).toBe(vetoed.delegatedYears);
    expect(angry.log.some((e) => e.t === 'rogue' && e.faction === 'outward')).toBe(true);
    expect(angry.support.outward).toBe(vetoed.support.outward + B.factions.recoverPerArrival);

    // 守成派关掉最新的一座阵列。
    const withArray = { ...calmState, support: { ...calmState.support, guard: 10 }, arrays: [{ system: 'home' as const, quality: 1, year: 0 }] };
    expect(reduce(withArray, depart).arrays).toEqual([]);
    // 内省派把这一程的一半算力挪走。
    const points = (s: GameState): number => Object.values(s.research.points).reduce((a, b) => a + b, 0);
    const inward = reduce({ ...calmState, support: { ...calmState.support, inward: 10 } }, depart);
    expect(points(inward) - points(vetoed)).toBeCloseTo((points(calm) - points(vetoed)) * (1 - B.factions.inwardComputeShare), 1);
  });
});

describe('科研与航行', () => {
  it('算力按份额分给四条线，升级后生效', () => {
    let s = play(createGame(SEED), { type: 'research', allocation: { propulsion: 1, longevity: 0, harvest: 0, cosmology: 0 } });
    const slow = publicView(s).systems.find((x) => x.id === 'g2')!.travel!.years;
    s = play(s, { type: 'wait', years: 200 });
    const view = publicView(s);
    expect(view.research.find((l) => l.id === 'propulsion')!.level).toBeGreaterThan(0);
    expect(view.research.find((l) => l.id === 'longevity')!.points).toBe(0);
    expect(view.systems.find((x) => x.id === 'g2')!.travel!.years).toBeLessThan(slow);
  });

  it('延寿每升一级增加清醒日', () => {
    const s = play(
      createGame(SEED),
      { type: 'research', allocation: { propulsion: 0, longevity: 1, harvest: 0, cosmology: 0 } },
      { type: 'wait', years: 200 },
    );
    expect(publicView(s).research.find((l) => l.id === 'longevity')!.level).toBe(1);
    expect(s.wakeDays).toBe(B.start.wakeDays + B.research.longevityDays);
  });

  it('宇宙规律：一级 AI 调谐更清楚，二级亲自调查省 3 天，四级 AI 调查减半，五级排除一种错误的解释', () => {
    const at = (s: GameState, lv: number): GameState => ({
      ...s,
      research: { ...s.research, points: { ...s.research.points, cosmology: lv === 0 ? 0 : B.research.thresholds[lv - 1]! } },
    });
    const hunter = rich(createGame(SEED, 'hunter'));
    const ruins = leadPlace(hunter, 'ruins')!;
    const there = play(hunter, { type: 'depart', to: ruins.system });
    const self: Action = { type: 'investigate', mode: 'self', body: ruins.body };
    const ai: Action = { type: 'investigate', mode: 'ai', body: ruins.body };
    expect(cost(at(there, 0), self).days - cost(at(there, 2), self).days).toBe(B.research.cosmology.investigateDaysSaved);
    expect(cost(at(there, 4), ai).years).toBe(cost(at(there, 0), ai).years * B.research.cosmology.aiInvestigateFactor);

    const signal = leadPlace(hunter, 'signal')!;
    const listening = play(hunter, { type: 'depart', to: signal.system });
    const tune: Action = { type: 'tune', mode: 'ai', body: signal.body };
    expect(reduce(at(listening, 0), tune).evidence.signal!.clarity).toBe(B.tune.ai);
    expect(reduce(at(listening, 1), tune).evidence.signal!.clarity).toBe(B.research.cosmology.aiTuneClarity);

    const all: Action = { type: 'research', allocation: { propulsion: 0, longevity: 0, harvest: 0, cosmology: 1 } };
    let s = play(rich(createGame(SEED, 'hunter')), all);
    while (!s.eliminated && !s.ending) s = play(s, { type: 'wait', years: 100 });
    expect(s.eliminated).not.toBeNull();
    expect(s.eliminated).not.toBe('hunter');
  });

  it('弹弓：亲手做得好比 AI 快，在脉冲星旁效果乘 1.5', () => {
    const s = createGame(SEED);
    const years = (x: GameState): number => publicView(x).systems.find((v) => v.id === 'g2')!.travel!.years;
    const good = reduce(s, { type: 'slingshot', skill: 1 });
    const poor = reduce(s, { type: 'slingshot', skill: 0 });
    expect(good.slingshot).toBeCloseTo(B.slingshot.max, 6);
    expect(poor.slingshot).toBeCloseTo(B.slingshot.min, 6);
    expect(years(good)).toBeLessThan(years(s));
    expect(years(poor)).toBeGreaterThan(years(s));

    const atPulsar = reduce(reduce(rich(s), { type: 'depart', to: 'p12' }), { type: 'slingshot', skill: 1 });
    expect(atPulsar.slingshot).toBeCloseTo(B.slingshot.max * 1.5, 6);
  });

  it('抵达脉冲星扣 3 个清醒日；无光没有恒星，不能建阵列', () => {
    // 路上不研究延寿，清醒日的变化就只来自辐射。
    const s = play(rich(createGame(SEED)), { type: 'research', allocation: { propulsion: 1, longevity: 0, harvest: 0, cosmology: 0 } });
    expect(s.wakeDays - reduce(s, { type: 'depart', to: 'p12' }).wakeDays).toBe(3);
    const dark = reduce({ ...s, energy: 500 }, { type: 'depart', to: 'r3' });
    expect(can(dark, { type: 'build', mode: 'ai' })).toBe('这里没有恒星，不能建阵列。');
  });

  it('双日的阵列产出翻倍；点火的技巧决定产出', () => {
    const home = play(createGame(SEED), { type: 'build', mode: 'ai' });
    const twin = play(goTo(createGame(SEED, 'dream'), 'g2'), { type: 'build', mode: 'ai' });
    expect(publicView(twin).incomePerYear).toBeCloseTo(publicView(home).incomePerYear * 2, 6);
    const best = play(createGame(SEED), { type: 'build', mode: 'self', skill: 1 });
    const worst = play(createGame(SEED), { type: 'build', mode: 'self', skill: 0 });
    expect(best.arrays[0]!.quality).toBe(B.build.skillMax);
    expect(worst.arrays[0]!.quality).toBe(B.build.skillMin);
  });

  it('延寿：前三级自动生效，第四、五级是改造，要执政官点头，代价是权威', () => {
    let s = play(createGame(SEED, 'hunter'), { type: 'research', allocation: { propulsion: 0, longevity: 1, harvest: 0, cosmology: 0 } });
    expect(can(s, { type: 'augment' })).toBe('还没有可以接受的改造。');
    while (publicView(s).research.find((l) => l.id === 'longevity')!.level < 4) s = play(s, { type: 'wait', years: 100 });
    // 第四级到了，但清醒日只加了前三级的。
    expect(s.wakeDays).toBe(B.start.wakeDays + 3 * B.research.longevityDays);
    expect(augmentsAvailable(s)).toBe(1);
    expect(publicView(s).augments).toMatchObject({ accepted: 0, available: 1 });

    const after = reduce(s, { type: 'augment' });
    expect(after.wakeDays).toBe(s.wakeDays + B.research.longevityDays);
    expect(after.authority).toBeCloseTo(s.authority - B.research.augmentAuthority, 6);
    expect(can(after, { type: 'augment' })).toBe('还没有可以接受的改造。');
  });
});

describe('探测器', () => {
  /** 发射一艘，等到有消息为止。消息算一类证据，朝堂提出的事一律否决掉。 */
  const launchAndWait = (s: GameState): GameState => {
    let next = reduce(s, { type: 'probe' });
    const probe = next.probes[next.probes.length - 1]!;
    while (next.year < probe.reportYear) next = reduce(next, { type: 'wait', years: Math.min(200, probe.reportYear - next.year) });
    while (next.pending) next = reduce(next, { type: 'rule', item: next.pending, decision: 'veto' });
    return next;
  };
  const energized = (seed: number, truth: TruthId): GameState => ({ ...createGame(seed, truth), energy: 1000 });

  it('有消息之前不是证据；消息不会晚于预计的年份', () => {
    for (const truth of ALL_TRUTHS) {
      const s = play(createGame(SEED, truth), { type: 'probe' });
      const probe = s.probes[0]!;
      expect(s.evidence.probe).toBeUndefined();
      expect(publicView(s).evidence).toEqual([]);
      expect(probe.reportYear).toBeLessThanOrEqual(probe.etaYear);
      const done = launchAndWait(createGame(SEED, truth));
      expect(done.evidence.probe).toEqual({ year: probe.reportYear });
    }
  });

  it('猎手：每一艘都在离 K-41 同一个距离上没了声音，从哪里发射都一样', () => {
    for (let seed = 1; seed <= 20; seed++) {
      let s = energized(seed, 'hunter');
      s = launchAndWait(launchAndWait(s));
      s = launchAndWait(reduce(s, { type: 'depart', to: 'g2' }));
      const lost = s.probes.map((p) => p.lostAt);
      expect(lost).toEqual([s.silenceRadius, s.silenceRadius, s.silenceRadius]);
      expect(s.silenceRadius).toBeGreaterThanOrEqual(B.probe.silenceRadius[0]);
      expect(s.silenceRadius).toBeLessThanOrEqual(B.probe.silenceRadius[1]);
    }
    // 这个距离每局不同，所以单看一次失联的位置认不出来。
    expect(new Set(Array.from({ length: 20 }, (_, i) => createGame(i + 1, 'hunter').silenceRadius)).size).toBeGreaterThan(10);
  });

  it('入梦局里也有一部分这样：那是“请勿打扰”；黑球局里探测器总能掠过（故障除外）', () => {
    const dream = Array.from({ length: 200 }, (_, i) => createGame(i + 1, 'dream'));
    const silenced = dream.filter((s) => s.world.readings.probe);
    expect(silenced.length / dream.length).toBeGreaterThan(0.35);
    expect(silenced.length / dream.length).toBeLessThan(0.65);
    for (const s of silenced.slice(0, 10)) expect(launchAndWait(s).probes[0]!.lostAt).toBe(s.silenceRadius);
    expect(Array.from({ length: 50 }, (_, i) => createGame(i + 1, 'blackball').world.readings.probe).some(Boolean)).toBe(false);
  });

  it('读数相同的局，探测器的消息一模一样，与真相无关', () => {
    let compared = 0;
    for (let seed = 1; seed <= 200 && compared < 20; seed++) {
      const dream = createGame(seed, 'dream');
      const other = createGame(seed, dream.world.readings.probe ? 'hunter' : 'blackball');
      const seen = (s: GameState) => publicView(launchAndWait(s)).evidence.find((o) => o.id === 'probe');
      expect(seen(other)).toEqual(seen(dream));
      compared++;
    }
    expect(compared).toBe(20);
  });

  it('能够掠过的局里，约四分之一因故障失联，位置随机', () => {
    let lost = 0;
    const places = new Set<number>();
    for (let seed = 1; seed <= 400; seed++) {
      const at = launchAndWait(createGame(seed, 'blackball')).probes[0]!.lostAt;
      if (at !== null) {
        lost++;
        places.add(at);
      }
    }
    expect(lost / 400).toBeGreaterThan(B.probe.failureRate - 0.07);
    expect(lost / 400).toBeLessThan(B.probe.failureRate + 0.07);
    expect(places.size).toBeGreaterThan(50);
  });

  it('宇宙规律三级之后，探测器的故障少了', () => {
    let lost = 0;
    for (let seed = 1; seed <= 400; seed++) {
      const s = createGame(seed, 'blackball');
      const reliable = { ...s, research: { ...s.research, points: { ...s.research.points, cosmology: B.research.thresholds[2]! } } };
      if (launchAndWait(reliable).probes[0]!.lostAt !== null) lost++;
    }
    expect(lost / 400).toBeGreaterThan(B.research.cosmology.reliableFailureRate - 0.05);
    expect(lost / 400).toBeLessThan(B.research.cosmology.reliableFailureRate + 0.05);
  });

  it('一次故障失联和掐断，写出来是同一种话', () => {
    const facts = (s: GameState): string => {
      const o = publicView(s).evidence.find((e) => e.id === 'probe')!;
      return o.facts[0]!.replace(/[0-9.]+ 光年/, 'X 光年');
    };
    let failed: GameState | null = null;
    for (let seed = 1; seed <= 60 && !failed; seed++) {
      const s = launchAndWait(createGame(seed, 'blackball'));
      if (s.probes[0]!.lostAt !== null) failed = s;
    }
    expect(failed).not.toBeNull();
    expect(facts(failed!)).toBe(facts(launchAndWait(createGame(failed!.seed, 'hunter'))));
  });

  it('多艘探测器的消息都留在同一条证据里', () => {
    const s = launchAndWait(launchAndWait(energized(SEED, 'hunter')));
    const o = publicView(s).evidence.find((e) => e.id === 'probe')!;
    expect(o.kind === 'probe' && o.reports.map((r) => r.lostAt)).toEqual([s.silenceRadius, s.silenceRadius]);
    const state: ProbeState[] = s.probes;
    expect(state.every((p) => p.reported)).toBe(true);
  });
});

describe('权威', () => {
  it('每次抵达露面，权威小幅上升', () => {
    const s = { ...createGame(SEED), energy: 1000 };
    const t = publicView(s).systems.find((x) => x.id === 'g2')!.travel!;
    const arrived = reduce(s, { type: 'depart', to: 'g2' });
    expect(arrived.authority).toBeCloseTo(s.authority - t.years / B.authority.sleepYearsPerPoint + B.authority.perArrival, 2);
  });

  it('连续冷眠超过一定年数，权威流失加快；亲自做一件事就重新计数', () => {
    const A = B.authority;
    const start = createGame(SEED);
    const nap: Action = { type: 'wait', years: 200 };
    const straight = play(start, nap, nap, nap);
    const gentle = A.longSleepAfter / A.sleepYearsPerPoint;
    const fast = (600 - A.longSleepAfter) / A.longSleepYearsPerPoint;
    expect(start.authority - straight.authority).toBeCloseTo(gentle + fast, 1);

    // 中间醒来看一眼风景，就不算连续。
    const broken = play(start, nap, { type: 'view', body: 'home-1' }, nap, { type: 'view', body: 'home-2' }, nap);
    expect(start.authority - broken.authority).toBeCloseTo(600 / A.sleepYearsPerPoint, 1);
    expect(broken.sleepStreak).toBe(200);
  });
});

describe('可通关', () => {
  for (const truth of ALL_TRUTHS) {
    it(`${TRUTHS[truth].name}：只看视图、照“下一步”走、用排除法推理，多数局走得到“明断”`, () => {
      const games = Array.from({ length: 12 }, (_, i) => playBot(NORMAL, i + 1, truth));
      expect(games.filter((o) => o.ending === 'clear').length).toBeGreaterThanOrEqual(8);
      for (const o of games) if (o.ending === 'clear') expect(o.correct).toBe(true);
    });
  }
});

describe('结局表', () => {
  const end = (s: GameState, conclusion: TruthId, response: (typeof RESPONSE_IDS)[number]): EndingId =>
    reduce(s, { type: 'conclude', conclusion, response }).ending!.id;

  it('明断：结论对，回应对，权威不低于 40', () => {
    expect(end(createGame(SEED, 'hunter'), 'hunter', 'silence')).toBe('clear');
  });

  it('迟悟：结论对，回应对，但签过这种真相下的陷阱', () => {
    expect(judge('hunter', 'hunter', 'silence', 100, true)).toBe('late');
    expect(judge('hunter', 'hunter', 'silence', 10, true)).toBe('late');
    expect(judge('hunter', 'dream', 'silence', 100, true)).toBe('lucky');
  });

  it('知而不能行：结论对，回应对，权威低于 40', () => {
    let s = createGame(SEED, 'hunter');
    while (s.authority >= B.authority.threshold) s = reduce(s, { type: 'harvest', mode: 'ai', body: 'home-3' });
    expect(end(s, 'hunter', 'silence')).toBe('powerless');
  });

  it('侥幸：结论错，但回应在真实的真相下无害', () => {
    expect(end(createGame(SEED, 'hunter'), 'blackball', 'ban')).toBe('lucky');
    expect(end(createGame(SEED, 'hunter'), 'dream', 'silence')).toBe('lucky');
  });

  it('失察：其余情况', () => {
    expect(end(createGame(SEED, 'hunter'), 'dream', 'covenant')).toBe('failed');
    expect(end(createGame(SEED, 'hunter'), 'hunter', 'covenant')).toBe('failed');
  });

  it('未决：命运满 100', () => {
    let s = createGame(SEED, 'dream');
    while (!s.ending) s = reduce(s, { type: 'harvest', mode: 'ai', body: 'home-3' });
    expect(s.ending.id).toBe('undecided');
    expect(fate(s)).toBe(100);
  });

  it('长眠：清醒日用完', () => {
    let s = createGame(SEED, 'dream');
    const tour: Action[] = [];
    for (const sys of Object.values(SYSTEMS)) for (const b of sys.bodies) tour.push({ type: 'harvest', mode: 'self', body: b.id });
    while (!s.ending) {
      const next = tour.find((a) => can(s, a) === null) ?? ({ type: 'view', body: 'home-1' } as Action);
      if (can(s, next)) s = { ...s, wakeDays: 2 };
      s = reduce(s, next);
    }
    expect(s.ending.id).toBe('sleep');
    expect(s.wakeDays).toBe(0);
  });

  it('七个结局都走得到', () => {
    expect(everyEnding(SEED).map((s) => s.ending?.id)).toEqual(['clear', 'powerless', 'late', 'lucky', 'failed', 'undecided', 'sleep']);
  });

  it('回应的对错：每种真相下恰好一种回应是对的，其余的有害或无害', () => {
    const table: Record<TruthId, Record<string, 'right' | 'harmless' | 'harmful'>> = {
      dream: { covenant: 'right', silence: 'harmful', ban: 'harmless' },
      hunter: { covenant: 'harmful', silence: 'right', ban: 'harmless' },
      blackball: { covenant: 'harmful', silence: 'harmless', ban: 'right' },
    };
    for (const truth of ALL_TRUTHS) {
      const wrong = ALL_TRUTHS.find((t) => t !== truth)!;
      for (const response of RESPONSE_IDS) {
        const kind = table[truth][response];
        expect(judge(truth, truth, response, 100)).toBe(kind === 'right' ? 'clear' : 'failed');
        expect(judge(truth, wrong, response, 100)).toBe(kind === 'harmful' ? 'failed' : 'lucky');
      }
    }
  });
});

describe('不会卡死', () => {
  it('随机操作不会把状态弄坏，也总有下一步可走', () => {
    const endings = new Set<EndingId>();
    for (let seed = 1; seed <= 150; seed++) {
      const end = randomWalk(createGame(seed), seed * 31, 400, (_before, _action, after) => {
        expect(Number.isFinite(after.energy) && after.energy >= 0).toBe(true);
        expect(after.authority).toBeGreaterThanOrEqual(0);
        expect(after.authority).toBeLessThanOrEqual(100);
        expect(JSON.stringify(after)).not.toContain('null,null');
        if (!after.ending) {
          // 只要还没结局，总可以让 AI 去采集来换能源，或者下结论。
          expect(can(after, { type: 'harvest', mode: 'ai', body: SYSTEMS[after.location].bodies[0]!.id })).toBeNull();
          expect(can(after, { type: 'conclude', conclusion: 'dream', response: 'ban' })).toBeNull();
        }
      });
      if (end.ending) endings.add(end.ending.id);
    }
    expect(endings.size).toBeGreaterThanOrEqual(4);
  });

  it('能源见底时，靠采集总能攒够去最近一站的能源', () => {
    // 无光只有一个天体，又不能建阵列，是最容易困住的地方。
    let s: GameState = { ...createGame(SEED, 'hunter'), location: 'r3', visited: ['home', 'r3'], energy: 0 };
    let harvests = 0;
    while (can(s, { type: 'depart', to: 'j14' }) && harvests++ < 20) s = reduce(s, { type: 'harvest', mode: 'self', body: 'r3-1' });
    expect(can(s, { type: 'depart', to: 'j14' })).toBeNull();
    expect(harvests).toBeLessThanOrEqual(12);
  });
});

describe('线索', () => {
  const ids = (s: GameState): string[] => publicView(s).leads.map((l) => l.id);
  /** 启航，到了之后把朝堂上的事否决掉，免得挡住下一程。 */
  const fly = (s: GameState, to: SystemId): GameState => {
    let t = play(rich(s), { type: 'depart', to });
    while (t.pending) t = play(t, { type: 'rule', item: t.pending, decision: 'veto' });
    return t;
  };

  it('出发时档案里有三条线索，线索指到的天体知道有异常', () => {
    const s = createGame(SEED);
    expect(ids(s)).toEqual(['ruins', 'signal', 'probe']);
    expect(s.bodies[leadPlace(s, 'ruins')!.body]!.anomalyKnown).toBe(true);
    expect(s.bodies[leadPlace(s, 'signal')!.body]!.anomalyKnown).toBe(true);
    expect(s.bodies[leadPlace(s, 'infrared')!.body]!.anomalyKnown).toBe(false);
    expect(s.bodies['p12-1']!.anomalyKnown).toBe(false);
    expect(s.log.filter((e) => e.t === 'lead')).toHaveLength(3);
  });

  it('遗迹、旧信号、红外每局落在候选的天体上，三者各在一个星系；所有布局都会出现；同一个种子三种真相下一样', () => {
    const seen = new Set<string>();
    for (let seed = 1; seed <= 300; seed++) {
      const s = createGame(seed);
      const systems = PLACED_LEADS.map((id) => {
        const body = s.world.leads[id];
        expect(Object.keys(LEADS[id].places)).toContain(body);
        return findBody(body)!.system;
      });
      expect(new Set(systems).size).toBe(3);
      seen.add(JSON.stringify(s.world.leads));
      if (seed <= 20) for (const t of ALL_TRUTHS) expect(createGame(seed, t).world.leads).toEqual(s.world.leads);
    }
    expect(seen.size).toBe(LEAD_LAYOUTS.length);
    expect(LEAD_LAYOUTS.length).toBeGreaterThanOrEqual(5);
  });

  it('途中出现另外两条，不管走哪条路线', () => {
    for (const route of [['g2', 'm7'], ['p12', 'r3'], ['m7', 'g2']] as const) {
      let s = fly(createGame(SEED), route[0]);
      expect(ids(s)).toEqual(['ruins', 'signal', 'probe', 'pulsar']);
      expect(s.bodies['p12-1']!.anomalyKnown).toBe(true);
      s = fly(s, route[1]);
      expect(ids(s)).toEqual(['ruins', 'signal', 'probe', 'pulsar', 'infrared']);
    }
  });

  it('没出现的线索，那里的异常不能调查', () => {
    const s = rich(createGame(SEED));
    const ir = leadPlace(s, 'infrared')!;
    expect(can({ ...s, location: ir.system }, { type: 'investigate', mode: 'self', body: ir.body })).not.toBeNull();
  });

  it('线索的进展：AI 的结果算一半，亲自查清才算取得；探测器要有两艘的消息', () => {
    const status = (s: GameState, id: string): string => publicView(s).leads.find((l) => l.id === id)!.status;
    let s = rich(createGame(SEED, 'dream'));
    const ruins = leadPlace(s, 'ruins')!;
    const signal = leadPlace(s, 'signal')!;
    expect(status(s, 'ruins')).toBe('open');
    s = play(fly(s, ruins.system), { type: 'investigate', mode: 'ai', body: ruins.body });
    expect(status(s, 'ruins')).toBe('partial');
    while (s.pending) s = play(s, { type: 'rule', item: s.pending, decision: 'veto' });
    s = play(s, { type: 'investigate', mode: 'self', body: ruins.body });
    expect(status(s, 'ruins')).toBe('done');

    s = play(fly(s, signal.system), { type: 'tune', mode: 'ai', body: signal.body });
    while (s.pending) s = play(s, { type: 'rule', item: s.pending, decision: 'veto' });
    expect(status(s, 'signal')).toBe('partial');
    s = play(s, { type: 'tune', mode: 'self', body: signal.body, skill: 1 });
    expect(status(s, 'signal')).toBe('done');

    s = play(rich(s), { type: 'probe' });
    expect(status(s, 'probe')).toBe('partial');
    s = play(rich(s), { type: 'probe' }, { type: 'wait', years: 200 });
    while (s.pending) s = play(s, { type: 'rule', item: s.pending, decision: 'veto' });
    expect(s.probes.every((p) => p.reported)).toBe(true);
    expect(status(s, 'probe')).toBe('done');
  });

  it('星图上标出每个星系的线索进展到哪一步', () => {
    const lead = (s: GameState, id: SystemId) => publicView(s).systems.find((v) => v.id === id)!.lead;
    let s = rich(createGame(SEED));
    const ruins = leadPlace(s, 'ruins')!;
    const signal = leadPlace(s, 'signal')!;
    for (const id of SYSTEM_IDS) expect(lead(s, id)).toBe(id === ruins.system || id === signal.system ? 'open' : null);
    s = play(fly(s, ruins.system), { type: 'investigate', mode: 'ai', body: ruins.body });
    expect([lead(s, ruins.system), lead(s, 'p12')]).toEqual(['partial', 'open']);
  });
});

describe('遗物', () => {
  it('故乡的遗物开局就知道，双日的储能站在档案里，别处的要到了才知道', () => {
    const s = createGame(SEED);
    expect(publicView(s).relics.map((r) => r.id)).toEqual(['archive', 'depot']);
    expect(publicView(s).systems.filter((v) => v.relic).map((v) => v.id)).toEqual(['home', 'g2']);
    expect(can(s, { type: 'salvage', mode: 'self', relic: 'depot' })).toBe('它不在这个星系。');
    const m7 = play(rich(s), { type: 'depart', to: 'm7' });
    expect(publicView(m7).relics.map((r) => r.id)).toEqual(['archive', 'depot', 'miner', 'relay']);
  });

  it('亲自去取花清醒日，得到全部；交给 AI 花世界年，只得一半；取过就没了', () => {
    const s = play(rich(createGame(SEED)), { type: 'depart', to: 'g2' });
    const g2 = s.pending ? play(s, { type: 'rule', item: s.pending, decision: 'veto' }) : s;
    const self = reduce(g2, { type: 'salvage', mode: 'self', relic: 'depot' });
    expect([self.year - g2.year, g2.wakeDays - self.wakeDays, self.energy - g2.energy]).toEqual([0, RELICS.depot.days, RELICS.depot.reward.energy]);
    expect(self.authority - g2.authority).toBeCloseTo(B.authority.perSelfAction, 6);
    const ai = reduce(g2, { type: 'salvage', mode: 'ai', relic: 'depot' });
    expect([ai.year - g2.year, ai.wakeDays - g2.wakeDays]).toEqual([B.salvage.years, 0]);
    expect(ai.energy - g2.energy).toBeGreaterThanOrEqual(RELICS.depot.reward.energy! * B.salvage.aiShare);
    expect(can(self, { type: 'salvage', mode: 'ai', relic: 'depot' })).toBe('已经取走了。');
    expect(publicView(self).relics.find((r) => r.id === 'depot')!.taken).toBe('self');
  });

  it('研究资料加到对应的科研线上', () => {
    const s = createGame(SEED);
    const a = reduce(s, { type: 'salvage', mode: 'self', relic: 'archive' });
    expect(a.research.points.longevity - s.research.points.longevity).toBe(40);
    const b = reduce(s, { type: 'salvage', mode: 'ai', relic: 'archive' });
    expect(b.research.points.longevity - s.research.points.longevity).toBeGreaterThanOrEqual(20);
  });

  it('遗物在三种真相下一模一样：视图相同', () => {
    const views = ALL_TRUTHS.map((t) => {
      const s = play(rich(createGame(SEED, t)), { type: 'salvage', mode: 'self', relic: 'archive' });
      return publicView(s).relics;
    });
    expect(views[1]).toEqual(views[0]);
    expect(views[2]).toEqual(views[0]);
  });
});

describe('分层', () => {
  const imports = (dir: string): string[] =>
    readdirSync(join('src', dir))
      .filter((f) => f.endsWith('.ts'))
      .flatMap((f) => [...readFileSync(join('src', dir, f), 'utf8').matchAll(/from '([^']+)'/g)].map((m) => m[1]!));

  it('content 不引用别的层', () => {
    for (const path of imports('content')) expect(path.startsWith('./')).toBe(true);
  });

  it('core 只引用 content 和自己，不引用 app 和 ai', () => {
    for (const path of imports('core')) expect(path.startsWith('./') || path.startsWith('../content/')).toBe(true);
  });
});
