/**
 * 线索：远征的主线。每一条只说去哪里看、那里有什么，不说它意味着什么。
 * 出发时档案里有三条，另外两条在途中由 AI 注意到。规格：SLICE 第 8 节。
 *
 * 遗迹、旧信号、红外三条线索每局落在哪个天体上，在几个候选里由种子定，
 * 三者不在同一个星系。周期信号只在灯塔；K-41 本身只能派探测器去。
 */
export type LeadId = 'ruins' | 'signal' | 'probe' | 'pulsar' | 'infrared';
/** 位置每局不同的三条线索。 */
export type PlacedLead = 'ruins' | 'signal' | 'infrared';
export const PLACED_LEADS: readonly PlacedLead[] = ['ruins', 'signal', 'infrared'];

export interface LeadDef {
  id: LeadId;
  /** 取得之后归入哪一条证据。 */
  evidence: 'ruins' | 'signal' | 'probe' | 'pulsar' | 'infrared';
  title: string;
  /** 要做的事，用在“下一步”里。 */
  task: string;
  /**
   * 候选的天体，以及在那里的说法。{where} 在线索的文字里换成这一句。
   * 位置固定的线索只有一个候选；K-41 没有。
   */
  places: Readonly<Record<string, string>>;
  /** 那里有什么。录事的口吻，只陈述事实。{where} 换成候选的说法。 */
  text: string;
  /** 走过几个星系之后才出现。0 表示出发时就在档案里。 */
  revealAfter: number;
  /** 途中出现时，简报里的那一句，要把线索说完整。 */
  found?: string;
}

/** 开场时档案里唯一确定的事。 */
export const ARCHIVE =
  '档案里只有一件确定的事：四万年前，K-41 方向传来过一段信号，持续四百年，然后中断。此后再没有收到任何文明的消息。';

export const LEADS: Record<LeadId, LeadDef> = {
  ruins: {
    id: 'ruins',
    evidence: 'ruins',
    title: '人造结构',
    task: '调查那处人造结构',
    places: {
      'm7-1': '晨昏的眼球世界上空',
      'j14-1': '巨环的环缝里',
      'g2-1': '双日的熔岩世界轨道上',
    },
    text: '{where}有一处人造结构的雷达回波，不是我们的。',
    revealAfter: 0,
  },
  signal: {
    id: 'signal',
    evidence: 'signal',
    title: '旧信号',
    task: '把旧信号调出来',
    places: {
      'r3-1': '无光没有恒星，背景最暗',
      'm7-3': '晨昏的外侧岩石世界离那颗暗红的恒星很远，背景够暗',
    },
    text: '故乡只收到过 K-41 那段信号的残片。{where}，在那里能把它完整地调出来。',
    revealAfter: 0,
  },
  probe: {
    id: 'probe',
    evidence: 'probe',
    title: 'K-41 本身',
    task: '发射一艘探测器去 K-41',
    places: {},
    text: 'K-41 太远，舰队到不了，只能派探测器高速掠过。在哪一站发射都行，离得越近，到得越早。',
    revealAfter: 0,
  },
  pulsar: {
    id: 'pulsar',
    evidence: 'pulsar',
    title: '周期信号',
    task: '调谐灯塔的周期信号',
    places: { 'p12-1': '灯塔方向' },
    text: '{where}有一个极规律的周期信号。AI 判断不了它是不是人造的。',
    revealAfter: 1,
    found: '离开故乡之后，AI 在灯塔方向收到一个极规律的周期信号，判断不了它是不是人造的。新的线索：周期信号。',
  },
  infrared: {
    id: 'infrared',
    evidence: 'infrared',
    title: '红外窗口',
    task: '做一次红外观测',
    places: {
      'j14-2': '巨环的冰卫星背对行星的一面挡住了恒星的光',
      'r3-1': '无光没有恒星，红外的背景最干净',
      'm7-3': '晨昏的外侧岩石世界背对恒星的一面又冷又暗',
    },
    text: '{where}，从那里能拍到 K-41 一带的红外图像。',
    revealAfter: 2,
    found: '途中，AI 算出{where}，是观测 K-41 的红外窗口。新的线索：红外窗口。',
  },
};

export const LEAD_IDS: readonly LeadId[] = ['ruins', 'signal', 'probe', 'pulsar', 'infrared'];

/** 一条线索在某个天体上时的文字。 */
export function leadText(id: LeadId, body: string | null, which: 'text' | 'found' = 'text'): string {
  const def = LEADS[id];
  const template = (which === 'found' ? def.found : undefined) ?? def.text;
  return template.replace('{where}', body ? (def.places[body] ?? '') : '');
}
