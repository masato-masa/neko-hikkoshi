import { ALL_LEVELS } from '../levels.ts';

// v2: 面を作り直した（2026-11-29）ので、v1 の記録は引き継がない（面番号が同じでも中身が別物のため）。
const KEY = 'nekohikkoshi:v2';
const TIPS_KEY = 'nekohikkoshi:tips:v2';
type Rec = { stars: 1 | 2 | 3; pushes: number };

/** 保存できない環境（プライベートモードなど）でも落ちないように、メモリへ逃がす。 */
const mem = new Map<string, string>();
const kv = {
  get(k: string): string | null {
    try {
      return window.localStorage.getItem(k);
    } catch {
      return mem.get(k) ?? null;
    }
  },
  set(k: string, v: string): void {
    try {
      window.localStorage.setItem(k, v);
    } catch {
      mem.set(k, v);
    }
  },
  del(k: string): void {
    try {
      window.localStorage.removeItem(k);
    } catch {
      mem.delete(k);
    }
  },
};

export class Progress {
  private data: Record<string, Rec> = {};
  constructor() {
    kv.del('nekohikkoshi:v1');
    try {
      const raw = kv.get(KEY);
      const p = raw ? (JSON.parse(raw) as Record<string, Rec>) : {};
      if (p && typeof p === 'object') this.data = p;
    } catch {
      this.data = {};
    }
  }
  private save(): void {
    kv.set(KEY, JSON.stringify(this.data));
  }
  stars(id: string): 0 | 1 | 2 | 3 {
    return this.data[id]?.stars ?? 0;
  }
  best(id: string): number | null {
    return this.data[id]?.pushes ?? null;
  }
  isCleared(id: string): boolean {
    return this.stars(id) > 0;
  }
  isUnlocked(id: string): boolean {
    const i = ALL_LEVELS.findIndex((l) => l.id === id);
    if (i < 0) return false;
    return i === 0 || this.isCleared(ALL_LEVELS[i - 1]!.id);
  }
  record(id: string, stars: 1 | 2 | 3, pushes: number): void {
    const p = this.data[id];
    this.data[id] = { stars: p && p.stars > stars ? p.stars : stars, pushes: p && p.pushes < pushes ? p.pushes : pushes };
    this.save();
  }
  total(): number {
    return ALL_LEVELS.reduce((n, l) => n + this.stars(l.id), 0);
  }
  worldStars(ids: string[]): number {
    return ids.reduce((n, id) => n + this.stars(id), 0);
  }
  firstUncleared(): string {
    return (ALL_LEVELS.find((l) => !this.isCleared(l.id)) ?? ALL_LEVELS[ALL_LEVELS.length - 1]!).id;
  }
  unlockAll(): void {
    for (const l of ALL_LEVELS) if (!this.isCleared(l.id)) this.record(l.id, 1, l.par + 9);
  }
  clear(): void {
    this.data = {};
    kv.del(KEY);
    kv.del(TIPS_KEY);
  }
}

export const settings = {
  sfx(): boolean {
    return kv.get('nekohikkoshi:sfx') !== '0';
  },
  setSfx(v: boolean): void {
    kv.set('nekohikkoshi:sfx', v ? '1' : '0');
  },
  /** 画面の十字ボタン（既定は出さない） */
  dpad(): boolean {
    return kv.get('nekohikkoshi:dpad') === '1';
  },
  setDpad(v: boolean): void {
    kv.set('nekohikkoshi:dpad', v ? '1' : '0');
  },
};

/** 面ごとの最初のひとこと（出したら覚えて、2 回目からは出さない）。 */
export const tips = {
  seen(id: string): boolean {
    return (kv.get(TIPS_KEY) ?? '').split(',').includes(id);
  },
  mark(id: string): void {
    const cur = (kv.get(TIPS_KEY) ?? '').split(',').filter(Boolean);
    if (!cur.includes(id)) kv.set(TIPS_KEY, [...cur, id].join(','));
  },
};
