/**
 * 真相表。每一局选定其中一个，它决定所有证据，也决定每个决定的后果。
 *
 * 四类证据各量一个特征。每个特征上，有一种真相“两样都可能”，这一局是哪样由种子定。
 * 所以任何一次读数都和两种真相相容：单凭一类证据下不了结论，至少要两类交叉。
 * 玩家看到的数据只取决于读数，不取决于真相；揭晓时才说出每一条在这种真相下是怎么来的。
 * 文字是人写的：录事的口吻，只陈述可核查的事实。
 */

export type TruthId = 'dream' | 'hunter' | 'blackball';
export type ResponseId = 'covenant' | 'silence' | 'ban';

export const TRUTH_IDS: readonly TruthId[] = ['dream', 'hunter', 'blackball'];
export const RESPONSE_IDS: readonly ResponseId[] = ['covenant', 'silence', 'ban'];

/** 四类证据各量的那个特征。 */
export type Feature = 'signal' | 'infrared' | 'ruins' | 'probe';
export const FEATURE_IDS: readonly Feature[] = ['signal', 'infrared', 'ruins', 'probe'];

/** 一种真相在一个特征上：一定有，一定没有，或者两样都可能（每局由种子定）。 */
export type Expect = 'yes' | 'no' | 'either';

/** 特征的名字和两种读数的说法，用在揭晓和试玩汇总里。 */
export const FEATURES: Record<Feature, { name: string; yes: string; no: string }> = {
  signal: { name: '旧信号末段的功率', yes: '旧信号末段的功率攀升', no: '旧信号末段的功率没有攀升' },
  infrared: { name: '红外里的致密点源', yes: '红外里有一个又暗又冷的致密点源', no: '红外里没有点源' },
  ruins: { name: '人造结构', yes: '那处人造结构被毁', no: '那处人造结构完好' },
  probe: { name: '探测器', yes: '探测器总在同一个距离上失联', no: '探测器能够掠过 K-41' },
};

export interface TruthDef {
  id: TruthId;
  name: string;
  /** 一句话，用在结局和日志里。 */
  summary: string;
  /**
   * 推理时看的那段描述：如果是这样，世界会是什么样子。
   * 它要写得足够具体，让每一条读数和它对不对得上，玩家自己判断得出来；
   * “两样都可能”的地方要写出来，否则玩家会觉得被骗。
   */
  story: string;
  /** 命运三个驱动的权重。规格：SLICE 第 3 节。 */
  weights: { time: number; conspicuity: number; delegation: number };
  /** 对的回应。 */
  response: ResponseId;
  /** 错的回应里，在这种真相下不造成损失的那些。 */
  harmless: readonly ResponseId[];
  /** 四个特征上这种真相的表现。 */
  features: Record<Feature, Expect>;
  /** 揭晓时，每条读数在这种真相下是怎么来的。只写这种真相下可能出现的读数。 */
  reveal: Record<Feature, { yes?: string; no?: string }>;
}

export const TRUTHS: Record<TruthId, TruthDef> = {
  dream: {
    id: 'dream',
    name: '入梦',
    summary: '它们都转向了内部的虚拟世界，还活着，只是不再关心外面。',
    story:
      '它们把自己搬进了一个计算出来的世界。那台机器还在运转，又暗又冷。它们不再向外发声；留在外面的东西都收拾好、关上了门。它们也不愿被打扰：靠近的东西，有时会被它们关掉，不伤害，也不回答。',
    weights: { time: 0.35, conspicuity: 0, delegation: 0.65 },
    response: 'covenant',
    harmless: ['ban'],
    features: { signal: 'no', infrared: 'yes', ruins: 'no', probe: 'either' },
    reveal: {
      signal: { no: '旧信号没有变强：它们把能量挪向了里面，最后关掉了发射机。' },
      infrared: { yes: '红外里那个又暗又冷的点源，就是它们搬进去的世界。它还在运转。' },
      ruins: { no: '那处结构完好。对接口的指示灯还亮着“请稍候”，已经亮了四万年。' },
      probe: {
        yes: '探测器在同一个距离上没了声音：那是它们设下的一道“请勿打扰”，把靠近的东西关掉，不伤害，也不回答。',
        no: '探测器掠过 K-41，没有人理会它。',
      },
    },
  },

  hunter: {
    id: 'hunter',
    name: '猎手',
    summary: '有东西让暴露自己的文明闭嘴。',
    story:
      '外面有东西，让暴露自己的文明闭嘴。它们一直很响，或者越来越响，直到被打断。留在外面的东西都被打掉了，靠近那里的也会。也许有幸存者躲了起来，又暗又冷，再不出声。',
    weights: { time: 0.1, conspicuity: 0.9, delegation: 0 },
    response: 'silence',
    harmless: ['ban'],
    features: { signal: 'either', infrared: 'either', ruins: 'yes', probe: 'yes' },
    reveal: {
      signal: { yes: '它们越来越响，最响的时候被打断了。', no: '它们一直很响，直到被打断。' },
      infrared: { yes: '红外里那个又暗又冷的点源，是躲起来的幸存者。它们再没出过声。', no: '红外里什么也没有：没有人活下来。' },
      ruins: { yes: '那处结构被外力击碎。所有断口朝着同一个方向，熔痕一样深：对方只用了一击。' },
      probe: { yes: '每一艘探测器都在离 K-41 同一个距离上被掐断。' },
    },
  },

  blackball: {
    id: 'blackball',
    name: '黑球',
    summary: '有一项发现，每个文明走到那一步都会做，做了就毁灭。',
    story:
      '有一项实验，每个文明走到那一步都会做，一档一档往上加，做了就毁灭。它们用的能量越来越多，然后一切停了。做过这项实验的地方都烧光了，什么也没剩下；没做过的地方原样留着，只是再也没有人回来。',
    weights: { time: 0.8, conspicuity: 0.2, delegation: 0 },
    response: 'ban',
    harmless: ['silence'],
    features: { signal: 'yes', infrared: 'no', ruins: 'either', probe: 'no' },
    reveal: {
      signal: { yes: '末段的功率一帧比一帧高：它们在把一项实验一档一档往上加。' },
      infrared: { no: '红外里什么也没有：内侧烧干净了。' },
      ruins: {
        yes: '那处结构也做了同一项实验。最后一份日志的最后一行是：“能量再提高一档。”',
        no: '那处结构离 K-41 太远，躲过了那一次。它的日志停在 K-41 传来最后一句“能量再提高一档”的那天。',
      },
      probe: { no: '探测器掠过 K-41，那里已经没有人了。' },
    },
  },
};

export interface ResponseDef {
  id: ResponseId;
  name: string;
  text: string;
}

/** 规格：SLICE 第 7 节。 */
export const RESPONSES: Record<ResponseId, ResponseDef> = {
  covenant: { id: 'covenant', name: '立约', text: '向内必须是清醒的选择，文明永远保留一支向外的力量。' },
  silence: { id: 'silence', name: '静默', text: '永久静默，拆除一切显眼的设施。' },
  ban: { id: 'ban', name: '封禁', text: '永久封禁那一条研究路线。' },
};

/** 在这种真相下，这个特征的读数可能是什么。 */
export function possible(truth: TruthId, feature: Feature): readonly boolean[] {
  const e = TRUTHS[truth].features[feature];
  return e === 'either' ? [true, false] : [e === 'yes'];
}
