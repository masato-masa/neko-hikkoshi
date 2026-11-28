// 効果音は WebAudio で合成する（音声ファイルを持たない）。URL に ?mute を付けると鳴らさない。
import { settings } from './storage.ts';

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
const forceMute = typeof location !== 'undefined' && new URLSearchParams(location.search).has('mute');
let on = !forceMute && settings.sfx();

export const isOn = (): boolean => on;
export function setOn(v: boolean): void {
  on = v && !forceMute;
  settings.setSfx(v);
}

function audio(): AudioContext | null {
  if (!on) return null;
  try {
    if (!ctx) {
      ctx = new AudioContext();
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -16;
      comp.knee.value = 20;
      comp.ratio.value = 6;
      comp.attack.value = 0.003;
      comp.release.value = 0.15;
      master = ctx.createGain();
      master.gain.value = 0.85;
      master.connect(comp).connect(ctx.destination);
    }
    if (ctx.state === 'suspended') void ctx.resume();
    return ctx;
  } catch {
    return null;
  }
}

const last: Record<string, number> = {};
const gate = (k: string, ms: number): boolean => {
  const n = performance.now();
  if (n - (last[k] ?? -1e9) < ms) return false;
  last[k] = n;
  return true;
};

function tone(freq: number, dur: number, type: OscillatorType, vol: number, at = 0, slideTo?: number, lp = 0): void {
  const c = audio();
  if (!c || !master) return;
  const t0 = c.currentTime + at;
  const o = c.createOscillator();
  const g = c.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t0);
  if (slideTo) o.frequency.exponentialRampToValueAtTime(Math.max(30, slideTo), t0 + dur);
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(vol, t0 + 0.008);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  if (lp) {
    const f = c.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = lp;
    o.connect(f).connect(g);
  } else o.connect(g);
  g.connect(master);
  o.start(t0);
  o.stop(t0 + dur + 0.03);
}

const buzz = (ms: number | number[]): void => {
  try {
    navigator.vibrate?.(ms);
  } catch {
    /* 無視 */
  }
};

/** 短いノイズ（足音・こすれる音） */
function tick(dur: number, vol: number, hp: number, lp: number): void {
  const c = audio();
  if (!c || !master) return;
  const t0 = c.currentTime;
  const len = Math.max(1, Math.floor(c.sampleRate * dur));
  const buf = c.createBuffer(1, len, c.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const src = c.createBufferSource();
  src.buffer = buf;
  const f1 = c.createBiquadFilter();
  f1.type = 'highpass';
  f1.frequency.value = hp;
  const f2 = c.createBiquadFilter();
  f2.type = 'lowpass';
  f2.frequency.value = lp;
  const g = c.createGain();
  g.gain.setValueAtTime(vol, t0);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  src.connect(f1).connect(f2).connect(g).connect(master);
  src.start(t0);
}

let footAlt = 0;

export const sfx = {
  /** 足音（ぽふ）。左右で少し高さを変える */
  step(): void {
    if (!gate('step', 50)) return;
    footAlt ^= 1;
    tick(0.035, 0.12, footAlt ? 1500 : 1100, footAlt ? 4200 : 3400);
    tone(footAlt ? 260 : 230, 0.05, 'sine', 0.04, 0, 160, 600);
  },
  /** 箱を押す（ずっ・ごつ） */
  push(): void {
    if (!gate('push', 60)) return;
    tick(0.12, 0.1, 300, 1600);
    tone(120, 0.12, 'triangle', 0.13, 0, 80, 500);
    buzz(10);
  },
  /** 目印にはまった（ぽん） */
  land(): void {
    tone(523.25, 0.16, 'triangle', 0.12, 0, 0, 3200);
    tone(783.99, 0.22, 'triangle', 0.1, 0.07, 0, 3400);
    tone(1567.98, 0.18, 'sine', 0.03, 0.1);
    buzz([12, 30, 16]);
  },
  /** 動けない（壁・動かせない箱） */
  nope(): void {
    if (gate('nope', 120)) tone(170, 0.09, 'triangle', 0.09, 0, 130, 700);
    buzz(5);
  },
  undo(): void {
    if (gate('undo', 60)) tone(420, 0.08, 'sine', 0.07, 0, 300);
  },
  /** 詰んだかも（そっと） */
  warn(): void {
    if (!gate('warn', 600)) return;
    tone(330, 0.2, 'sine', 0.06, 0, 240, 900);
    tone(247, 0.26, 'sine', 0.05, 0.12, 190, 900);
  },
  clear(): void {
    [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => {
      tone(f, 0.34, 'triangle', 0.11, i * 0.1, 0, 3400);
      tone(f * 2, 0.2, 'sine', 0.03, i * 0.1 + 0.02);
    });
    tone(1318.5, 0.6, 'sine', 0.05, 0.42);
    buzz(60);
  },
};
