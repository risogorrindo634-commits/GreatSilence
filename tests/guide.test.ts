import { describe, expect, it } from 'vitest';
import { nextStep, nextTarget } from '../src/app/guide';
import { LEADS } from '../src/content/leads';
import { TRUTHS } from '../src/content/truths';
import { can, createGame, leadPlace, publicView, reduce } from '../src/core/game';
import type { Action, GameState } from '../src/core/types';
import { ALL_TRUTHS, rich, ruleWisely } from './helpers';

/** 一个只照“下一步”做事的玩家：该补给就补给，该启航就启航；线索亲自去查，别的交给 AI。 */
function follow(state: GameState, steps = 200, court: 'wise' | 'veto' = 'wise'): { state: GameState; said: string[] } {
  let s = state;
  const said: string[] = [];
  for (let i = 0; i < steps && !s.ending; i++) {
    const view = publicView(s);
    said.push(nextStep(view));
    const next = nextTarget(view);
    let action: Action | null = null;
    const richest = [...view.bodies].sort((a, b) => b.resource - a.resource)[0]!;
    const harvest: Action = { type: 'harvest', mode: 'ai', body: richest.id };
    switch (next.kind) {
      case 'court':
        if (court === 'wise') {
          s = ruleWisely(s);
          continue;
        }
        action = { type: 'rule', item: view.pending!, decision: 'veto' };
        break;
      case 'here': {
        const def = LEADS[next.lead];
        action = def.evidence === 'signal' || def.evidence === 'pulsar' ? { type: 'tune', mode: 'self', body: next.body, skill: 1 } : { type: 'investigate', mode: 'self', body: next.body };
        break;
      }
      case 'relic':
        action = { type: 'salvage', mode: 'ai', relic: next.relic };
        break;
      case 'detour':
        action = { type: 'depart', to: next.to };
        break;
      case 'probe':
        action = next.short > 0 ? harvest : { type: 'probe' };
        break;
      case 'travel':
        action = next.short > 0 ? harvest : { type: 'depart', to: next.to };
        break;
      case 'wait':
        action = { type: 'wait', years: 50 };
        break;
      case 'refine':
      case 'conclude':
        action = { type: 'conclude', conclusion: s.truth, response: TRUTHS[s.truth].response };
        break;
      case 'none':
        break;
    }
    if (!action || can(s, action) !== null) break;
    s = reduce(s, action);
  }
  return { state: s, said };
}

/** 找一个线索落在晨昏、无光、巨环的种子：最初那一版的布局。 */
function classic(): GameState {
  for (let seed = 1; ; seed++) {
    const s = createGame(seed);
    if (s.world.leads.ruins === 'm7-1' && s.world.leads.signal === 'r3-1' && s.world.leads.infrared === 'j14-2') return s;
  }
}

describe('下一步', () => {
  it('开局先看故乡的遗物，再指向最近的线索；能源不够时建议绕去储能站，或者先补给', () => {
    const start = classic();
    expect(nextTarget(publicView(start))).toEqual({ kind: 'relic', relic: 'archive' });
    const s = reduce(start, { type: 'salvage', mode: 'ai', relic: 'archive' });
    expect(nextTarget(publicView(s))).toMatchObject({ kind: 'detour', to: 'g2', relic: 'depot', target: 'm7' });
    expect(nextStep(publicView(s))).toMatch(/能源不够直接去 M-7 晨昏.*G-2 双日有“别人的储能站”/);
    expect(nextTarget(publicView(rich(s)))).toMatchObject({ kind: 'travel', to: 'm7', lead: 'ruins', short: 0 });

    const taken = { ...s, relics: { ...s.relics, depot: 'ai' as const } };
    expect(nextStep(publicView(taken))).toMatch(/去 M-7 晨昏.*还差 \d+：先补给/);
  });

  it('到了有线索的地方，就说这里有线索', () => {
    for (let seed = 1; seed <= 10; seed++) {
      const start = rich(createGame(seed));
      const ruins = leadPlace(start, 'ruins')!;
      const s = reduce(start, { type: 'depart', to: ruins.system });
      expect(nextTarget(publicView(s))).toEqual({ kind: 'here', lead: 'ruins', body: ruins.body });
      expect(nextStep(publicView(s))).toContain('人造结构');
    }
  });

  it('线索的位置每局不同，“下一步”跟着这一局的布局走', () => {
    const targets = new Set<string>();
    for (let seed = 1; seed <= 40; seed++) {
      const s = reduce(createGame(seed), { type: 'salvage', mode: 'ai', relic: 'archive' });
      const next = nextTarget(publicView(rich(s)));
      if (next.kind === 'travel') {
        expect(publicView(s).leads.find((l) => l.id === next.lead)!.system).toBe(next.to);
        targets.add(next.to);
      }
    }
    expect(targets.size).toBeGreaterThan(1);
  });

  it('只照着下一步做，不会卡住：每一局都走到结局；线索全都要也做得到，但常常被命运赶上', () => {
    let completed = 0;
    for (let seed = 1; seed <= 6; seed++) {
      for (const truth of ALL_TRUTHS) {
        const { state, said } = follow(createGame(seed, truth));
        expect(state.ending, truth).not.toBeNull();
        // 没下结论，只能是命运先到了：线索全都要，就会慢。
        if (!state.conclusion) expect(state.ending!.id).toBe('undecided');
        else if (publicView(state).leads.every((l) => l.status !== 'open')) completed++;
        for (const line of said) expect(line).not.toMatch(/undefined|NaN/);
      }
    }
    expect(completed).toBeGreaterThanOrEqual(4);
    expect(completed).toBeLessThan(18);
  });

  it('有了两类证据之后，往前走的提示会说可以停下来下结论', () => {
    const s = createGame(1);
    const view = publicView(s);
    const two = { ...view, evidence: [{ id: 'ruins' }, { id: 'signal' }] as unknown as typeof view.evidence };
    expect(nextStep(view)).not.toContain('两类证据');
    const moving = { ...two, relics: two.relics.map((r) => ({ ...r, taken: 'ai' as const })) };
    expect(nextStep(moving)).toContain('两类证据');
  });

  it('三种真相下，同样的操作得到同样的下一步', () => {
    const runs = ALL_TRUTHS.map((t) => follow(createGame(3, t), 25, 'veto').said);
    expect(runs[1]).toEqual(runs[0]);
    expect(runs[2]).toEqual(runs[0]);
  });
});
