/**
 * 证据的样子：读数一样，画出来就一样，与真相无关。
 * 这里只有数据的形状和可核查的事实，没有解释。哪种真相会留下哪种读数，在 truths.ts。
 */

/** 旧信号的功率曲线。横轴是整段记录，取 0 到 1。 */
export interface SignalShape {
  /** 起始和中断前的载波强度。 */
  from: number;
  to: number;
  /** 大于 1 时强度先慢后快地爬升。 */
  curve: number;
}

/** 两种读数：末段功率攀升，或者没有。 */
export const SIGNAL_SHAPES: Record<'yes' | 'no', SignalShape> = {
  yes: { from: 0.25, to: 1, curve: 2 },
  no: { from: 0.62, to: 0.55, curve: 1 },
};

/** 两种读数共有的部分：周期起伏，在同一处中断。 */
export const SIGNAL_COMMON = { pulse: 0.3, cycles: 6, cutAt: 0.72 };

/** 末段平均功率是首段的几倍。量得出来时写进事实，带一点每局不同的出入。 */
export const SIGNAL_RATIO: Record<'yes' | 'no', [number, number]> = {
  yes: [3.6, 4.4],
  no: [0.86, 0.94],
};

/** 所有局共有的旧信号事实。 */
export const SIGNAL_FACTS: readonly string[] = ['来源：K-41 方向。', '记录跨度四百年，然后中断。'];

export const SIGNAL_TEXT = {
  ratio: '末段的平均功率是首段的 {x} 倍。',
  noisy: '噪声太大，量不出功率的变化。',
};

/** 红外图里那个点源的亮度和大小。点源在尘埃盘之外的暗角里，每局的角度不同。 */
export const INFRARED_SOURCE = { brightness: 0.55, width: 0.08, radius: 1.1 };

export const INFRARED_TEXT = {
  coarse: ['AI 只带回一张低分辨率的图，没有读数。'],
  yes: ['视场内有 1 个致密点源，比背景高 0.4 开，角径不可分辨。'],
  no: ['视场内没有点源。'],
  common: ['尘埃盘内缘 0.9 天文单位。十字是恒星的位置，它的光已扣除。'],
};

export const RUINS_TEXT = {
  coarse: ['AI 的无人机只拍到一张模糊的外观，没有读数。'],
  /** {x} 换成破裂舱段的比例。 */
  yes: ['{x} 的舱段破裂，残骸散布在原来的轨道上。', '无活动，无应答。'],
  no: ['{x} 的舱段破裂。舱门闭锁，系统处于待机。', '无活动，无应答。'],
};

/**
 * 探测器是高速掠过：它刹不住车，几小时就穿过整个星系，带不回可用的影像。
 * 所以它的证据只有一条：它到了没有；没到的话，是在哪里没了声音。{x} 会换成距离。
 */
export const PROBE_FACTS = {
  rate: '录事：按工程估计，这样的航程上每四艘探测器约有一艘因故障失联。',
  arrived: '掠过 K-41。呼叫无应答。探测器未受任何干预。相对速度太高，没有可用的影像。',
  lost: '在距 K-41 {x} 光年处停止回传。此前的遥测一切正常。',
};

/** 干扰项：脉冲星。清晰度不够时只有前一组。 */
export const PULSAR_FACTS = {
  base: ['周期 6.2 毫秒，仍在持续。'] as readonly string[],
  natural: ['周期稳定到十三位小数，并以恒定的速率变长。宽频，无调制。', '录事：与一颗自转减速的中子星相符，是自然天体。'] as readonly string[],
};
