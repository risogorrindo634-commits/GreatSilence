/**
 * 把这一局的读数变成玩家看到的数据：波形、热图、损毁分布。
 * 只产出数据和可核查的事实，不产出解释。同样的读数和种子永远得到同样的输出，与真相无关：
 * 真相只通过读数影响证据（见 content/truths.ts），所以证据本身不会泄露它。
 */
import { BALANCE } from '../content/balance';
import {
  INFRARED_SOURCE,
  INFRARED_TEXT,
  PROBE_FACTS,
  PULSAR_FACTS,
  RUINS_TEXT,
  SIGNAL_COMMON,
  SIGNAL_FACTS,
  SIGNAL_RATIO,
  SIGNAL_SHAPES,
  SIGNAL_TEXT,
} from '../content/evidence';
import type { Feature } from '../content/truths';
import { makeRandom } from './rng';
import type { EvidenceState, Observation, ProbeReport, ProbeState, RuinsCell } from './types';

const E = BALANCE.evidence;

function round(x: number, digits = 3): number {
  const k = 10 ** digits;
  return Math.round(x * k) / k;
}

function noiseLevel(clarity: number): number {
  return E.signalNoise * (1 - clarity) + E.signalNoiseFloor;
}

function key(reading: boolean): 'yes' | 'no' {
  return reading ? 'yes' : 'no';
}

/** 旧信号：reading 为 true 时末段功率攀升。 */
export function signalSeries(reading: boolean, clarity: number, seed: number): number[] {
  const shape = SIGNAL_SHAPES[key(reading)];
  const { pulse, cycles, cutAt } = SIGNAL_COMMON;
  const random = makeRandom(seed);
  const sd = noiseLevel(clarity);
  const out: number[] = [];
  for (let i = 0; i < E.signalSamples; i++) {
    const t = i / E.signalSamples;
    let level = 0;
    if (t < cutAt) {
      const carrier = shape.from + (shape.to - shape.from) * (t / cutAt) ** shape.curve;
      level = carrier * (1 + pulse * Math.sin(2 * Math.PI * cycles * t));
    }
    out.push(round(Math.max(0, level + sd * random.gauss())));
  }
  return out;
}

/** 末段平均功率是首段的几倍：读数定区间，种子定落在哪里。 */
export function signalRatio(reading: boolean, seed: number): number {
  const [lo, hi] = SIGNAL_RATIO[key(reading)];
  return Math.round((lo + (hi - lo) * makeRandom(seed ^ 0x5bd1e995).uniform()) * 100) / 100;
}

/** 干扰项：规律的窄脉冲，一直持续到记录结束。 */
export function pulsarSeries(clarity: number, seed: number): number[] {
  const random = makeRandom(seed);
  const sd = noiseLevel(clarity);
  const out: number[] = [];
  for (let i = 0; i < E.signalSamples; i++) {
    const phase = (i % 8) / 8;
    const level = phase < 0.25 ? 0.85 : 0.12;
    out.push(round(Math.max(0, level + sd * random.gauss())));
  }
  return out;
}

/** 把一张图每 block×block 格并成一格，再加噪声：AI 带回的那种低分辨率的图。 */
function coarsen(grid: number[][], block: number, noise: number, seed: number): number[][] {
  const random = makeRandom(seed ^ 0x27d4eb2f);
  const n = Math.floor(grid.length / block);
  const out: number[][] = [];
  for (let y = 0; y < n; y++) {
    const row: number[] = [];
    for (let x = 0; x < n; x++) {
      let sum = 0;
      for (let dy = 0; dy < block; dy++) for (let dx = 0; dx < block; dx++) sum += grid[y * block + dy]![x * block + dx]!;
      row.push(round(Math.min(1, Math.max(0, sum / (block * block) + noise * random.gauss()))));
    }
    out.push(row);
  }
  return out;
}

/** 红外图：一圈尘埃盘；reading 为 true 时，盘外的暗角里有一个又暗又冷的致密点源。 */
export function infraredGrid(reading: boolean, seed: number): number[][] {
  const random = makeRandom(seed);
  const n = E.infraredSize;
  const inner = 0.2;
  const outer = 0.88;
  // 点源落在四个暗角之一，每局不同。无论有没有点源都抽，免得别的随机数跟着变。
  const corner = Math.floor(random.uniform() * 4);
  const angle = Math.PI / 4 + (corner * Math.PI) / 2 + (random.uniform() - 0.5) * 0.3;
  const sx = INFRARED_SOURCE.radius * Math.cos(angle);
  const sy = INFRARED_SOURCE.radius * Math.sin(angle);
  const w = INFRARED_SOURCE.width;
  const grid: number[][] = [];
  for (let y = 0; y < n; y++) {
    const row: number[] = [];
    for (let x = 0; x < n; x++) {
      const px = ((x + 0.5) / n - 0.5) * 2;
      const py = ((y + 0.5) / n - 0.5) * 2;
      const r = Math.hypot(px, py);
      let v = 0.06;
      if (r >= inner && r <= outer) v += 0.5 - 0.2 * ((r - inner) / (outer - inner));
      if (reading) {
        const d = Math.hypot(px - sx, py - sy);
        v += INFRARED_SOURCE.brightness * Math.exp(-(d * d) / (2 * w * w));
      }
      row.push(round(Math.max(0, v + E.infraredNoise * random.gauss())));
    }
    grid.push(row);
  }
  return grid;
}

export function infraredCoarse(reading: boolean, seed: number): number[][] {
  return coarsen(infraredGrid(reading, seed), E.infraredCoarseBlock, E.infraredCoarseNoise, seed);
}

/**
 * 损毁分布。reading 为 true 时被毁：几处重创连成一片，没有方向可言，看不出是从里面还是外面来的。
 * 否则只有风化和几处微陨石的凹坑。
 */
export function ruinsCells(reading: boolean, seed: number): RuinsCell[][] {
  const random = makeRandom(seed);
  const n = E.ruinsSize;
  const centers = Array.from({ length: 3 }, () => [random.uniform() * n, random.uniform() * n] as const);
  const dents = Array.from({ length: 2 }, () => Math.floor(random.uniform() * n * n));
  const cells: RuinsCell[][] = [];
  for (let y = 0; y < n; y++) {
    const row: RuinsCell[] = [];
    for (let x = 0; x < n; x++) {
      const jitter = random.gauss();
      let damage: number;
      if (reading) {
        const near = Math.min(...centers.map(([cx, cy]) => Math.hypot(x + 0.5 - cx, y + 0.5 - cy)));
        damage = Math.max(0.38, 1.02 - near * 0.17) + jitter * 0.05;
      } else {
        damage = 0.05 + Math.abs(jitter) * 0.04 + (dents.includes(y * n + x) ? 0.38 : 0);
      }
      row.push({ damage: round(Math.min(1, Math.max(0, damage))) });
    }
    cells.push(row);
  }
  return cells;
}

export function ruinsCoarse(reading: boolean, seed: number): RuinsCell[][] {
  const grid = ruinsCells(reading, seed).map((row) => row.map((c) => c.damage));
  return coarsen(grid, E.ruinsCoarseBlock, E.ruinsCoarseNoise, seed).map((row) => row.map((damage) => ({ damage })));
}

/** 破裂的舱段占多少。 */
export function brokenShare(cells: readonly (readonly RuinsCell[])[]): number {
  const all = cells.flat();
  return all.filter((c) => c.damage > 0.3).length / all.length;
}

/** 已经有了消息的探测器。没有消息的不在其中，它们的结局还不能让玩家知道。 */
export function probeReports(probes: readonly ProbeState[]): ProbeReport[] {
  return probes
    .filter((p) => p.reported)
    .map((p) => ({ from: p.from, launchedYear: p.launchedYear, reportYear: p.reportYear, distance: p.distance, lostAt: p.lostAt }))
    .sort((a, b) => a.reportYear - b.reportYear);
}

/** 把已经取得的证据变成给玩家看的观测。只看读数，不看真相。 */
export function observe(readings: Record<Feature, boolean>, evidence: EvidenceState, probes: readonly ProbeState[] = []): Observation[] {
  const out: Observation[] = [];

  if (evidence.signal) {
    const { clarity, seed, year } = evidence.signal;
    const reading = readings.signal;
    const clear = clarity >= BALANCE.tune.detailAt;
    const facts = [...SIGNAL_FACTS, clear ? SIGNAL_TEXT.ratio.replace('{x}', signalRatio(reading, seed).toFixed(1)) : SIGNAL_TEXT.noisy];
    out.push({
      id: 'signal',
      kind: 'signal',
      year,
      clarity,
      series: signalSeries(reading, clarity, seed),
      facts,
      reading: clear ? reading : null,
      natural: null,
    });
  }

  if (evidence.pulsar) {
    const { clarity, seed, year } = evidence.pulsar;
    const natural = clarity >= BALANCE.tune.naturalAt;
    out.push({
      id: 'pulsar',
      kind: 'signal',
      year,
      clarity,
      series: pulsarSeries(clarity, seed),
      facts: natural ? [...PULSAR_FACTS.base, ...PULSAR_FACTS.natural] : [...PULSAR_FACTS.base],
      reading: null,
      natural: natural ? true : null,
    });
  }

  if (evidence.infrared) {
    const { fine, seed, year } = evidence.infrared;
    const reading = readings.infrared;
    out.push({
      id: 'infrared',
      kind: 'infrared',
      year,
      fine,
      grid: fine ? infraredGrid(reading, seed) : infraredCoarse(reading, seed),
      facts: fine ? [...INFRARED_TEXT[key(reading)], ...INFRARED_TEXT.common] : [...INFRARED_TEXT.coarse],
      reading: fine ? reading : null,
    });
  }

  if (evidence.ruins) {
    const { fine, seed, year } = evidence.ruins;
    const reading = readings.ruins;
    const cells = fine ? ruinsCells(reading, seed) : ruinsCoarse(reading, seed);
    const share = `${Math.round(brokenShare(cells) * 100)}%`;
    out.push({
      id: 'ruins',
      kind: 'ruins',
      year,
      fine,
      cells,
      facts: fine ? RUINS_TEXT[key(reading)].map((f) => f.replace('{x}', share)) : [...RUINS_TEXT.coarse],
      reading: fine ? reading : null,
    });
  }

  const reports = probeReports(probes);
  if (evidence.probe && reports.length > 0) {
    // 探测器只回答“到了没有，在哪里没了声音”。同样的结果在各种局里写法完全一样。
    const facts = reports.map((r, i) => {
      const what = r.lostAt === null ? PROBE_FACTS.arrived : PROBE_FACTS.lost.replace('{x}', r.lostAt.toFixed(1));
      return `第 ${i + 1} 艘（第 ${r.launchedYear} 年发射）：${what}`;
    });
    out.push({ id: 'probe', kind: 'probe', year: evidence.probe.year, reports, facts: [...facts, PROBE_FACTS.rate] });
  }

  return out;
}
