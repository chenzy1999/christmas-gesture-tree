// One Euro 低通滤波：低速时强平滑去抖，快速移动时自动抬高截止频率降低延迟。
// 用于「手掌左右移 → 旋转」的输入平滑，配合死区避免静止时的微小漂移。
import { ONE_EURO } from './config.js';

function alpha(cutoff, dt) {
  const tau = 1 / (2 * Math.PI * cutoff);
  return 1 / (1 + tau / dt);
}

class LowPass {
  constructor() { this.y = null; }
  filter(x, a) { this.y = this.y === null ? x : a * x + (1 - a) * this.y; return this.y; }
  reset() { this.y = null; }
}

export class OneEuro {
  constructor(minCutoff = ONE_EURO.minCutoff, beta = ONE_EURO.beta, dCutoff = ONE_EURO.dCutoff) {
    this.minCutoff = minCutoff; this.beta = beta; this.dCutoff = dCutoff;
    this.x = new LowPass(); this.dx = new LowPass(); this.prev = null;
  }
  filter(value, dt) {
    const d = Math.max(dt, 1 / 120);
    const dv = this.prev === null ? 0 : (value - this.prev) / d;
    const edv = this.dx.filter(dv, alpha(this.dCutoff, d));
    const cutoff = this.minCutoff + this.beta * Math.abs(edv);
    this.prev = value;
    return this.x.filter(value, alpha(cutoff, d));
  }
  reset() { this.x.reset(); this.dx.reset(); this.prev = null; }
}

/** 死区：|x| 小于 d 归零，超出后线性重映射，避免 0 附近跳变 */
export function deadZone(x, d) {
  if (Math.abs(x) <= d) return 0;
  return Math.sign(x) * (Math.abs(x) - d) / (1 - d);
}
