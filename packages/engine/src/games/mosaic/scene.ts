import type { Rng } from '../../rng.js';
import type { Difficulty } from '../../types.js';
import { clueOf } from './line.js';
import { PICTURES, type Motion, type Picture } from './pictures.js';
import { logicSolve } from './solver.js';

/**
 * Endless Mosaic boards. Each board is a scene made fresh from its seed: one
 * or more of the hand-drawn characters (which keep their own animations) set
 * down in a generated landscape that comes to life too: a meadow with a
 * pulsing sun and drifting clouds, a starry night, the seaside, the deep sea,
 * or a snowy hill. Characters stand on the ground, float on the water, fly in
 * the sky or swim, each where it belongs.
 *
 * A composed board isn't automatically solvable by logic alone, so the scene
 * then mends itself: while row-and-column logic stalls it adds a sparkle to
 * the sky (or a flower-filled gap to the ground) in a line that's stuck,
 * picking the one that helps most, until the whole board is reached by logic.
 * That keeps the promise that no board ever needs a guess.
 */

export type Theme = 'meadow' | 'night' | 'sea' | 'deep' | 'snow';
type Place = 'ground' | 'water' | 'sky' | 'swim';

/** Where each character lives; `sink` lowers it into the ground or water by that many rows. */
const HOME: Record<string, { place: Place; themes: Theme[]; sink?: number }> = {
  heart: { place: 'sky', themes: ['meadow', 'night', 'snow'] },
  catface: { place: 'ground', themes: ['meadow', 'night', 'snow'] },
  fish: { place: 'swim', themes: ['deep'] },
  mushroom: { place: 'ground', themes: ['meadow', 'night'], sink: 1 },
  sailboat: { place: 'water', themes: ['sea'], sink: 1 },
  duck: { place: 'water', themes: ['sea'], sink: 1 },
  flower: { place: 'ground', themes: ['meadow'] },
  ghost: { place: 'sky', themes: ['night'] },
  cat: { place: 'ground', themes: ['meadow', 'night'] },
  bird: { place: 'sky', themes: ['meadow', 'sea'] },
  rocket: { place: 'ground', themes: ['night', 'meadow'] },
  snail: { place: 'ground', themes: ['meadow'] },
  tree: { place: 'ground', themes: ['meadow'] },
  teapot: { place: 'ground', themes: ['meadow'] },
  bunny: { place: 'ground', themes: ['meadow', 'night', 'snow'] },
  whale: { place: 'water', themes: ['sea'], sink: 2 },
  owl: { place: 'ground', themes: ['night', 'snow'] },
  butterfly: { place: 'sky', themes: ['meadow'] },
  crab: { place: 'ground', themes: ['deep'] },
  dog: { place: 'ground', themes: ['meadow', 'snow'] },
  frog: { place: 'ground', themes: ['meadow', 'night'] },
  car: { place: 'ground', themes: ['meadow'] },
  penguin: { place: 'ground', themes: ['snow'] },
  octopus: { place: 'swim', themes: ['deep'] },
};

export const homeOf = (id: string) => HOME[id];

/** Board side for each difficulty. */
export const BOARD: Record<Difficulty, number> = { easy: 12, normal: 15, hard: 20 };

/** A character set down on the board: its top-left corner (may be off the board where the art is blank). */
export interface Placed { pic: Picture; x: number; y: number; mirror: boolean }

export interface Composition {
  theme: Theme;
  /** The landscape: a picture the size of the board, with its own moving parts. */
  scene: Picture;
  heroes: Placed[];
  /** What happens when it comes to life. */
  alive: string;
  solution: number[];
  /** Sparkles and gaps the scene added so logic alone reaches the answer. */
  mended: number;
}

const isUpper = (ch: string) => ch >= 'A' && ch <= 'Z';
const artOf = (p: Picture, mirror: boolean): string[] => (mirror ? p.art.map((r) => [...r].reverse().join('')) : p.art);

/** The scene's letters: colours per theme, the shapes of decorations, and how parts move. */
const INK: Record<Theme, Record<string, string>> = {
  meadow: { G: '#6DB85A', E: '#8A6A43', H: '#5FA94E', S: '#F6C744', r: '#F9D976', C: '#FFFFFF', A: '#FFFFFF', I: '#FFFFFF', P: '#3F8A4A', J: '#3F8A4A', B: '#7A5230', f: '#F28CB8', y: '#F6C744', h: '#FFFFFF', X: '#F6B93B' },
  night: { G: '#3E6B4A', E: '#4E3F36', H: '#365E41', M: '#F6E7A8', T: '#FFE27A', t: '#FFF6C9', P: '#2F5A3C', J: '#2F5A3C', B: '#5A3F2A', f: '#C7A6E8', y: '#FFE27A', h: '#C7A6E8', X: '#FFE27A' },
  sea: { W: '#2A8C8F', V: '#6CCBC6', S: '#F6C744', r: '#F9D976', C: '#FFFFFF', A: '#FFFFFF', I: '#FFFFFF', h: '#FFFFFF', X: '#F6B93B' },
  deep: { D: '#E9D19B', R: '#8C8F98', K: '#4FA36B', L: '#3D8C5C', N: '#5DB47A', o: '#FFFFFF', h: '#FFFFFF', X: '#BFE9FF' },
  snow: { Q: '#FFFFFF', H: '#F2F7FC', S: '#F6C744', r: '#F9D976', C: '#FFFFFF', A: '#FFFFFF', P: '#2F7A57', J: '#2F7A57', B: '#6E4A2E', q: '#FFFFFF', h: '#BFDDF2', X: '#FFFFFF' },
};
const BG: Record<Theme, string> = { meadow: '#CFE9F5', night: '#24304F', sea: '#CDEAF6', deep: '#2F7DA8', snow: '#CFE0EE' };
const SHAPE: Record<Theme, Record<string, 'round' | 'star'>> = {
  meadow: { r: 'star', f: 'round', y: 'round', h: 'round', X: 'star' },
  night: { t: 'star', T: 'star', X: 'star', f: 'round', y: 'round', h: 'round' },
  sea: { r: 'star', h: 'round', X: 'star' },
  deep: { o: 'round', h: 'round', X: 'round' },
  snow: { r: 'star', q: 'star', h: 'round', X: 'star' },
};
const BAND: Record<Theme, (n: number) => number> = {
  meadow: (n) => Math.max(2, Math.round(n * 0.14)),
  night: (n) => Math.max(2, Math.round(n * 0.14)),
  snow: (n) => Math.max(2, Math.round(n * 0.14)),
  sea: (n) => Math.max(3, Math.round(n * 0.2)),
  deep: (n) => Math.max(2, Math.round(n * 0.12)),
};

const pick = <T,>(rng: Rng, list: readonly T[]): T => list[rng.int(list.length)]!;

/** Joins what each character does: "The cat wags its tail, and the robin flies away". */
function aliveOf(heroes: Placed[]): string {
  const lines = heroes.map((h, k) => (k ? h.pic.alive.replace(/^The /, 'the ') : h.pic.alive));
  return lines.length === 1 ? lines[0]! : `${lines.slice(0, -1).join(', ')} and ${lines[lines.length - 1]}`;
}

/** Composes one board, or null when the characters didn't fit this time. */
export function compose(difficulty: Difficulty, rng: Rng): Composition | null {
  const n = BOARD[difficulty];
  // A 20x20 board has room for a company: half the time its lead is a smaller character, so friends fit beside it.
  const pool = difficulty === 'hard' && rng.next() < 0.5 ? PICTURES.normal : PICTURES[difficulty];
  const primary = pick(rng, pool);
  const theme = pick(rng, HOME[primary.id]!.themes);
  const top = n - BAND[theme](n); // the first row of ground or water
  const grid: string[] = new Array<string>(n * n).fill('.');
  /** Squares near a character: nothing else may go there. */
  const near = new Uint8Array(n * n);
  /** Squares a character draws on (puzzle squares and decorations). */
  const hero = new Uint8Array(n * n);
  const heroes: Placed[] = [];

  const at = (x: number, y: number) => y * n + x;
  const inside = (x: number, y: number) => x >= 0 && y >= 0 && x < n && y < n;

  function place(pic: Picture): boolean {
    const home = HOME[pic.id]!;
    const mirror = rng.next() < 0.5;
    const art = artOf(pic, mirror);
    const cells: { x: number; y: number; up: boolean }[] = [];
    art.forEach((row, y) => [...row].forEach((ch, x) => { if (ch !== '.') cells.push({ x, y, up: isUpper(ch) }); }));
    const minX = Math.min(...cells.map((c) => c.x)), maxX = Math.max(...cells.map((c) => c.x));
    const minY = Math.min(...cells.map((c) => c.y)), maxY = Math.max(...cells.map((c) => c.y));
    const lastUp = Math.max(...cells.filter((c) => c.up).map((c) => c.y));
    let y0: number, y1: number;
    if (home.place === 'ground' || home.place === 'water') { y0 = y1 = top - 1 - lastUp + (home.sink ?? 0); }
    else if (home.place === 'sky') { y0 = -minY; y1 = top - 2 - maxY; }
    else { y0 = -minY; y1 = top - 1 - maxY; }
    if (y1 < y0 || y0 + minY < 0) return false;
    const x0 = -minX, x1 = n - 1 - maxX;
    if (x1 < x0) return false;
    for (let tries = 0; tries < 24; tries++) {
      // The lead often stands to one side, leaving room for the scene (and friends).
      const edge = !heroes.length && tries < 4 && rng.next() < 0.6;
      const x = edge ? (rng.next() < 0.5 ? x0 : x1) : x0 + rng.int(x1 - x0 + 1), y = y0 + rng.int(y1 - y0 + 1);
      if (y + maxY >= n) continue;
      if (cells.some((c) => near[at(x + c.x, y + c.y)])) continue;
      for (const c of cells) {
        hero[at(x + c.x, y + c.y)] = 1;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
          if (inside(x + c.x + dx, y + c.y + dy)) near[at(x + c.x + dx, y + c.y + dy)] = 1;
        }
      }
      heroes.push({ pic, x, y, mirror });
      return true;
    }
    return false;
  }

  if (!place(primary)) return null;
  // Company: on bigger boards there's often room for a friend or two from the same world.
  const friends = rng.shuffle(Object.keys(HOME).filter((id) => id !== primary.id && HOME[id]!.themes.includes(theme)));
  const all = [...PICTURES.easy, ...PICTURES.normal, ...PICTURES.hard];
  let room = difficulty === 'hard' ? 2 : 1;
  for (const id of friends) {
    if (!room) break;
    if (place(all.find((p) => p.id === id)!)) room--;
  }

  // The ground or water.
  for (let y = top; y < n; y++) for (let x = 0; x < n; x++) {
    grid[at(x, y)] = theme === 'sea' ? (y === top ? 'V' : 'W') : theme === 'deep' ? 'D' : theme === 'snow' ? 'Q' : y === top ? 'G' : 'E';
  }

  const parts: Record<string, string> = {};
  const motion: Motion[] = [];
  /** Is the stamp free: inside the sky, away from characters and other things? */
  const fits = (sx: number, sy: number, stamp: string[], gap = 1) => stamp.every((row, dy) => [...row].every((ch, dx) => {
    if (ch === '.') return true;
    const x = sx + dx, y = sy + dy;
    if (!inside(x, y) || y >= top || near[at(x, y)]) return false;
    for (let ey = -gap; ey <= gap; ey++) for (let ex = -gap; ex <= gap; ex++) {
      if (inside(x + ex, y + ey) && y + ey < top && grid[at(x + ex, y + ey)] !== '.') return false;
    }
    return true;
  }));
  const stamp = (sx: number, sy: number, s: string[]) => s.forEach((row, dy) => [...row].forEach((ch, dx) => { if (ch !== '.') grid[at(sx + dx, sy + dy)] = ch; }));
  /** Tries to put a stamp somewhere in rows y0..y1; returns where, or null. */
  const drop = (s: string[], y0: number, y1: number, tries = 30): [number, number] | null => {
    for (let k = 0; k < tries; k++) {
      const x = rng.int(n - s[0]!.length + 1), y = y0 + rng.int(Math.max(1, y1 - y0 + 1));
      if (fits(x, y, s)) { stamp(x, y, s); return [x, y]; }
    }
    return null;
  };
  /** Decorations on empty sky squares away from characters. */
  const sprinkle = (ch: string, count: number, y0: number, y1: number) => {
    for (let k = 0, put = 0; k < count * 8 && put < count; k++) {
      const x = rng.int(n), y = y0 + rng.int(Math.max(1, y1 - y0 + 1));
      if (!inside(x, y) || y >= top || hero[at(x, y)] || near[at(x, y)] || grid[at(x, y)] !== '.') continue;
      grid[at(x, y)] = ch; put++;
    }
  };

  const big = n >= 15;
  const day = theme === 'meadow' || theme === 'sea' || (theme === 'snow' && rng.next() < 0.6);
  if (theme === 'night') {
    const moon = ['.MM', 'MM.', 'MM.', '.MM'];
    const m = drop(rng.next() < 0.5 ? moon : moon.map((r) => [...r].reverse().join('')), 0, 2);
    if (m) { parts.moon = 'M'; motion.push({ part: 'moon', kind: 'glow', at: [m[0] + 1.5, m[1] + 2] }); }
  } else if (day) {
    let sun = big ? ['.SS.', 'SSSS', 'SSSS', '.SS.'] : ['.S.', 'SSS', '.S.'];
    let s = drop(sun, 0, 1);
    if (!s) { sun = ['SS', 'SS']; s = drop(sun, 0, 1); }
    if (s) {
      const w = sun[0]!.length;
      for (const [dx, dy] of [[-1, -1], [w, -1], [-1, w], [w, w]] as const) {
        const x = s[0] + dx, y = s[1] + dy;
        if (inside(x, y) && y < top && grid[at(x, y)] === '.' && !hero[at(x, y)]) grid[at(x, y)] = 'r';
      }
      parts.sun = 'S'; parts.rays = 'r';
      motion.push({ part: 'sun', kind: 'glow', at: [s[0] + w / 2, s[1] + w / 2] }, { part: 'rays', kind: 'twinkle' });
    }
  }
  if (theme === 'meadow' || theme === 'sea' || (theme === 'snow' && day)) {
    const shapes = big
      ? [['.CC.', 'CCCC'], ['.CC..', 'CCCCC'], ['..CC..', '.CCCC.', 'CCCCCC'], ['.CCC.', 'CCCCC']]
      : [['.CC.', 'CCCC'], ['.CC', 'CCC'], ['CC.', 'CCC'], ['CCC'], ['CC']];
    const count = theme === 'snow' ? 1 : n >= 20 ? 3 : 2;
    ['C', 'A', 'I'].slice(0, count).forEach((ch, k) => {
      const s = pick(rng, shapes).map((r) => r.replace(/C/g, ch));
      if (drop(s, 0, Math.max(0, Math.floor(top / 2) - 1)) || drop(s.slice(-1), 0, Math.max(0, Math.floor(top / 2) - 1))) {
        parts[`cloud${k}`] = ch;
        motion.push({ part: `cloud${k}`, kind: 'drift', delay: k * 700 });
      }
    });
  }
  if (theme === 'night') {
    for (let k = 0, put = 0; k < 200 && put < Math.round(n * 0.2); k++) {
      const x = rng.int(n), y = rng.int(Math.max(1, top - 3));
      if (fits(x, y, ['T'])) { grid[at(x, y)] = 'T'; put++; }
    }
    sprinkle('t', Math.round(n * 0.4), 0, top - 3);
    parts.stars = 'TtX';
    motion.push({ part: 'stars', kind: 'twinkle' });
  }
  if (theme === 'meadow' || theme === 'night' || theme === 'snow') {
    // A pine or two, standing on the ground where there's room.
    const pine = big ? ['.P.', '.P.', 'PPP', 'PPP', '.B.'] : ['.P.', '.P.', 'PPP', '.B.'];
    ['P', 'J'].slice(0, theme === 'snow' || n >= 20 ? 2 : 1).forEach((ch, k) => {
      if (rng.next() < 0.3) return;
      const s = pine.map((r) => r.replace(/P/g, ch));
      for (let t = 0; t < 20; t++) {
        const x = rng.int(n - 2), y = top - s.length;
        if (fits(x, y, s.slice(0, -1)) && !near[at(x + 1, top - 1)]) {
          stamp(x, y, s);
          parts[`pine${k}`] = ch;
          motion.push({ part: `pine${k}`, kind: 'sway', at: [x + 1.5, top], delay: k * 500 });
          break;
        }
      }
    });
    // Little hills along the ground.
    for (let k = 0, hills = 1 + rng.int(big ? 3 : 2); k < hills; k++) {
      const w = 1 + rng.int(big ? 5 : 3), x = rng.int(n - w + 1);
      const ok = Array.from({ length: w }, (_, i) => x + i).every((cx) => !near[at(cx, top - 1)] && grid[at(cx, top - 1)] === '.' && grid[at(cx, top - 2)] === '.');
      if (ok) stamp(x, top - 1, ['H'.repeat(w)]);
    }
  }
  if (theme === 'meadow' || theme === 'night') {
    sprinkle('f', Math.round(n / 5), top - 1, top - 1);
    sprinkle('y', Math.round(n / 6), top - 1, top - 1);
    parts.flowers = 'fyh';
    motion.push({ part: 'flowers', kind: 'nod' });
  }
  if (theme === 'sea') {
    parts.waves = 'V'; parts.foam = 'h';
    motion.push({ part: 'waves', kind: 'lap' }, { part: 'foam', kind: 'twinkle' });
  }
  if (theme === 'snow') {
    sprinkle('q', Math.round(n * 0.6), 0, top - 1);
    parts.snow = 'q';
    motion.push({ part: 'snow', kind: 'fall' });
  }
  if (theme === 'deep') {
    ['K', 'L', 'N'].slice(0, n >= 20 ? 3 : 2).forEach((ch, k) => {
      const tall = 2 + rng.int(big ? 5 : 4);
      const s = Array.from({ length: tall }, () => ch);
      for (let t = 0; t < 20; t++) {
        const x = rng.int(n), y = top - tall;
        if (fits(x, y, s)) {
          stamp(x, y, s);
          parts[`weed${k}`] = ch;
          motion.push({ part: `weed${k}`, kind: 'sway', at: [x + 0.5, top], delay: k * 450 });
          break;
        }
      }
    });
    for (let k = 0; k < (big ? 3 : 2); k++) {
      const rock = pick(rng, [['RR'], ['.R.', 'RRR'], ['RRR'], ['R'], ['RR', 'RR']]);
      drop(rock, top - rock.length, top - rock.length);
    }
    // Sand ripples along the floor.
    for (let k = 0; k < (big ? 2 : 1); k++) {
      const w = 1 + rng.int(3), x = rng.int(n - w + 1);
      const ok = Array.from({ length: w }, (_, i) => x + i).every((cx) => !near[at(cx, top - 1)] && grid[at(cx, top - 1)] === '.' && grid[at(cx, top - 2)] === '.');
      if (ok) stamp(x, top - 1, ['D'.repeat(w)]);
    }
    sprinkle('o', Math.round(n * 0.4), 0, top - 2);
    parts.bubbles = 'o'; parts.pearls = 'X';
    motion.push({ part: 'bubbles', kind: 'rise' }, { part: 'pearls', kind: 'twinkle' });
  }
  if (theme === 'meadow' || theme === 'snow' || theme === 'sea') {
    parts.sparkles = 'X';
    motion.push({ part: 'sparkles', kind: 'twinkle', delay: 400 });
  }
  if (theme === 'snow' || theme === 'deep') {
    parts.glints = 'h';
    motion.push({ part: 'glints', kind: 'twinkle', delay: 200 });
  }

  // What the player paints: every capital, the scene's or a character's.
  const solve = (): number[] => {
    const sol = new Array<number>(n * n).fill(0);
    grid.forEach((ch, i) => { if (isUpper(ch)) sol[i] = 1; });
    for (const h of heroes) {
      artOf(h.pic, h.mirror).forEach((row, y) => [...row].forEach((ch, x) => {
        if (isUpper(ch) && inside(h.x + x, h.y + y)) sol[at(h.x + x, h.y + y)] = 1;
      }));
    }
    return sol;
  };

  // Mend: while logic stalls, add the sparkle (or gap in the ground) that helps most.
  const filled = (x: number, y: number, sol: number[]) => inside(x, y) && sol[at(x, y)] === 1;
  let sol = solve();
  let mended = 0;
  const unknownOf = (s: number[]) => {
    const rows = Array.from({ length: n }, (_, y) => clueOf(s.slice(y * n, y * n + n)));
    const cols = Array.from({ length: n }, (_, x) => clueOf(Array.from({ length: n }, (_, y) => s[y * n + x]!)));
    return logicSolve({ w: n, h: n, rows, cols }).grid;
  };
  const flip = (ch: string) => (ch === '.' ? 'X' : ch === 'T' ? 't' : 'h');
  for (let round = 0; ; round++) {
    const g = unknownOf(sol);
    const open = g.flatMap((v, i) => (v === -1 ? [i] : []));
    if (!open.length) break;
    if (round >= 40) return null;
    const rows = new Set(open.map((i) => Math.floor(i / n))), cols = new Set(open.map((i) => i % n));
    const cands: number[] = [];
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      const i = at(x, y);
      if (!rows.has(y) && !cols.has(x)) continue;
      if (hero[i]) continue;
      if (y < top) {
        // A lone sparkle in the open sky, touching nothing.
        if ((grid[i] !== '.' && grid[i] !== 'T') || near[i]) continue;
        if (grid[i] === 'T') { cands.push(i); continue; } // or a star that goes out
        const alone = [[-1, 0], [1, 0], [0, -1], [0, 1]].every(([dx, dy]) => !filled(x + dx!, y + dy!, sol));
        if (alone) cands.push(i);
      } else if (y > top || theme !== 'sea') {
        // A gap in the ground, with a flower (or a glint, a bubble) in it.
        if (!isUpper(grid[i]!) || near[i]) continue;
        if (grid[at(x, y)] === 'h' || [[-1, 0], [1, 0], [0, -1], [0, 1]].some(([dx, dy]) => inside(x + dx!, y + dy!) && grid[at(x + dx!, y + dy!)] === 'h')) continue;
        cands.push(i);
      }
    }
    if (!cands.length) return null;
    let best = -1, bestOpen = Infinity;
    for (const i of rng.shuffle(cands).slice(0, 8)) {
      const old = grid[i]!;
      grid[i] = flip(old);
      const left = unknownOf(solve()).filter((v) => v === -1).length;
      grid[i] = old;
      if (left < bestOpen) { bestOpen = left; best = i; }
    }
    grid[best] = flip(grid[best]!);
    sol = solve();
    mended++;
  }

  const ink = { ...INK[theme] };
  for (const ch of new Set(grid)) if (ch !== '.' && !ink[ch]) ink[ch] = '#FFFFFF';
  const art = Array.from({ length: n }, (_, y) => grid.slice(y * n, y * n + n).join(''));
  const scene: Picture = {
    id: `scene-${theme}`, name: 'a scene', alive: '', art, ink, bg: BG[theme],
    parts, motion, shape: SHAPE[theme],
  };
  return { theme, scene, heroes, alive: aliveOf(heroes), solution: sol, mended };
}
