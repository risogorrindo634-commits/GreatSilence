/**
 * 三派，三件需要签字的事，以及一派不满时的“自行其是”。规格：SLICE 第 5 节。
 * 每一件事在恰好一种真相下是陷阱。
 *
 * 事情不再绑在某个星系上：取得第一、二、三类证据之后，各派各自读了新的数据，提出下一件事。
 * 先后每局由种子定。这样每一件事提出来的时候，玩家多半已经排除了一种解释，还剩两种：
 * 签不签，取决于你更相信哪一种。
 */
import type { TruthId } from './truths';

export type FactionId = 'outward' | 'guard' | 'inward';
export const FACTION_IDS: readonly FactionId[] = ['outward', 'guard', 'inward'];

export const FACTIONS: Record<FactionId, { name: string; chief: string; stance: string }> = {
  outward: { name: '远望派', chief: '启明', stance: '向外：发信标，派探测器，造更大的仪器。' },
  guard: { name: '守成派', chief: '巡夜', stance: '藏起来：拆掉发射器，抹去一切可见的痕迹。' },
  inward: { name: '内省派', chief: '归藏', stance: '向内：把资源投入“万象”。' },
};

/**
 * 一派的支持太低时，下一程它在“可逆”的范围内自己动手。这是被架空的具体形式。
 * 每一派每一程也算作放权若干年（balance.ts 的 factions.rogueDelegatedYears）：文明在没有你的情况下自己做了主。
 */
export const ROGUE: Record<FactionId, { text: string; act: string }> = {
  outward: { text: '远望派没有等你点头，这一程开着副机向外广播。', act: '开着副机向外广播' },
  guard: { text: '守成派没有等你点头，关掉了最新的一座采能阵列。', act: '关掉最新的一座采能阵列' },
  inward: { text: '内省派没有等你点头，这一程把一半算力挪进了万象。', act: '把一半算力挪进万象' },
};

export type CourtId = 'beacon' | 'wanxiang' | 'corona';
export const COURT_IDS: readonly CourtId[] = ['beacon', 'wanxiang', 'corona'];

export interface CourtDef {
  id: CourtId;
  proposer: FactionId | 'scientists';
  proposerName: string;
  title: string;
  /** 简短的叫法，用在试玩汇总里。 */
  short: string;
  ask: string;
  sign: {
    /** 签字当场的权威变化：你担起了一件收不回的事。 */
    authority: number;
    /** 建成的信标数。 */
    beacons?: number;
    /** 科研速度永久乘以这个数。 */
    researchRate?: number;
    /** 四条科研线各加这么多点。 */
    researchPoints?: number;
    /** 某一条科研线加点。 */
    line?: { line: 'propulsion' | 'longevity' | 'harvest' | 'cosmology'; points: number };
    /** 清醒日的变化。 */
    wakeDays?: number;
    support?: Partial<Record<FactionId, number>>;
  };
  veto: {
    support?: Partial<Record<FactionId, number>>;
    /** 否决当场的权威变化：提出它的一派不满，你的话分量轻了。 */
    authority: number;
  };
  /** 在这种真相下签字是陷阱。fate 是直接加到命运上的量；信标的害处另外还走显眼度。 */
  trap: { truth: TruthId; fate: number };
}

export const COURT: Record<CourtId, CourtDef> = {
  beacon: {
    id: 'beacon',
    proposer: 'outward',
    proposerName: '远望派',
    title: '建一座信标',
    short: '信标',
    ask: '在这里建一座信标，向全天发出一声招呼。远望派用自己的能源，回波还能用来校准航道。',
    sign: { authority: 3, beacons: 1, line: { line: 'propulsion', points: 60 }, support: { outward: 15, guard: -15 } },
    veto: { support: { outward: -20 }, authority: -6 },
    trap: { truth: 'hunter', fate: 20 },
  },
  wanxiang: {
    id: 'wanxiang',
    proposer: 'inward',
    proposerName: '内省派',
    title: '把三成算力永久划给“万象”',
    short: '万象',
    ask: '把三成算力永久划给“万象”。科研速度降为七成。作为交换，万象替执政官保管一部分记忆，你能多醒几天。',
    sign: { authority: 3, researchRate: 0.7, wakeDays: 6, support: { inward: 15, outward: -15 } },
    veto: { support: { inward: -20 }, authority: -6 },
    trap: { truth: 'dream', fate: 30 },
  },
  corona: {
    id: 'corona',
    proposer: 'scientists',
    proposerName: 'AI 科学家',
    title: '批准“日冕”升级实验',
    short: '日冕',
    ask: '把实验装置的能量提高一档。预计四条科研线都会有一次跃升。',
    sign: { authority: 3, researchPoints: 80, support: { outward: 10, guard: -15 } },
    veto: { support: { outward: -20 }, authority: -6 },
    trap: { truth: 'blackball', fate: 60 },
  },
};
