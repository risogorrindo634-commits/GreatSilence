/**
 * 各个画面的内容。这里只拼 HTML，不改状态；按钮上带着要执行的操作，由 app.ts 统一处理。
 */
import { AUGMENTS } from '../content/augments';
import { BALANCE as B } from '../content/balance';
import { COURT, COURT_IDS, FACTIONS, FACTION_IDS, ROGUE } from '../content/court';
import type { CourtDef } from '../content/court';
import { ARCHIVE, LEADS, leadText } from '../content/leads';
import { RELICS } from '../content/relics';
import { PROBE_TARGET, START_SYSTEM, SYSTEMS, distance, findBody } from '../content/systems';
import type { SystemId } from '../content/systems';
import { FEATURES, FEATURE_IDS, RESPONSES, RESPONSE_IDS, TRUTHS, TRUTH_IDS, possible } from '../content/truths';
import type { ResponseId, TruthId } from '../content/truths';
import type { Action, EvidenceId, LeadStatus, LeadView, Observation, PublicView, RelicId } from '../core/types';
import {
  ENDING_NAMES,
  EVIDENCE_NAMES,
  LINE_EFFECTS,
  LINE_NAMES,
  costLabel,
  escapeHtml,
  num,
  speedLabel,
} from './labels';
import { gap, leadNote, nextStep, placeName } from './guide';
import { AGAIN_NAMES, recordSummary } from './record';
import type { Scribe } from './scribe';
import type { Store } from './store';

export type Tab = 'system' | 'map' | 'research' | 'court' | 'board' | 'record';

export interface UiState {
  tab: Tab;
  body: string | null;
  dest: SystemId | null;
  conclusion: TruthId | null;
  response: ResponseId | null;
  /** 玩家已经在“推理”里看过几条证据，用来在标签上提示有新的。 */
  seenEvidence: number;
  /** 打开过“科研”页，引导就不再催。 */
  sawResearch: boolean;
}

export interface Ctx {
  store: Store;
  scribe: Scribe;
  ui: UiState;
}

type Game = 'slingshot' | 'tune' | 'ignite';

/** 一个带着操作的按钮。按钮上写明花的是哪一种时间、花多少；不能做时写明原因。 */
function act(ctx: Ctx, label: string, action: Action, opts: { tone?: 'self' | 'ai' | 'plain'; game?: Game; confirm?: string; gain?: string } = {}): string {
  const reason = ctx.store.can(action);
  const spend = ctx.store.cost(action);
  const cost = costLabel(spend);
  // 用掉最后的清醒日，远征就结束了：先问一句。
  const days = ctx.store.view().wakeDays;
  const arrival = action.type === 'depart' ? SYSTEMS[action.to].arrivalDays : 0;
  const last = spend.days > 0 && spend.days >= days ? '这会用完你最后的清醒日，远征就此结束。' : arrival > 0 && arrival >= days ? `那里的辐射会扣掉 ${arrival} 个清醒日，耗尽你最后的清醒日，远征就此结束。` : null;
  if (last && !opts.confirm) opts = { ...opts, confirm: last };
  const attrs = [
    `class="btn ${opts.tone ?? 'plain'}"`,
    `data-act="${escapeHtml(JSON.stringify(action))}"`,
    opts.game ? `data-game="${opts.game}"` : '',
    opts.confirm ? `data-confirm="${escapeHtml(opts.confirm)}"` : '',
    reason ? 'disabled' : '',
  ].join(' ');
  const detail = reason ? escapeHtml(reason) : `${cost}${opts.gain ? ` · ${opts.gain}` : ''}`;
  return `<button ${attrs}><span>${escapeHtml(label)}</span><small>${detail}</small></button>`;
}

function ui(label: string, name: string, arg = '', cls = 'btn plain'): string {
  return `<button class="${cls}" data-ui="${name}" data-arg="${escapeHtml(arg)}">${label}</button>`;
}

function meter(value: number, max: number, cls = '', mark?: number): string {
  const pct = Math.max(0, Math.min(100, (value / max) * 100));
  const tick = mark === undefined ? '' : `<i class="tick" style="left:${(mark / max) * 100}%"></i>`;
  return `<div class="meter ${cls}"><b style="width:${pct.toFixed(1)}%"></b>${tick}</div>`;
}

// ---------------------------------------------------------------- 常驻读数与标签

export function header(view: PublicView): string {
  // 只有格子，没有数字：命运精确的涨落会直接说出真相。
  const cells = Array.from({ length: view.fateSegments }, (_, i) => `<i class="${i < view.fateLevel ? 'on' : ''}"></i>`).join('');
  return `
    <header class="top">
      <div class="fate">
        <label>同样的命运</label>
        <div class="gauge" role="img" aria-label="同样的命运：${view.fateLevel} 格，共 ${view.fateSegments} 格">${cells}</div>
      </div>
      <dl class="readings">
        <div><dt>纪年</dt><dd>${view.year} 年</dd></div>
        <div><dt>能源</dt><dd>${num(view.energy)}</dd></div>
        <div><dt>航速</dt><dd>${speedLabel(view.speed)}</dd></div>
        <div><dt>清醒日</dt><dd>${view.wakeDays}</dd></div>
        <div><dt>权威</dt><dd>${num(view.authority)}</dd></div>
      </dl>
    </header>`;
}

export function tabs(ctx: Ctx): string {
  const view = ctx.store.view();
  const items: [Tab, string, boolean][] = [
    ['system', '星系', false],
    ['map', '星图', false],
    ['research', '科研', false],
    ['court', '朝堂', view.pending !== null],
    ['board', '推理', view.evidence.length > ctx.ui.seenEvidence],
    ['record', '记录', false],
  ];
  return `<nav class="tabs">${items
    .map(([id, label, dot]) => `<button data-ui="tab" data-arg="${id}" class="${ctx.ui.tab === id ? 'on' : ''}">${label}${dot ? '<i class="dot"></i>' : ''}</button>`)
    .join('')}</nav>`;
}

/** 引导：一次只教一件事。 */
function hint(ctx: Ctx): string {
  const view = ctx.store.view();
  let text: string | null = null;
  if (view.pending) {
    // 读数栏下面的“下一步”已经在说这件事。
  } else if (view.systems.filter((s) => s.visited).length === 1 && view.year === 0) {
    const even = view.research.every((l) => Math.abs(l.share - 0.25) < 1e-6);
    if (view.arrays === 0) text = '先建一座采能阵列，路上的能源靠它。亲手点火花的是你的清醒日，交给 AI 花的是世界年。这是你一路上都要做的取舍。';
    else if (even && !ctx.ui.sawResearch) text = '去“科研”分配算力。路上的几十上百年里，AI 按你的分配做研究。';
  } else if (view.evidence.length > 0 && Object.keys(view.board).length === 0 && ctx.ui.tab !== 'board') {
    text = '你取得了证据。去“推理”自己看：系统只说这是什么数据，不说它意味着什么。';
  }
  return text ? `<p class="hint">${text}</p>` : '';
}

/** 读数栏下面的“下一步”。点它去该去的地方。 */
export function nextLine(view: PublicView): string {
  const text = nextStep(view);
  return text ? `<button class="next" data-ui="next"><b>下一步</b>${escapeHtml(text)}</button>` : '';
}

// ---------------------------------------------------------------- 星系

const LEAD_MARKS: Record<LeadStatus, string> = { open: '还没查', partial: '还能更细', done: '已取得' };

/** 一条线索在它所在的星系里：说明，加上能做的事。 */
function leadRow(ctx: Ctx, lead: LeadView): string {
  const def = LEADS[lead.id];
  const body = lead.body;
  let actions = '';
  if (body && (def.evidence === 'signal' || def.evidence === 'pulsar')) {
    actions = `${act(ctx, '亲手调谐', { type: 'tune', mode: 'self', body, skill: 0 }, { tone: 'self', game: 'tune' })}${act(ctx, 'AI 调谐', { type: 'tune', mode: 'ai', body }, { tone: 'ai', gain: '结果较模糊' })}`;
  } else if (body) {
    actions = `${act(ctx, '亲自调查', { type: 'investigate', mode: 'self', body }, { tone: 'self', gain: '清楚的图和读数' })}${act(ctx, '交给 AI', { type: 'investigate', mode: 'ai', body }, { tone: 'ai', gain: '一张模糊的图' })}`;
  }
  const how =
    def.evidence === 'signal' || def.evidence === 'pulsar'
      ? '把它从噪声里调出来。调得越准，读到的越清楚。'
      : '亲自调查，带回清楚的图和读数；交给 AI，只带回一张模糊的图。';
  return `
    <div class="row lead ${lead.status}">
      <h4>线索：${def.title}<small>${LEAD_MARKS[lead.status]}</small></h4>
      <p>${leadText(lead.id, lead.body)}</p>
      <p class="note">${lead.status === 'done' ? leadNote(ctx.store.view(), lead) : how}</p>
      ${lead.status === 'done' ? '' : `<div class="pair">${actions}</div>`}
    </div>`;
}

function rewardLabel(id: RelicId): string {
  const r = RELICS[id].reward;
  if (r.energy) return `能源 +${r.energy}`;
  if (r.research) return `${LINE_NAMES[r.research.line]}科研 +${r.research.points} 点`;
  return '';
}

/** 一件遗物：没取时是一句话和两个按钮，取了之后是读到的记录。 */
function relicRow(ctx: Ctx, id: RelicId, taken: 'self' | 'ai' | null): string {
  const def = RELICS[id];
  if (taken) {
    const text = taken === 'self' ? def.fine.map((l) => `<p>${l}</p>`).join('') : `<p>${def.coarse}</p><p class="note">亲自去取才读得到完整的记录。</p>`;
    return `<div class="row relic done"><h4>遗物：${def.title}<small>${taken === 'self' ? '你亲自取回' : 'AI 取回，只取出一半'}</small></h4>${text}</div>`;
  }
  const half = `${rewardLabel(id).replace(/\d+/, (n) => String(Math.round(Number(n) * B.salvage.aiShare)))}`;
  return `
    <div class="row relic">
      <h4>遗物：${def.title}</h4>
      <p>${def.seen}</p>
      <div class="pair">
        ${act(ctx, '亲自去取', { type: 'salvage', mode: 'self', relic: id }, { tone: 'self', gain: rewardLabel(id) })}
        ${act(ctx, '交给 AI', { type: 'salvage', mode: 'ai', relic: id }, { tone: 'ai', gain: half })}
      </div>
    </div>`;
}

function eventCard(ctx: Ctx): string {
  const view = ctx.store.view();
  const here = view.systems.find((s) => s.current)!;
  const leads = view.leads.filter((l) => l.system === here.id);
  const rows = leads.map((l) => leadRow(ctx, l));
  for (const r of view.relics) if (RELICS[r.id].system === here.id) rows.push(relicRow(ctx, r.id, r.taken));

  if (view.pending) {
    const item = COURT[view.pending];
    rows.push(`
      <div class="row lead open">
        <h4>朝堂：${item.title}</h4>
        <p>${item.proposerName}读了新的证据，提请裁决。裁决之前不能启航。</p>
        <div class="pair">${ui('去朝堂', 'tab', 'court')}</div>
      </div>`);
  }
  if (here.id === START_SYSTEM) rows.unshift(`<p>${ARCHIVE}</p><p class="note">出发前整理出的线索都在别处，列在“星图”里。</p>`);
  else if (rows.length === 0) rows.push('<p class="note">这里没有线索。可以补给，看看风景，然后去下一站。</p>');

  return `
    <section class="card event">
      <h3>${placeName(here.id)}<small>${here.starLabel}</small></h3>
      <p>${here.role}</p>
      ${rows.join('')}
    </section>`;
}

/** 有奇观的天体才值得专门去看；别的天体只是补给的来源。 */
function sceneryCard(ctx: Ctx): string {
  const wonders = ctx.store.view().bodies.filter((b) => b.wonder);
  if (wonders.length === 0) return '';
  const rows = wonders.map((b) => {
    const name = b.given ? `${escapeHtml(b.given)}<small>${b.name}</small>` : b.wonder!.name === b.name ? b.name : `${b.name}<small>${b.wonder!.name}</small>`;
    const button = b.viewed ? ui('再看一次', 'scene', b.id) : act(ctx, '去看一眼', { type: 'view', body: b.id }, { tone: 'self' });
    return `<div class="row"><h4>${name}</h4><p>${b.viewed ? b.scene : '只有人会去做的事，AI 不能代劳。'}</p><div class="pair">${button}</div></div>`;
  });
  return `<section class="card"><h3>风景</h3>${rows.join('')}</section>`;
}

function supplyCard(ctx: Ctx): string {
  const view = ctx.store.view();
  const here = view.systems.find((s) => s.current)!;
  // 总是去现在最多的那一处采。
  const best = [...view.bodies].sort((a, b) => b.resource - a.resource)[0]!;
  const gain = `+${best.resource} 能源`;
  const build = here.canBuild
    ? `<div class="pair">
        ${act(ctx, '亲手点火', { type: 'build', mode: 'self', skill: 0 }, { tone: 'self', game: 'ignite' })}
        ${act(ctx, '交给 AI', { type: 'build', mode: 'ai' }, { tone: 'ai' })}
      </div>`
    : '<p class="note">这里没有恒星，不能建阵列。</p>';
  return `
    <section class="card">
      <h3>补给<small>能源 ${num(view.energy)} · 每年收入 ${num(view.incomePerYear, 2)}</small></h3>
      <div class="row">
        <h4>采集<small>${escapeHtml(best.given ?? best.name)}，这一次 ${gain}</small></h4>
        <p>总是挑现在能源最多的一处。同一处每采一次，下一次减半，减到四分之一为止。</p>
        <div class="pair">${act(ctx, '亲自采集', { type: 'harvest', mode: 'self', body: best.id }, { tone: 'self', gain })}${act(ctx, '交给 AI', { type: 'harvest', mode: 'ai', body: best.id }, { tone: 'ai', gain })}</div>
      </div>
      <div class="row">
        <h4>采能阵列<small>这里 ${here.arrays} / ${B.build.maxPerSystem} 座，一路上共 ${view.arrays} 座</small></h4>
        <p>建好之后年年有收入，但它也会被看见。</p>
        ${build}
      </div>
    </section>`;
}

function farCard(ctx: Ctx): string {
  const view = ctx.store.view();
  const flying = view.probes.filter((p) => !p.reported);
  return `
    <section class="card">
      <h3>探测器与等待</h3>
      <div class="row">
        <h4>探测器<small>派往 K-41，这里离它 ${distance(SYSTEMS[view.location].pos, PROBE_TARGET.pos)} 光年</small></h4>
        <p>它刹不住车，只能高速掠过。你能知道的是它到了没有；没到的话，是在哪里没了声音。</p>
        <div class="pair">${act(ctx, '发射探测器', { type: 'probe' }, { gain: '之后要等回音' })}</div>
        ${flying.map((p) => `<p class="note">在途：一切顺利的话，第 ${p.etaYear} 年有回音。</p>`).join('')}
      </div>
      <div class="row">
        <h4>冷眠等待<small>世界照常运转，你不花清醒日</small></h4>
        <div class="pair">
          ${act(ctx, '等 10 年', { type: 'wait', years: 10 }, { tone: 'ai' })}
          ${act(ctx, '等 50 年', { type: 'wait', years: 50 }, { tone: 'ai' })}
        </div>
      </div>
    </section>`;
}

/** 在星系图上点一个天体，下面说一句它是什么。 */
function bodyCaption(ctx: Ctx): string {
  const view = ctx.store.view();
  const body = view.bodies.find((b) => b.id === ctx.ui.body);
  if (!body) return '<p class="caption">点一个天体，看它是什么。虚线圈出的是线索指到的地方。</p>';
  const lead = view.leads.find((l) => l.body === body.id);
  const relic = view.relics.find((r) => RELICS[r.id].body === body.id);
  const parts = [`${escapeHtml(body.given ?? body.name)}：`];
  if (lead) parts.push(`线索“${LEADS[lead.id].title}”。`);
  if (relic) parts.push(`遗物“${RELICS[relic.id].title}”${relic.taken ? '，已取回' : ''}。`);
  if (body.wonder) parts.push(`${body.wonder.name}，${body.viewed ? '你看过了' : '值得去看一眼'}。`);
  parts.push(`采集这一次可得 ${body.resource} 能源。`);
  return `<p class="caption">${parts.join('')}</p>`;
}

export function systemScreen(ctx: Ctx): string {
  return `
    ${hint(ctx)}
    <canvas class="view" data-draw="system"></canvas>
    ${bodyCaption(ctx)}
    ${eventCard(ctx)}
    ${sceneryCard(ctx)}
    ${supplyCard(ctx)}
    ${farCard(ctx)}`;
}

// ---------------------------------------------------------------- 星图

function leadsCard(ctx: Ctx): string {
  const view = ctx.store.view();
  const rows = view.leads
    .map((lead) => {
      const def = LEADS[lead.id];
      const where = lead.system ? placeName(lead.system) : 'K-41';
      return `
        <li class="lead ${lead.status}">
          <b>${def.title}</b><small>${where} · ${LEAD_MARKS[lead.status]}</small>
          <p>${leadText(lead.id, lead.body)}</p>
          <p class="note">${leadNote(view, lead)}</p>
        </li>`;
    })
    .join('');
  return `<section class="card"><h3>线索<small>${view.leads.filter((l) => l.status === 'done').length} / ${view.leads.length} 已取得</small></h3><ul class="plain leads">${rows}</ul></section>`;
}

export function mapScreen(ctx: Ctx): string {
  const view = ctx.store.view();
  const dest = view.systems.find((s) => s.id === ctx.ui.dest && !s.current) ?? null;
  let card = '<p class="caption">点一颗恒星，看去那里要花什么。黄色方块是还没查的线索，青色圆点是知道的遗物。</p>';

  if (dest?.travel) {
    const t = dest.travel;
    const sling =
      view.slingshot === null
        ? `<p class="note">弹弓还没做。启航时 AI 会按保守方案做，加速 ${Math.round(B.slingshot.ai * SYSTEMS[view.location].slingshot * 100)}%。</p>
           <div class="pair">${act(ctx, '亲手做弹弓', { type: 'slingshot', skill: 0 }, { tone: 'self', game: 'slingshot' })}</div>`
        : `<p class="note">弹弓已就绪：下一程加速 ${Math.round(view.slingshot * 100)}%。</p>`;
    const leadsThere = view.leads.filter((l) => l.system === dest.id);
    const relicsThere = view.relics.filter((r) => RELICS[r.id].system === dest.id && !r.taken);
    const notes = [
      ...leadsThere.map((l) => `<p class="note">线索：${LEADS[l.id].title}（${LEAD_MARKS[l.status]}）</p>`),
      ...relicsThere.map((r) => `<p class="note">遗物：${RELICS[r.id].title}（${rewardLabel(r.id)}）</p>`),
    ];
    const there = notes.length ? notes.join('') : '<p class="note">那里没有已知的线索。</p>';
    card = `
      <section class="card">
        <h3>${placeName(dest.id)}<small>${dest.starLabel}${dest.visited ? ' · 去过' : ''}</small></h3>
        <p>${dest.role}</p>
        ${there}
        <dl class="facts">
          <div><dt>距离</dt><dd>${t.distance} 光年</dd></div>
          <div><dt>航速</dt><dd>${speedLabel(t.speed)}</dd></div>
          <div><dt>路上</dt><dd>${t.years} 年</dd></div>
          <div><dt>耗能</dt><dd>${t.energy}</dd></div>
        </dl>
        <div class="row">${sling}</div>
        <div class="row"><div class="pair">${act(ctx, '启航', { type: 'depart', to: dest.id }, { tone: 'ai' })}</div></div>
      </section>`;
  }

  return `
    ${hint(ctx)}
    ${leadsCard(ctx)}
    <canvas class="view map" data-draw="map"></canvas>
    <div class="chips">${view.systems
      .filter((s) => !s.current)
      .map((s) => `<button data-ui="dest" data-arg="${s.id}" class="${s.id === ctx.ui.dest ? 'on' : ''} ${s.lead === 'open' ? 'flag' : ''}">${placeName(s.id)}</button>`)
      .join('')}</div>
    ${card}`;
}

// ---------------------------------------------------------------- 科研

/** 延寿的第四、五级不自动生效：每一级是一次改造，要执政官自己点头。 */
function augmentRow(ctx: Ctx): string {
  const { accepted, available, days, authority } = ctx.store.view().augments;
  const done = accepted > 0 ? `<p class="note">已接受 ${accepted} 次改造。</p>` : '';
  if (available <= 0) return done;
  const next = AUGMENTS[accepted];
  const what = next ? `${next.name}：${next.text}` : '';
  return `${done}
    <div class="row anomaly">
      <h4>可以接受一次改造</h4>
      <p>录事：${next?.text ?? ''}此后清醒日加 ${days}。释钥庭会重新审议你是否仍算人类，你的权威减 ${authority}。</p>
      <div class="pair">${act(ctx, '接受改造', { type: 'augment' }, { tone: 'self', gain: `清醒日 +${days} · 权威 −${authority}`, confirm: `${what}清醒日加 ${days}，权威减 ${authority}。这一步收不回。` })}</div>
    </div>`;
}

export function researchScreen(ctx: Ctx): string {
  const view = ctx.store.view();
  const lines = view.research
    .map((line) => {
      const pips = Array.from({ length: 5 }, (_, i) => `<i class="${i < line.level ? 'on' : ''}"></i>`).join('');
      const prev = line.level === 0 ? 0 : (B.research.thresholds[line.level - 1] ?? 0);
      const progress = line.next === null ? '<p class="note">已到最高级。</p>' : `${meter(line.points - prev, line.next - prev)}<p class="note">${num(line.points)} / ${line.next} 点</p>`;
      return `
        <section class="card line">
          <h3>${LINE_NAMES[line.id]}<small class="pips">${pips}</small></h3>
          <p>${LINE_EFFECTS[line.id]}</p>
          ${progress}
          ${line.id === 'longevity' ? augmentRow(ctx) : ''}
          <label class="share">算力份额 <output>${Math.round(line.share * 100)}%</output>
            <input type="range" min="0" max="100" step="5" value="${Math.round(line.share * 100)}" data-share="${line.id}" />
          </label>
        </section>`;
    })
    .join('');

  return `
    ${hint(ctx)}
    <section class="card">
      <h3>算力<small>每个世界年 ${num(view.computePerYear, 2)} 点</small></h3>
      <p>科研由整个 AI 文明在世界年里完成：巡航、等待、交给 AI 做事的时候都在进行。算力随能源收入增长，你决定它怎么分。</p>
    </section>
    ${lines}`;
}

// ---------------------------------------------------------------- 朝堂

function effects(def: CourtDef, decision: 'sign' | 'veto'): string {
  const parts: string[] = [];
  const support = decision === 'sign' ? def.sign.support : def.veto.support;
  if (decision === 'sign') {
    if (def.sign.beacons) parts.push('建成一座信标，它会被看见');
    if (def.sign.line) parts.push(`${LINE_NAMES[def.sign.line.line]}科研前进 ${def.sign.line.points} 点`);
    if (def.sign.researchRate) parts.push(`科研速度永久降为 ${Math.round(def.sign.researchRate * 10)} 成`);
    if (def.sign.wakeDays) parts.push(`清醒日 +${def.sign.wakeDays}`);
    if (def.sign.researchPoints) parts.push(`四条科研线各前进 ${def.sign.researchPoints} 点`);
    parts.push(`权威 +${def.sign.authority}`);
  } else {
    parts.push(`权威 −${Math.abs(def.veto.authority)}`);
  }
  for (const f of FACTION_IDS) {
    const delta = support?.[f];
    if (delta) parts.push(`${FACTIONS[f].name}的支持${delta > 0 ? '上升' : '下降'}`);
  }
  return `${parts.join('；')}。`;
}

export function courtScreen(ctx: Ctx): string {
  const view = ctx.store.view();
  const standing = `
    <section class="card">
      <h3>你的权威<small>${num(view.authority)}</small></h3>
      ${meter(view.authority, 100, '', B.authority.threshold)}
      <p class="note">到场、亲自做事、签字，权威上升；否决、长睡和放权，权威下降。低于 ${B.authority.threshold} 时，你签下的回应没有人执行。</p>
      ${FACTION_IDS.map(
        (f) => `<div class="faction"><span>${FACTIONS[f].name}<small>${FACTIONS[f].chief}</small></span>${meter(view.support[f], 100, 'thin', B.factions.lowSupport)}<output>${num(view.support[f])}</output></div>`,
      ).join('')}
      <p class="note">一派的支持低于 ${B.factions.lowSupport} 时，下一程它不等你点头，自己动手：${FACTION_IDS.map((f) => `${FACTIONS[f].name}${ROGUE[f].act}`).join('，')}。每一派各折损你 ${B.factions.rogueAuthority} 点权威，也算作放权 ${B.factions.rogueDelegatedYears} 年。你每露面一次，各派的不满就平复一些。</p>
    </section>`;

  let pending = '<section class="card"><h3>没有待决的事</h3><p>需要你签字的事，在你取得新一类证据之后提出：各派读了同样的数据，各自要你签字。</p></section>';
  if (view.pending) {
    const def = COURT[view.pending];
    const reports = ctx.scribe
      .courtReports(def.id, view)
      .map((r) => `<blockquote><cite>${r.speaker}<small>${r.role}</small></cite>${escapeHtml(r.text)}</blockquote>`)
      .join('');
    pending = `
      <section class="card pending">
        <h3>${def.title}<small>${def.proposerName}提请</small></h3>
        <p>${def.ask}</p>
        ${reports}
        <div class="row"><h4>签字</h4><p>${effects(def, 'sign')}这一步收不回。</p>
          <div class="pair">${act(ctx, '签字', { type: 'rule', item: def.id, decision: 'sign' }, { confirm: `签署“${def.title}”。这一步收不回。` })}</div></div>
        <div class="row"><h4>否决</h4><p>${effects(def, 'veto')}</p>
          <div class="pair">${act(ctx, '否决', { type: 'rule', item: def.id, decision: 'veto' })}</div></div>
      </section>`;
  }

  const past = COURT_IDS.filter((id) => view.rulings[id])
    .map((id) => `<li>${COURT[id].title}：<b>${view.rulings[id] === 'sign' ? '已签署' : '已否决'}</b></li>`)
    .join('');

  return `${hint(ctx)}${pending}${standing}${past ? `<section class="card"><h3>已裁决</h3><ul class="plain">${past}</ul></section>` : ''}`;
}

// ---------------------------------------------------------------- 推理

/** 一条证据是在哪里取得的：这一局线索落在哪里。 */
function evidenceSource(view: PublicView, id: EvidenceId): string {
  if (id === 'probe') return '派往 K-41，高速掠过';
  const lead = view.leads.find((l) => LEADS[l.id].evidence === id);
  const found = lead?.body ? findBody(lead.body) : undefined;
  if (!found) return '';
  const where = `${placeName(found.system)}的${found.body.name}`;
  return id === 'signal' ? `来自 K-41，在${gap(where)}收到` : id === 'infrared' ? `在${gap(where)}拍摄` : where;
}

const CAPTIONS: Record<'signal' | 'pulsar' | 'infrared' | 'ruins' | 'probe', [string, string]> = {
  signal: ['横轴是整段记录，从最早到中断；纵轴是功率。', '横轴是整段记录，从最早到中断；纵轴是功率。'],
  pulsar: ['横轴是时间，纵轴是功率。', '横轴是时间，纵轴是功率。'],
  infrared: ['K-41 周围的红外图。十字是恒星的位置，它的光已扣除。', 'AI 带回的低分辨率图：每一格是九格并成的，噪声更大。十字是恒星的位置。'],
  ruins: ['损毁分布：越亮损毁越重。', 'AI 带回的外观：每一格是九格并成的，噪声更大。越亮损毁越重。'],
  probe: ['每艘一行，右端是 K-41。圆圈是顺利掠过，叉号是它停止回传的位置。', '每艘一行，右端是 K-41。圆圈是顺利掠过，叉号是它停止回传的位置。'],
};

function evidenceCard(view: PublicView, o: Observation): string {
  const clear = o.kind === 'infrared' || o.kind === 'ruins' ? o.fine : true;
  const quality = o.kind === 'signal' ? `清晰度 ${o.clarity.toFixed(2)}` : o.kind === 'probe' ? `${o.reports.length} 艘有消息` : o.fine ? '清楚' : '模糊';
  const square = o.kind === 'infrared' || o.kind === 'ruins' ? ' square' : '';
  return `
    <section class="card evidence">
      <h3>${EVIDENCE_NAMES[o.id]}<small>${evidenceSource(view, o.id)} · 第 ${o.year} 年 · ${quality}</small></h3>
      <canvas class="chart${square}" data-draw="evidence" data-id="${o.id}"></canvas>
      <p class="caption">${CAPTIONS[o.id][clear ? 0 : 1]}</p>
      <ul class="plain facts-list">${o.facts.map((f) => `<li>${escapeHtml(f)}</li>`).join('')}</ul>
    </section>`;
}

export function boardScreen(ctx: Ctx): string {
  const view = ctx.store.view();
  const have = new Map(view.evidence.map((o) => [o.id, o]));
  const real: EvidenceId[] = ['signal', 'infrared', 'ruins', 'probe'];
  const missing = real.filter((id) => !have.has(id));

  const cards = view.evidence.map((o) => evidenceCard(view, o)).join('');
  const todo = missing.length ? `<p class="caption">还没有取得：${missing.map((id) => EVIDENCE_NAMES[id]).join('，')}。它们在哪里，看“星图”里的线索。</p>` : '';

  const head = TRUTH_IDS.map((t) => `<th class="${view.eliminated === t ? 'out' : ''}">${TRUTHS[t].name}</th>`).join('');
  const rows = view.evidence
    .map((o) => {
      const cells = TRUTH_IDS.map((t) => {
        const mark = view.board[`${o.id}:${t}`] ?? 'unknown';
        const next = mark === 'unknown' ? 'support' : mark === 'support' ? 'against' : 'unknown';
        const symbol = mark === 'support' ? '支持' : mark === 'against' ? '反对' : '·';
        const action: Action = { type: 'mark', evidence: o.id, truth: t, mark: next };
        return `<td><button class="mark ${mark}" data-act="${escapeHtml(JSON.stringify(action))}">${symbol}</button></td>`;
      }).join('');
      return `<tr><th>${EVIDENCE_NAMES[o.id]}</th>${cells}</tr>`;
    })
    .join('');

  const table = view.evidence.length
    ? `<table class="board"><thead><tr><th></th>${head}</tr></thead><tbody>${rows}</tbody></table>
       <p class="caption">点格子，标注这条证据支持还是反对这种解释。系统不代填。</p>`
    : '<p>还没有证据。证据要到各个星系去取，或者派探测器。</p>';

  const theories = TRUTH_IDS.map(
    (t) => `<li class="${view.eliminated === t ? 'out' : ''}"><b>${TRUTHS[t].name}</b>：${TRUTHS[t].story}${view.eliminated === t ? '（宇宙规律研究已排除）' : ''}</li>`,
  ).join('');

  const pick = (kind: 'conclusion' | 'response', id: string, label: string, text: string, on: boolean): string =>
    `<button class="choice ${on ? 'on' : ''}" data-ui="${kind}" data-arg="${id}"><b>${label}</b><span>${text}</span></button>`;

  const ready = ctx.ui.conclusion && ctx.ui.response;
  const concludeAction: Action | null = ready ? { type: 'conclude', conclusion: ctx.ui.conclusion!, response: ctx.ui.response! } : null;
  const conclude = `
    <section class="card conclude">
      <h3>下结论<small>这一步结束远征，收不回</small></h3>
      <h4>第一步：沉默的原因是哪一种</h4>
      <div class="choices">${TRUTH_IDS.map((t) => pick('conclusion', t, TRUTHS[t].name, TRUTHS[t].summary, ctx.ui.conclusion === t)).join('')}</div>
      <h4>第二步：签署一项回应</h4>
      <div class="choices">${RESPONSE_IDS.map((r) => pick('response', r, RESPONSES[r].name, RESPONSES[r].text, ctx.ui.response === r)).join('')}</div>
      <p class="note">只说对原因不够，回应也要对，还要有足够的权威把它推行下去。你现在的权威是 ${num(view.authority)}。</p>
      <div class="pair">${
        concludeAction
          ? act(ctx, '签署', concludeAction, { confirm: `结论：${TRUTHS[ctx.ui.conclusion!].name}。回应：${RESPONSES[ctx.ui.response!].name}。签下之后远征结束。` })
          : '<button class="btn plain" disabled><span>签署</span><small>先选结论和回应</small></button>'
      }</div>
    </section>`;

  return `
    ${hint(ctx)}
    <section class="card"><h3>三种解释</h3><p class="note">如果是这样，世界会是什么样子。每一条证据只量一件事：拿它和这三段对照，看哪一种说得通，哪一种说不通。</p><ul class="plain">${theories}</ul></section>
    ${cards}${todo}
    <section class="card"><h3>推理板</h3>${table}</section>
    ${conclude}`;
}

// ---------------------------------------------------------------- 记录

export function recordScreen(ctx: Ctx): string {
  const view = ctx.store.view();
  const album = view.album.length
    ? `<div class="album">${view.album
        .map(
          (a) => `<button class="shot" data-ui="scene" data-arg="${a.body}"><canvas data-draw="thumb" data-id="${a.body}"></canvas><span>${escapeHtml(a.given ?? a.name)}</span></button>`,
        )
        .join('')}</div>`
    : '<p>还没有存下风景。去看一个天体，它就会留在这里。</p>';

  const taken = view.relics.filter((r) => r.taken);
  const relics = taken.length
    ? taken.map((r) => relicRow(ctx, r.id, r.taken)).join('')
    : '<p>还没有取回遗物。沿途有些天体上留着东西，到了那里会在星系画面里列出来。</p>';

  const log = [...view.log]
    .reverse()
    .map((e) => `<li><time>第 ${e.year} 年</time>${escapeHtml(ctx.scribe.logLine(e))}</li>`)
    .join('');

  return `
    <section class="card"><h3>相册<small>${view.album.length} 处</small></h3>${album}</section>
    <section class="card"><h3>遗物<small>${taken.length} 件</small></h3>${relics}</section>
    <section class="card"><h3>航行日志</h3><ol class="log">${log}</ol></section>
    <section class="card">
      <h3>这一局</h3>
      <p>试玩时不想再玩下去了，先复制对局记录发给组织试玩的人，说一句为什么停下。</p>
      <div class="pair">${ui('复制到目前为止的对局记录', 'copy')}${ui('放弃这一局，重新开始', 'restart')}</div>
      <textarea class="mono record-text" readonly hidden></textarea>
    </section>`;
}

// ---------------------------------------------------------------- 结局

export function endingScreen(ctx: Ctx): string {
  const view = ctx.store.view();
  const end = view.ending!;
  const truth = TRUTHS[end.truth];
  const verdict = ctx.scribe.verdict(view).map((l) => `<p>${escapeHtml(l)}</p>`).join('');

  const drivers: [string, number, number | null][] = [
    ['时间：世界过去了多少年', end.fate.time, end.weights.time],
    ['显眼度：阵列、信标、探测器', end.fate.conspicuity, end.weights.conspicuity],
    ['放权度：交给 AI 做了多少年的事', end.fate.delegation, end.weights.delegation],
    ['签字的后果', end.fate.signed, null],
  ];
  const driverRows = drivers
    .map(([label, value, weight]) => `<div class="faction"><span>${label}${weight === null ? '' : `<small>权重 ${Math.round(weight * 100)}%</small>`}</span>${meter(value, 100, 'thin')}<output>${num(value)}</output></div>`)
    .join('');

  const court = COURT_IDS.map((id) => {
    const def = COURT[id];
    const ruling = view.rulings[id];
    const trap = def.trap.truth === end.truth;
    const mine = ruling === 'sign' ? '你签了' : ruling === 'veto' ? '你否决了' : '它还没有被提出';
    return `<li>${def.title}：${mine}。${trap ? '<b>在这种真相下它是陷阱。</b>' : `它在“${TRUTHS[def.trap.truth].name}”的局里才是陷阱。`}</li>`;
  }).join('');

  const got = new Set(view.evidence.map((o) => o.id));
  const evidence = FEATURE_IDS.map((f) => {
    const value = end.readings[f];
    const what = value ? FEATURES[f].yes : FEATURES[f].no;
    const why = truth.reveal[f][value ? 'yes' : 'no'] ?? '';
    const also = TRUTH_IDS.filter((t) => t !== end.truth && possible(t, f).includes(value)).map((t) => `“${TRUTHS[t].name}”`);
    const shared = also.length ? `这一条在${also.join('')}的局里也说得通。` : '';
    return `<li><b>${EVIDENCE_NAMES[f]}</b>${got.has(f) ? '' : '（你没有取得）'}：${what}。${why}${shared}</li>`;
  }).join('');

  const record = ctx.store.record();
  const answers = ctx.store.answers();

  return `
    <section class="card ending ${end.id}">
      <p class="eyebrow">史官定论</p>
      <h2>${ENDING_NAMES[end.id]}</h2>
      ${verdict}
    </section>
    <section class="card">
      <h3>真相：${truth.name}</h3>
      <p>${truth.summary}</p>
      <p>对的回应是“${RESPONSES[truth.response].name}”：${RESPONSES[truth.response].text}</p>
    </section>
    <section class="card">
      <h3>命运是怎么涨起来的<small>结局时 ${num(end.fate.total)}，满 100 即降临</small></h3>
      <p>进度条背后有三个驱动，不同的真相给它们不同的权重。</p>
      ${driverRows}
      <canvas class="chart" data-draw="fate"></canvas>
      <p class="caption"><span class="k sleep">灰</span>时间 <span class="k build">黄</span>显眼度 <span class="k delegate">青</span>放权度 <span class="k rule">红</span>签字的后果。一座设施建成后要过 ${B.fate.exposureYears} 年才完全暴露，所以显眼度那一层总是晚一步才长高。</p>
    </section>
    <section class="card"><h3>三件需要签字的事</h3><ul class="plain">${court}</ul></section>
    <section class="card"><h3>这种真相留下的证据</h3><ul class="plain">${evidence}</ul></section>
    <section class="card survey">
      <h3>三个问题<small>答案会放进对局记录</small></h3>
      <p>还想再玩一局吗？</p>
      <div class="chips">${(['yes', 'maybe', 'no'] as const).map((k) => `<button data-ui="again" data-arg="${k}" class="${answers.again === k ? 'on' : ''}">${AGAIN_NAMES[k]}</button>`).join('')}</div>
      <label class="field">哪里觉得不讲道理？<textarea data-answer="unfair" rows="3" maxlength="2000" placeholder="没有就空着">${escapeHtml(answers.unfair)}</textarea></label>
      <label class="field">${end.conclusion ? '你是怎么推出结论的？' : '如果现在让你下结论，你会选哪一种？为什么？'}<textarea data-answer="reasoning" rows="4" maxlength="2000">${escapeHtml(answers.reasoning)}</textarea></label>
    </section>
    <section class="card">
      <h3>对局记录</h3>
      <p>答完上面的问题，把对局记录发给组织试玩的人。复制或者存成文件都行。</p>
      <p class="mono">${escapeHtml(recordSummary(view, record))}</p>
      <div class="pair">${ui('复制对局记录', 'copy')}${ui('存成文件', 'download')}${ui('再来一局', 'restart')}</div>
      <textarea class="mono record-text" readonly hidden></textarea>
    </section>`;
}
