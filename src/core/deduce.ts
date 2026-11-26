/**
 * 排除法：从玩家看得到的观测里读出每个特征，算出还有哪几种解释说得通。
 *
 * 只给模拟对局里的推理机器人和测试用，用来检验推理的结构：单类证据下不了结论，
 * 取得的证据够了一定能下，决定性的时刻落在远征的后半段。
 * 界面不用它：推理板由玩家自己标，系统不代填。
 *
 * 这里读的是细的结果；粗的图要靠人去看，机器人一律当作读不出来，所以它是保守的。
 */
import { FEATURE_IDS, TRUTH_IDS, possible } from '../content/truths';
import type { Feature, TruthId } from '../content/truths';
import type { Observation, ProbeReport, PublicView } from './types';

/** 两艘探测器在离 K-41 这么近的距离差之内失联，算作同一个地方。 */
const SAME_PLACE = 0.15;

/** 探测器的读数：有一艘掠过，就是“能够掠过”；两艘在同一处没了声音，就是“总在同一距离失联”；否则读不出。 */
export function readProbes(reports: readonly ProbeReport[]): boolean | null {
  if (reports.some((r) => r.lostAt === null)) return false;
  const lost = reports.map((r) => r.lostAt!).sort((a, b) => a - b);
  for (let i = 1; i < lost.length; i++) if (lost[i]! - lost[i - 1]! <= SAME_PLACE) return true;
  return null;
}

/** 从观测里读出的特征。读不出的不在其中。 */
export function readings(evidence: readonly Observation[]): Partial<Record<Feature, boolean>> {
  const out: Partial<Record<Feature, boolean>> = {};
  for (const o of evidence) {
    if (o.id === 'pulsar') continue;
    const value = o.kind === 'probe' ? readProbes(o.reports) : o.reading;
    if (value !== null) out[o.id] = value;
  }
  return out;
}

/** 和这些读数都相容的解释。 */
export function compatible(read: Partial<Record<Feature, boolean>>, ruledOut: TruthId | null = null): TruthId[] {
  return TRUTH_IDS.filter((t) => t !== ruledOut && FEATURE_IDS.every((f) => read[f] === undefined || possible(t, f).includes(read[f]!)));
}

/** 玩家此刻还剩哪几种解释。 */
export function remaining(view: PublicView): TruthId[] {
  return compatible(readings(view.evidence), view.eliminated);
}
