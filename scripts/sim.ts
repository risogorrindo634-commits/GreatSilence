/**
 * 模拟对局：几种打法在三种真相下各打一批，看结局、命运、清醒日和推理落在哪里。
 * 打法见 scripts/bot.ts：只看视图，用排除法推理，不偷看真相。
 * 用来在真人试玩之前调 src/content/balance.ts 里的数值。最后对照验收线（SLICE 第 9 节）。
 *
 *   npm run sim            每种打法每种真相 40 局
 *   npm run sim -- 200     局数多一些，数字更稳
 */
import { TRUTHS, TRUTH_IDS } from '../src/content/truths';
import { NORMAL, POLICIES, acceptance, batch, median, share } from './bot';
import type { Outcome } from './bot';
import { table } from './text';

const SEEDS = Number(process.argv[2]) > 0 ? Number(process.argv[2]) : 40;

const ENDING_NAMES: Record<string, string> = {
  clear: '明断',
  powerless: '知而不能行',
  late: '迟悟',
  lucky: '侥幸',
  failed: '失察',
  undecided: '未决',
  sleep: '长眠',
};

const pct = (x: number): string => `${Math.round(x * 100)}%`;

function endings(outcomes: readonly Outcome[]): string {
  const counts = new Map<string, number>();
  for (const o of outcomes) counts.set(o.ending ?? '-', (counts.get(o.ending ?? '-') ?? 0) + 1);
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([id, n]) => `${ENDING_NAMES[id] ?? id}${Math.round((n / outcomes.length) * 100)}`)
    .join(' ');
}

const results = new Map<string, Outcome[]>();
const rows: string[][] = [['打法', '明断', '正确', '命运', '纪年', '权威', '清醒日', '证据', '定案于', '陷阱', '自行其是', '被迫交AI', '结局分布']];
for (const p of POLICIES) {
  const all = batch(p, SEEDS);
  results.set(p.name, all);
  const decisive = all.filter((o) => o.decisiveAt !== null).map((o) => o.decisiveAt!);
  rows.push([
    p.name,
    pct(share(all, (o) => o.ending === 'clear')),
    pct(share(all, (o) => o.correct)),
    median(all.map((o) => o.fate)).toFixed(0),
    median(all.map((o) => o.year)).toFixed(0),
    median(all.map((o) => o.authority)).toFixed(0),
    median(all.map((o) => o.wakeDays)).toFixed(0),
    median(all.map((o) => o.evidence)).toFixed(1),
    decisive.length ? `第${median(decisive).toFixed(1)}站` : '—',
    (all.reduce((n, o) => n + o.trapsSigned, 0) / all.length).toFixed(2),
    (all.reduce((n, o) => n + o.rogue, 0) / all.length).toFixed(1),
    (all.reduce((n, o) => n + o.forced, 0) / all.length).toFixed(1),
    endings(all),
  ]);
}
console.log(`每种打法每种真相 ${SEEDS} 局。命运、纪年、权威、清醒日、证据是中位数；定案于：只剩一种解释时走过了几个星系（含故乡）。\n`);
console.log(table(rows));

console.log('\n跟着下一步，按真相分：');
const normal = results.get(NORMAL.name)!;
for (const t of TRUTH_IDS) {
  const games = normal.filter((o) => o.truth === t);
  console.log(`  ${TRUTHS[t].name}：明断 ${pct(share(games, (o) => o.ending === 'clear'))}，命运中位数 ${median(games.map((o) => o.fate)).toFixed(0)}，纪年 ${median(games.map((o) => o.year)).toFixed(0)}`);
}

// ---------------------------------------------------------------- 验收线

console.log('\n验收线');
for (const [what, ok, value] of acceptance(results)) console.log(`  ${ok ? '达到' : '没达到'}  ${what}：${value}`);
