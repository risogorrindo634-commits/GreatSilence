import { BALANCE as B } from '../src/content/balance';
import { COURT, COURT_IDS } from '../src/content/court';
import type { CourtId } from '../src/content/court';
import { RELIC_IDS } from '../src/content/relics';
import { SYSTEMS, SYSTEM_IDS } from '../src/content/systems';
import type { SystemId } from '../src/content/systems';
import { RESPONSE_IDS, TRUTHS, TRUTH_IDS } from '../src/content/truths';
import type { TruthId } from '../src/content/truths';
import { nextTarget } from '../src/app/guide';
import { remaining } from '../src/core/deduce';
import { can, createGame, leadPlace, publicView, reduce } from '../src/core/game';
import { nextRandom, seedState } from '../src/core/rng';
import type { Action, GameState } from '../src/core/types';

/** 给足能源，用在与能源无关的测试里，免得被跃迁的花费挡住。 */
export function rich(state: GameState): GameState {
  return { ...state, energy: 1000 };
}

/**
 * 让这一局的第一件事是 item，然后到第一处线索取得一类证据，停在这件事的裁决之前。
 * 给足能源，免得被跃迁的花费挡住。
 */
export function pendingWith(truth: TruthId, item: CourtId, seed = 20261111): GameState {
  const base = rich(createGame(seed, truth));
  const court = [item, ...COURT_IDS.filter((c) => c !== item)];
  let s: GameState = { ...base, world: { ...base.world, court } };
  const ruins = leadPlace(s, 'ruins')!;
  s = reduce(s, { type: 'depart', to: ruins.system });
  s = reduce(s, { type: 'investigate', mode: 'ai', body: ruins.body });
  if (s.pending !== item) throw new Error(`没有提出 ${item}`);
  return s;
}

/** 七个结局各造一个出来。 */
export function everyEnding(seed: number): GameState[] {
  const conclude = (s: GameState, conclusion: TruthId, response: (typeof RESPONSE_IDS)[number]): GameState =>
    reduce(s, { type: 'conclude', conclusion, response });
  const delegate: Action = { type: 'harvest', mode: 'ai', body: 'home-3' };

  let powerless = createGame(seed, 'hunter');
  while (powerless.authority >= B.authority.threshold) powerless = reduce(powerless, delegate);

  let undecided = createGame(seed, 'dream');
  while (!undecided.ending) undecided = reduce(undecided, delegate);

  let sleep = createGame(seed, 'dream');
  while (!sleep.ending) {
    const body = SYSTEMS.home.bodies.find((b) => can(sleep, { type: 'harvest', mode: 'self', body: b.id }) === null);
    sleep = body ? reduce(sleep, { type: 'harvest', mode: 'self', body: body.id }) : reduce({ ...sleep, wakeDays: 2 }, { type: 'view', body: 'home-1' });
  }

  // 签下猎手局里的陷阱（信标），再下对的结论：看懂了，只是晚了。
  const late = reduce(pendingWith('hunter', 'beacon', seed), { type: 'rule', item: 'beacon', decision: 'sign' });

  return [
    conclude(createGame(seed, 'hunter'), 'hunter', 'silence'),
    conclude(powerless, 'hunter', 'silence'),
    conclude(late, 'hunter', 'silence'),
    conclude(createGame(seed, 'hunter'), 'blackball', 'ban'),
    conclude(createGame(seed, 'hunter'), 'dream', 'covenant'),
    undecided,
    sleep,
  ];
}

/** 依次执行一串操作。 */
export function play(state: GameState, ...actions: Action[]): GameState {
  return actions.reduce((s, a) => reduce(s, a), state);
}

/** 递归冻结，用来确认 reduce 不修改传入的状态。 */
export function deepFreeze<T>(value: T): T {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const v of Object.values(value)) deepFreeze(v);
  }
  return value;
}

/** 对象里出现过的所有键名。 */
export function allKeys(value: unknown, out = new Set<string>()): Set<string> {
  if (Array.isArray(value)) for (const v of value) allKeys(v, out);
  else if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) {
      out.add(k);
      allKeys(v, out);
    }
  }
  return out;
}

/** 处理掉待决事项：是陷阱就否决，不是就签。一件裁决之后可能紧接着提出下一件。 */
export function ruleWisely(state: GameState): GameState {
  let s = state;
  while (s.pending && !s.ending) {
    const item = COURT[s.pending];
    s = reduce(s, { type: 'rule', item: item.id, decision: item.trap.truth === s.truth ? 'veto' : 'sign' });
  }
  return s;
}

/** 启航去下一站，并处理待决事项。能源不够就先让 AI 去采集：清醒日要留给证据。 */
export function goTo(state: GameState, to: SystemId): GameState {
  let s = ruleWisely(state);
  for (let i = 0; i < 20 && can(s, { type: 'depart', to }) === '能源不够。'; i++) {
    const richest = [...SYSTEMS[s.location].bodies].sort((a, b) => s.bodies[a.id]!.harvested - s.bodies[b.id]!.harvested || b.resource - a.resource)[0]!;
    s = reduce(s, { type: 'harvest', mode: 'ai', body: richest.id });
  }
  return ruleWisely(reduce(s, { type: 'depart', to }));
}

/**
 * 一条稳妥的路线：在故乡亲手建一座阵列，照“下一步”走，亲自去取遗迹、旧信号和红外，
 * 推到只剩一种解释就停；遗物和补给交给 AI，朝堂上的事看准了再签，然后下对的结论。
 * 用来证明每种真相都走得到“明断”。
 */
export function carefulRoute(state: GameState): GameState {
  let s = play(state, { type: 'build', mode: 'self', skill: 0.8 });
  const wanted = ['ruins', 'signal', 'infrared'];
  for (let i = 0; i < 300 && !s.ending; i++) {
    s = ruleWisely(s);
    const view = publicView(s);
    // 只剩一种解释就不再往下查：多查一站，命运就近一步。
    if (remaining(view).length === 1 || wanted.every((id) => view.leads.find((l) => l.id === id)?.status === 'done')) break;
    const next = nextTarget({ ...view, leads: view.leads.filter((l) => wanted.includes(l.id)) });
    const richest = [...view.bodies].sort((a, b) => b.resource - a.resource)[0]!;
    const harvest: Action = { type: 'harvest', mode: 'ai', body: richest.id };
    let action: Action | null = null;
    if (next.kind === 'here') {
      action = next.lead === 'signal' ? { type: 'tune', mode: 'self', body: next.body, skill: 0.9 } : { type: 'investigate', mode: 'self', body: next.body };
    } else if (next.kind === 'relic') action = { type: 'salvage', mode: 'ai', relic: next.relic };
    else if (next.kind === 'detour') action = { type: 'depart', to: next.to };
    else if (next.kind === 'travel') action = next.short > 0 ? harvest : { type: 'depart', to: next.to };
    if (!action) break;
    s = reduce(s, action);
  }
  s = ruleWisely(s);
  return s.ending ? s : play(s, { type: 'conclude', conclusion: s.truth, response: TRUTHS[s.truth].response });
}

/** 当前状态下值得一试的全部操作，供随机游走用。 */
export function candidates(state: GameState): Action[] {
  const out: Action[] = [];
  for (const body of SYSTEMS[state.location].bodies) {
    out.push({ type: 'view', body: body.id });
    out.push({ type: 'name', body: body.id, name: '某处' });
    out.push({ type: 'investigate', mode: 'self', body: body.id });
    out.push({ type: 'investigate', mode: 'ai', body: body.id });
    out.push({ type: 'tune', mode: 'self', body: body.id, skill: 0.6 });
    out.push({ type: 'tune', mode: 'ai', body: body.id });
    out.push({ type: 'harvest', mode: 'self', body: body.id });
    out.push({ type: 'harvest', mode: 'ai', body: body.id });
  }
  for (const relic of RELIC_IDS) {
    out.push({ type: 'salvage', mode: 'self', relic });
    out.push({ type: 'salvage', mode: 'ai', relic });
  }
  out.push({ type: 'build', mode: 'self', skill: 0.5 });
  out.push({ type: 'build', mode: 'ai' });
  out.push({ type: 'slingshot', skill: 0.5 });
  out.push({ type: 'probe' });
  out.push({ type: 'augment' });
  out.push({ type: 'wait', years: 25 });
  out.push({ type: 'research', allocation: { propulsion: 2, longevity: 1, harvest: 1, cosmology: 3 } });
  for (const to of SYSTEM_IDS) out.push({ type: 'depart', to });
  if (state.pending) {
    out.push({ type: 'rule', item: state.pending, decision: 'sign' });
    out.push({ type: 'rule', item: state.pending, decision: 'veto' });
  }
  for (const truth of TRUTH_IDS) out.push({ type: 'mark', evidence: 'signal', truth, mark: 'support' });
  return out;
}

/** 自带状态的随机源，供测试和模拟对局用。 */
export function randomSource(seed: number): () => number {
  let state = seedState(seed);
  return () => {
    const r = nextRandom(state);
    state = r.state;
    return r.value;
  };
}

/** 随机走到结局或走满步数。每一步都从合法的操作里随机选一个。 */
export function randomWalk(
  state: GameState,
  seed: number,
  steps: number,
  onStep?: (before: GameState, action: Action, after: GameState) => void,
): GameState {
  const random = randomSource(seed);
  let s = state;
  for (let i = 0; i < steps && !s.ending; i++) {
    const legal = candidates(s).filter((a) => can(s, a) === null);
    // 偶尔直接下结论，让各种结局都出现。
    if (random() < 0.01) {
      const conclusion = TRUTH_IDS[Math.floor(random() * TRUTH_IDS.length)]!;
      const response = RESPONSE_IDS[Math.floor(random() * RESPONSE_IDS.length)]!;
      legal.push({ type: 'conclude', conclusion, response });
    }
    const action = legal[Math.floor(random() * legal.length)];
    if (!action) break;
    const next = reduce(s, action);
    onStep?.(s, action, next);
    s = next;
  }
  return s;
}

export const ALL_TRUTHS: readonly TruthId[] = TRUTH_IDS;
export { B };
