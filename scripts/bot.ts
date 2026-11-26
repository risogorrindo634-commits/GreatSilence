/**
 * 模拟玩家：只看视图，照“下一步”走，用排除法推理，到只剩一种解释才下结论。
 * 它不偷看真相，所以它的正确率、明断率和命运都是真实的打法能得到的。
 * 粗的图它一律当作读不出来，所以在推理上它比一个会看图的人保守。
 *
 * scripts/sim.ts 用它打一批对局；tests/balance.test.ts 用它检验验收线。
 */
import { BALANCE as B } from '../src/content/balance';
import { COURT } from '../src/content/court';
import { LEADS } from '../src/content/leads';
import { PROBE_TARGET, SYSTEMS, distance } from '../src/content/systems';
import { TRUTHS, TRUTH_IDS } from '../src/content/truths';
import type { TruthId } from '../src/content/truths';
import { nextTarget } from '../src/app/guide';
import { remaining } from '../src/core/deduce';
import { can, cost, createGame, evidenceTypes, fate, publicView, reduce } from '../src/core/game';
import { makeRandom } from '../src/core/rng';
import type { Action, EndingId, GameState, Mode, PublicView } from '../src/core/types';

export interface Policy {
  name: string;
  /** 调查和调谐。 */
  evidence: Mode;
  /** 遗物：亲自取，交给 AI，或者不取。 */
  relics: Mode | 'skip';
  /** 采集和建阵列。 */
  chores: Mode;
  /** 每个能建阵列的星系，第一次到时建几座。 */
  arrays: number;
  /** 去看每一处奇观。 */
  views: boolean;
  slingshot: boolean;
  /** belief：陷阱可能在还说得通的解释里就否决，否则签；sign、veto：一律。 */
  court: 'belief' | 'sign' | 'veto';
  /** 最多发几艘探测器。 */
  probes: number;
  /** sure：只剩一种解释才下结论；early：剩两种就猜。 */
  conclude: 'sure' | 'early';
  /** 亲手操作的水平，0 到 1。 */
  skill: number;
}

const BASE: Policy = {
  name: '',
  evidence: 'self',
  relics: 'self',
  chores: 'ai',
  arrays: 1,
  views: false,
  slingshot: false,
  court: 'belief',
  probes: 2,
  conclude: 'sure',
  skill: 0.7,
};

export const POLICIES: Policy[] = [
  { ...BASE, name: '跟着下一步' },
  { ...BASE, name: '证据交给AI', evidence: 'ai', relics: 'ai' },
  { ...BASE, name: '亲力亲为', chores: 'self', views: true, slingshot: true },
  { ...BASE, name: '急着下结论', conclude: 'early' },
  { ...BASE, name: '一律否决', court: 'veto' },
  { ...BASE, name: '一律签字', court: 'sign' },
  { ...BASE, name: '不建阵列', arrays: 0, chores: 'self', court: 'veto', probes: 0 },
  { ...BASE, name: '大兴土木', arrays: 2 },
];

/** 正常打法：拿来检验命运和决定性时刻的那一种。 */
export const NORMAL = POLICIES[0]!;
/** 偷懒或者一根筋的打法：它们不该常常拿到明断。 */
export const DEGENERATE = ['一律否决', '一律签字', '不建阵列'];

export interface Outcome {
  policy: string;
  seed: number;
  truth: TruthId;
  ending: EndingId | null;
  correct: boolean;
  year: number;
  fate: number;
  authority: number;
  wakeDays: number;
  /** 推理到只剩一种解释时，走过了几个星系（含故乡）；没走到是 null。 */
  decisiveAt: number | null;
  /** 取得了几类证据。 */
  evidence: number;
  /** 签下的陷阱。 */
  trapsSigned: number;
  /** 各派自行其是了几次。 */
  rogue: number;
  /** 想亲自做、但清醒日不够只好交给 AI 的次数。 */
  forced: number;
  steps: number;
}

/** 视图里去掉某些线索和遗物，让“下一步”跳过玩家不打算做的事。 */
function trimmed(view: PublicView, p: Policy, probesLaunched: number): PublicView {
  return {
    ...view,
    // 灯塔的辐射要扣清醒日；所剩不多时，那条只是周期信号的线索就不去了。
    leads: view.leads.filter((l) => (l.id !== 'probe' || (p.probes > 0 && probesLaunched === 0)) && (l.id !== 'pulsar' || view.wakeDays > 10)),
    relics: p.relics === 'skip' ? view.relics.map((r) => ({ ...r, taken: r.taken ?? 'ai' })) : view.relics,
  };
}

export function play(p: Policy, seed: number, truth: TruthId): Outcome {
  let s: GameState = createGame(seed, truth);
  const random = makeRandom(seed * 7919 + 17);
  const built = new Set<string>();
  let decisiveAt: number | null = null;
  let forced = 0;
  let steps = 0;

  const attempt = (a: Action): boolean => {
    if (s.ending || can(s, a) !== null) return false;
    s = reduce(s, a);
    steps++;
    return true;
  };
  /** 想亲自做；清醒日不够（或者会用掉最后一天）就交给 AI。 */
  const personally = (self: Action, ai: Action): boolean => {
    const c = cost(s, self);
    if (c.days < s.wakeDays && attempt(self)) return true;
    if (c.days >= s.wakeDays) forced++;
    return attempt(ai);
  };
  const conclude = (options: TruthId[]): void => {
    const pool = options.length > 0 ? options : [...TRUTH_IDS];
    const pick = pool[Math.floor(random.uniform() * pool.length)]!;
    attempt({ type: 'conclude', conclusion: pick, response: TRUTHS[pick].response });
  };
  const harvest = (): boolean => {
    const view = publicView(s);
    const best = [...view.bodies].sort((a, b) => b.resource - a.resource)[0]!;
    const ai: Action = { type: 'harvest', mode: 'ai', body: best.id };
    return p.chores === 'self' ? personally({ type: 'harvest', mode: 'self', body: best.id }, ai) : attempt(ai);
  };
  const launch = (): boolean => (s.energy >= B.probe.energy ? attempt({ type: 'probe' }) : harvest());

  for (let guard = 0; guard < 400 && !s.ending; guard++) {
    const view = publicView(s);
    const left = remaining(view);
    if (left.length === 1 && decisiveAt === null) decisiveAt = s.visited.length;

    if (s.pending) {
      const item = COURT[s.pending];
      const decision = p.court === 'belief' ? (left.includes(item.trap.truth) ? 'veto' : 'sign') : p.court;
      if (!attempt({ type: 'rule', item: item.id, decision })) attempt({ type: 'rule', item: item.id, decision: 'veto' });
      continue;
    }
    if (left.length === 1 || (p.conclude === 'early' && left.length === 2 && evidenceTypes(s) > 0)) {
      conclude(left);
      break;
    }

    // 第一次到一个星系：建阵列，看奇观。
    if (!built.has(s.location)) {
      built.add(s.location);
      if (SYSTEMS[s.location].arrayOutput >= 1) {
        for (let i = 0; i < p.arrays; i++) {
          if (s.energy < B.build.energy) harvest();
          if (p.chores === 'self') personally({ type: 'build', mode: 'self', skill: p.skill }, { type: 'build', mode: 'ai' });
          else attempt({ type: 'build', mode: 'ai' });
        }
      }
      if (p.views) for (const b of view.bodies) if (b.wonder && cost(s, { type: 'view', body: b.id }).days < s.wakeDays - 10) attempt({ type: 'view', body: b.id });
      continue;
    }

    const launched = s.probes.length;
    const next = nextTarget(trimmed(view, p, launched));
    let progressed = false;
    switch (next.kind) {
      case 'here': {
        const signal = LEADS[next.lead].evidence === 'signal' || LEADS[next.lead].evidence === 'pulsar';
        const body = next.body;
        const self: Action = signal ? { type: 'tune', mode: 'self', body, skill: p.skill } : { type: 'investigate', mode: 'self', body };
        const ai: Action = signal ? { type: 'tune', mode: 'ai', body } : { type: 'investigate', mode: 'ai', body };
        progressed = p.evidence === 'self' ? personally(self, ai) : attempt(ai);
        break;
      }
      case 'relic':
        progressed =
          p.relics === 'self'
            ? personally({ type: 'salvage', mode: 'self', relic: next.relic }, { type: 'salvage', mode: 'ai', relic: next.relic })
            : attempt({ type: 'salvage', mode: 'ai', relic: next.relic });
        break;
      case 'detour':
        progressed = attempt({ type: 'depart', to: next.to });
        break;
      case 'probe':
        progressed = next.short > 0 ? harvest() : launch();
        break;
      case 'travel':
        if (next.short > 0) progressed = harvest();
        else {
          if (p.slingshot && s.slingshot === null) personally({ type: 'slingshot', skill: p.skill }, { type: 'wait', years: 1 });
          progressed = attempt({ type: 'depart', to: next.to });
        }
        break;
      default: {
        // 线索都去过了。还没把握：探测器不够就再发一艘，在路上就等；都不行就猜。
        const flying = s.probes.filter((x) => !x.reported);
        if (launched < p.probes && flying.length === 0) {
          const near = distance(SYSTEMS[s.location].pos, PROBE_TARGET.pos);
          progressed = near < 60 ? launch() : false;
        }
        if (!progressed && flying.length > 0) progressed = attempt({ type: 'wait', years: Math.min(B.wait.maxYears, Math.max(1, Math.min(...flying.map((x) => x.etaYear)) - s.year)) });
        if (!progressed) {
          conclude(left);
          progressed = true;
        }
      }
    }
    if (!progressed) {
      conclude(left);
      break;
    }
  }
  if (!s.ending) conclude(remaining(publicView(s)));

  const trapsSigned = Object.entries(s.rulings).filter(([id, r]) => r === 'sign' && COURT[id as keyof typeof COURT].trap.truth === s.truth).length;
  return {
    policy: p.name,
    seed,
    truth,
    ending: s.ending?.id ?? null,
    correct: s.conclusion?.truth === s.truth,
    year: s.year,
    fate: fate(s),
    authority: s.authority,
    wakeDays: s.wakeDays,
    decisiveAt,
    evidence: evidenceTypes(s),
    trapsSigned,
    rogue: s.log.filter((e) => e.t === 'rogue').length,
    forced,
    steps,
  };
}

/** 一种打法在三种真相下各打 seeds 局。 */
export function batch(p: Policy, seeds: number, from = 1): Outcome[] {
  const out: Outcome[] = [];
  for (let seed = from; seed < from + seeds; seed++) for (const truth of TRUTH_IDS) out.push(play(p, seed, truth));
  return out;
}

export function median(xs: readonly number[]): number {
  if (xs.length === 0) return NaN;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
}

export function share(outcomes: readonly Outcome[], test: (o: Outcome) => boolean): number {
  return outcomes.length === 0 ? 0 : outcomes.filter(test).length / outcomes.length;
}

const pct = (x: number): string => `${Math.round(x * 100)}%`;

/**
 * 验收线（SLICE 第 9 节）。results 是每种打法的对局结果，键是打法的名字。
 * 返回每一条：说的是什么、达到没有、实际的数。npm run sim 打印它，tests/balance.test.ts 检查它。
 */
export function acceptance(results: ReadonlyMap<string, Outcome[]>): [string, boolean, string][] {
  const checks: [string, boolean, string][] = [];
  const normal = results.get(NORMAL.name)!;
  const fateMedian = median(normal.map((o) => o.fate));
  checks.push(['正常打法结局时命运的中位数在 70 到 90 之间', fateMedian >= 70 && fateMedian <= 90, fateMedian.toFixed(0)]);
  const at = median(normal.filter((o) => o.decisiveAt !== null).map((o) => o.decisiveAt!));
  checks.push(['只剩一种解释的时刻，中位数在第 4 个星系或更晚', at >= 4, `第 ${at.toFixed(1)} 站`]);
  const early = share(normal, (o) => o.decisiveAt !== null && o.decisiveAt <= 2);
  checks.push(['不会在第 2 个星系之前就定案（低于一成）', early < 0.1, pct(early)]);
  const normalClear = share(normal, (o) => o.ending === 'clear');
  checks.push(['正常打法多数能走到明断（至少七成）', normalClear >= 0.7, pct(normalClear)]);
  for (const name of DEGENERATE) {
    const rate = share(results.get(name)!, (o) => o.ending === 'clear');
    checks.push([`“${name}”拿到明断的比例不到正常打法的一半`, rate < normalClear / 2, `${pct(rate)}，正常打法 ${pct(normalClear)}`]);
  }
  const signer = results.get('一律签字')!;
  for (const t of TRUTH_IDS) {
    const games = signer.filter((o) => o.truth === t && o.trapsSigned > 0);
    const rate = share(games, (o) => o.ending === 'clear');
    checks.push([`签了陷阱的“${TRUTHS[t].name}”局拿不到明断（不超过一成）`, games.length === 0 || rate <= 0.1, `${pct(rate)}，${games.length} 局`]);
  }
  const forced = share(results.get('亲力亲为')!, (o) => o.forced > 0);
  checks.push(['事事亲为走不完：多数局里清醒日不够，有事只好交给 AI', forced >= 0.6, pct(forced)]);
  return checks;
}
