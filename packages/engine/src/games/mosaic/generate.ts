import { createRng } from '../../rng.js';
import type { Difficulty, DifficultyScore } from '../../types.js';
import { clueOf } from './line.js';
import type { Picture } from './pictures.js';
import { BOARD, compose, type Placed, type Theme } from './scene.js';
import { logicSolve } from './solver.js';

export interface MosaicPuzzle {
  seed: string;
  difficulty: Difficulty;
  w: number;
  h: number;
  /** The world the board is set in. */
  theme: Theme;
  /** The landscape, the size of the board. */
  scene: Picture;
  /** The characters set down in it, drawn over the scene. */
  heroes: Placed[];
  /** What happens when it comes to life: "The cat wags its tail and the robin flies away". */
  alive: string;
  rows: number[][];
  cols: number[][];
  /** 1 where the picture has a square, 0 elsewhere, row by row. */
  solution: number[];
  rating: DifficultyScore;
}

/** The picture's rows, mirrored when asked: the art itself, letter by letter. */
export function artOf(p: Picture, mirror: boolean): string[] {
  return mirror ? p.art.map((r) => [...r].reverse().join('')) : p.art.slice();
}

/**
 * Every seed makes a new board: a scene composed from it (see scene.ts), so
 * boards never run out. The same seed always makes the same board.
 */
export function generateMosaic(seed: string, difficulty: Difficulty): MosaicPuzzle {
  const rng = createRng(seed);
  const n = BOARD[difficulty];
  for (let attempt = 0; ; attempt++) {
    const c = compose(difficulty, attempt ? rng.fork(`again-${attempt}`) : rng);
    if (!c) {
      if (attempt > 60) throw new Error(`mosaic: no board for ${seed}`);
      continue;
    }
    const sol = c.solution;
    const rows = Array.from({ length: n }, (_, y) => clueOf(sol.slice(y * n, y * n + n)));
    const cols = Array.from({ length: n }, (_, x) => clueOf(Array.from({ length: n }, (_, y) => sol[y * n + x]!)));
    const r = logicSolve({ w: n, h: n, rows, cols });
    const rating: DifficultyScore = {
      score: Math.min(1, (n * n) / 400 + r.deep * 0.02),
      hardest: r.deep ? 'weighing every arrangement' : 'sliding the blocks',
      detail: { slides: r.slides, deep: r.deep, filled: sol.filter((v) => v === 1).length, mended: c.mended },
    };
    return { seed, difficulty, w: n, h: n, theme: c.theme, scene: c.scene, heroes: c.heroes, alive: c.alive, rows, cols, solution: sol, rating };
  }
}
