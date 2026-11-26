/**
 * 验收线：用模拟玩家（scripts/bot.ts）打一批对局，检查推理的节奏和压力落在 SLICE 第 9 节定的范围里。
 * 改了 balance.ts 里的数值，这里没过，就先跑 npm run sim 看是哪一条、差多少。
 */
import { describe, expect, it } from 'vitest';
import { POLICIES, acceptance, batch } from '../scripts/bot';
import type { Outcome } from '../scripts/bot';

describe('验收线', () => {
  const results = new Map<string, Outcome[]>();
  for (const p of POLICIES) results.set(p.name, batch(p, 100));
  for (const [what, ok, value] of acceptance(results)) {
    it(`${what}（实际：${value}）`, () => {
      expect(ok).toBe(true);
    });
  }
});
