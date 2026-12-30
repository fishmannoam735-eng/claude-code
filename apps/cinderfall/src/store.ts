import type { View } from './player';

// What is kept on this device: the save, and how the player likes things.
// A browser may refuse to keep anything (private windows, some frames): the
// game then plays on without.

export const store = {
  get(key: string): string | null {
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  },
  /** False if the browser would not keep it. */
  set(key: string, value: string): boolean {
    try {
      localStorage.setItem(key, value);
      return true;
    } catch {
      return false;
    }
  },
  drop(key: string) {
    try {
      localStorage.removeItem(key);
    } catch {
      // Nothing kept, nothing to drop.
    }
  },
  json<T>(key: string): Partial<T> {
    try {
      const v: unknown = JSON.parse(this.get(key) ?? '{}');
      return v && typeof v === 'object' && !Array.isArray(v) ? (v as Partial<T>) : {};
    } catch {
      return {};
    }
  },
};

export const keptView = () => store.json<View>('hr.view3');

/** Loudness and look speed run 0 to 100; 80 (loudness) and 50 (look) are as the game was made. */
export interface Options {
  effects: number;
  air: number;
  music: number;
  look: number;
  flip: boolean;
  shake: boolean;
  fps: boolean;
}
export const OPTIONS: Options = { effects: 80, air: 80, music: 80, look: 50, flip: false, shake: true, fps: false };

export function readOptions(): Options {
  const kept = store.json<Options>('hr.options');
  const o = { ...OPTIONS };
  for (const k of ['effects', 'air', 'music', 'look'] as const) {
    const v = kept[k];
    if (typeof v === 'number' && Number.isFinite(v)) o[k] = Math.max(0, Math.min(100, v));
  }
  for (const k of ['flip', 'shake', 'fps'] as const) if (typeof kept[k] === 'boolean') o[k] = kept[k];
  return o;
}
export const writeOptions = (o: Options) => store.set('hr.options', JSON.stringify(o));

/** A loudness bar's place as a gain. */
export const loudness = (v: number) => (v / 80) ** 1.6;
/** The look speed bar's place as a multiple: a third at the left, three times at the right. */
export const lookSpeed = (v: number) => 3 ** ((v - 50) / 50);
