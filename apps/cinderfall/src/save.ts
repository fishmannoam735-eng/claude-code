import { GIFTS, MOST, unproven, type Growth } from './growth';
import { store } from './store';

// The save: one, on this device, written by itself as he goes. He always
// comes back at the last fire he rested at, with the enemies at their posts.

const KEY = 'hr.save';

export interface Save {
  v: 1;
  embers: number;
  lost: { x: number; z: number; count: number } | null;
  /** The bonfires that burn, in their order. */
  lit: boolean[];
  /** The one he last rested at, or -1: where he first woke. */
  fire: number;
  growth: Growth;
  /** Nightshade is dead. */
  won: boolean;
}

const whole = (v: unknown, most = 1e9) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.min(most, Math.floor(v))) : 0);

/** The save, or null if there is none (or it cannot be read). */
export function readSave(): Save | null {
  const s = store.json<Save>(KEY);
  if (s.v !== 1) return null;
  const growth = unproven();
  for (const { key } of GIFTS) growth[key] = whole(s.growth?.[key], MOST);
  const l = s.lost;
  return {
    v: 1,
    embers: whole(s.embers),
    lost: l && Number.isFinite(l.x) && Number.isFinite(l.z) && whole(l.count) > 0 ? { x: l.x, z: l.z, count: whole(l.count) } : null,
    lit: Array.isArray(s.lit) ? s.lit.map((b) => b === true) : [],
    fire: Number.isInteger(s.fire) ? s.fire! : -1,
    growth,
    won: s.won === true,
  };
}

let written = '';
/** False if the browser keeps nothing. */
export function writeSave(s: Save): boolean {
  const text = JSON.stringify(s);
  if (text === written) return true;
  if (!store.set(KEY, text)) return false;
  written = text;
  return true;
}

export const dropSave = () => store.drop(KEY);
