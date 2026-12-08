// THE CLOCKWORK CONJURER — table geometry.
// Units: millimetres in table space. x across (play area 0..488, plunger lane 488..524),
// y up the table (drain at 0, back wall at 960). The annex deck is its own world at
// height DECK_H over the left side and overhangs the cabinet to x = -220.

export const BALL_R = 13.5;
export const TABLE_W = 524;
export const TABLE_L = 960;
export const PLAY_W = 488;
export const TILT_DEG = 6.5;
export const DECK_H = 44;
export const MIRROR = 488; // x' = MIRROR - x mirrors the lower playfield (centre 244)

const mir = (p) => [MIRROR - p[0], p[1]];

// Polyline helper: arc from a0 to a1 (degrees) around (cx, cy).
export function arc(cx, cy, r, a0, a1, step = 10) {
  const pts = [];
  const n = Math.max(2, Math.ceil(Math.abs(a1 - a0) / step) + 1);
  for (let i = 0; i < n; i++) {
    const a = ((a0 + ((a1 - a0) * i) / (n - 1)) * Math.PI) / 180;
    pts.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]);
  }
  return pts;
}

// ---------------------------------------------------------------- materials
export const MAT = {
  wall: { e: 0.45, mu: 0.08 },   // wood / brass guide
  metal: { e: 0.5, mu: 0.05 },   // rails, gates
  rubber: { e: 0.72, mu: 0.12 }, // rubber rings, posts
  target: { e: 0.35, mu: 0.1 },
};

// ---------------------------------------------------------------- main world
// Each wall is a polyline [[x,y],...] with thickness r (half width) and material.
const walls = [];
const W = (name, pts, opt = {}) => walls.push({ name, pts, r: opt.r ?? 3, mat: opt.mat ?? 'wall', h: opt.h ?? 26, kind: opt.kind ?? 'guide' });

// Cabinet outline: left wall, top-left arc, top wall, top-right arc, right wall.
W('outer', [[0, 30], [0, 820], ...arc(140, 820, 140, 180, 90).slice(1), [384, 960], ...arc(384, 820, 140, 90, 0).slice(1), [524, 0]], { r: 4, kind: 'cabinet' });
// Plunger lane inner wall.
W('shooterWall', [[488, 0], [488, 760]], { r: 3, mat: 'metal' });

// Left orbit (Aether Loop) inner guide: slanted mouth facing the right flipper,
// straight run under the annex glass floor, arc into the top passage.
W('leftOrbitGuide', [[84, 520], [48, 600], [48, 820], ...arc(140, 820, 92, 180, 90).slice(1)], { r: 4, mat: 'metal' });
// Right orbit (Chimney Flue) inner guide, arc ending above the B lane.
W('rightOrbitGuide', [[404, 530], [440, 620], [440, 820], ...arc(380, 820, 60, 0, 105).slice(1)], { r: 4, mat: 'metal' });

// Upper-left: the Crystal pocket (mouth faces the right flipper).
// Below it, the Grimoire Vault pocket, guarded by the gear drop-target bank.
W('liftPocketTop', [[156, 852], [142, 905]], { r: 4 });
W('crystalWall', [[48, 772], [124, 846], [142, 905]], { r: 4 });
// Roof from the pocket to the reactor's crown, so nothing rests between them.
W('reactorRoof', [[156, 852], [226, 814]], { r: 4 });
W('vaultPocket', [[48, 714], [150, 694], [138, 612]], { r: 4 });
// Fill the gaps beside the outer lane posts so a ball cannot rest bridging them.
W('laneFillL', [[140, 914], [168, 910]], { r: 4, mat: 'metal' });
W('laneFillR', [[324, 909], [372, 883]], { r: 4, mat: 'metal' });

// Alembic ramp entrance walls (the ramp itself is a rail ride).
W('rampL', [[300, 555], [306, 612]], { r: 4, mat: 'metal' });
W('rampR', [[362, 555], [354, 612]], { r: 4, mat: 'metal' });

// Outlane / inlane separators (left), mirrored right. The separator turns into the
// inlane guide that feeds the flipper.
const sepL = [[48, 370], [48, 195], [149, 121]];
W('sepL', sepL, { r: 3 });
// Right separator wears a sloped cap: balls rolling off the gauntlet's tip fall onto it
// and roll to the inlane; the outlane keeps a 31 mm gap to the outer wall.
W('sepR', [[451, 392], [440, 366], ...sepL.map(mir).slice(1)], { r: 3 });
// Left outlane deflector (Volcano fix): a one-way gate (see GATES), so it turns away balls
// falling in from above but lets the kickback's ball back up through it (Noam 2026-12-08:
// as a solid wall it caught every kicked ball and dropped it straight back into the gutter).

// Slingshots: inner inlane wall + bottom (plain), kicking face (rubber + kick).
const slingL = { top: [84, 300], bl: [84, 212], br: [140, 174] };
const slingR = { top: mir(slingL.top), bl: mir(slingL.bl), br: mir(slingL.br) };
W('slingLBody', [slingL.top, slingL.bl, slingL.br], { r: 3 });
W('slingRBody', [slingR.top, slingR.bl, slingR.br], { r: 3 });

export const SLINGS = [
  { id: 'slingL', a: slingL.top, b: slingL.br, inner: slingL.bl, kick: 280 },
  { id: 'slingR', a: slingR.top, b: slingR.br, inner: slingR.bl, kick: 280 },
];

// Posts (rubber-ringed circles).
export const POSTS = [
  { x: 48, y: 370, r: 6 }, { x: 451, y: 392, r: 6 },                // separator tops
  { x: slingL.top[0], y: slingL.top[1], r: 6 }, { x: slingL.br[0], y: slingL.br[1], r: 6 },
  { x: slingR.top[0], y: slingR.top[1], r: 6 }, { x: slingR.br[0], y: slingR.br[1], r: 6 },
  { x: 168, y: 905, r: 5 }, { x: 220, y: 905, r: 5 }, { x: 272, y: 905, r: 5 }, { x: 324, y: 905, r: 5 }, // lane posts
];
// L-A-B lane dividers: short capsules under the post tops.
for (const x of [168, 220, 272, 324]) W('laneDiv' + x, [[x, 868], [x, 905]], { r: 5, mat: 'metal', h: 20 });

export const LANES = [
  { id: 'L', x: 194 }, { id: 'A', x: 246 }, { id: 'B', x: 298 },
];
export const LANE_Y = [872, 900];

// Arcane coil pop bumpers.
export const BUMPERS = [
  { id: 'coil1', x: 330, y: 784, r: 22, e: 0.25, kick: 420 },
  { id: 'coil2', x: 408, y: 806, r: 22, e: 0.25, kick: 420 },
  { id: 'coil3', x: 360, y: 705, r: 22, e: 0.25, kick: 420 },
];

// Arcane Reactor orb (solid toy) and its containment saucer.
export const REACTOR = { x: 228, y: 764, r: 48 };
export const SAUCERS = [
  { id: 'lock', x: 228, y: 662, r: 11, grab: 16, kickDir: [-0.42, -0.91], kick: 650 },
  { id: 'vault', x: 90, y: 650, r: 15, grab: 18, kickDir: [0.33, -0.94], kick: 560 },
];

// Gear drop targets guarding the vault pocket (left to right along the bank).
export const DROPS = (() => {
  const a = [52, 592], b = [138, 612], n = 3, out = [];
  for (let i = 0; i < n; i++) {
    const t0 = i / n, t1 = (i + 1) / n;
    out.push({ id: 'drop' + i, a: [a[0] + (b[0] - a[0]) * t0, a[1] + (b[1] - a[1]) * t0], b: [a[0] + (b[0] - a[0]) * t1, a[1] + (b[1] - a[1]) * t1] });
  }
  return out;
})();

// Crystal standup targets (face the right flipper).
export const STANDUPS = (() => {
  // Crystal cluster on the back wall of the upper-left pocket (mouth faces the right flipper).
  const face = [0.717, 0.697], half = 11;
  const centres = [0.3, 0.55, 0.8].map((t) => [48 + 76 * t + 0.697 * 4, 772 + 74 * t - 0.717 * 4]);
  return centres.map(([x, y], i) => ({ id: 'crystal' + i, x, y, a: [x - face[0] * half, y - face[1] * half], b: [x + face[0] * half, y + face[1] * half] }));
})();

// Main flippers + the Mechanical Gauntlet side flipper. Angles in degrees,
// counter-clockwise from +x. `sweep` is the sign of rotation when flipping up.
export const FLIPPERS = [
  { id: 'L', side: 'left', x: 160, y: 102, len: 70, r0: 11, r1: 6, rest: -28, up: 30 },
  { id: 'R', side: 'right', x: MIRROR - 160, y: 102, len: 70, r0: 11, r1: 6, rest: 208, up: 150 },
  { id: 'G', side: 'right', x: 478, y: 470, len: 62, r0: 10, r1: 6, rest: 230, up: 172, gauntlet: true },
];
export const FLIP = { upSpeed: 32, downSpeed: 26, eMoving: 0.4, eStill: 0.3, grip: 0.1 };

// One-way gate at the top of the shooter lane (blocks balls coming down; slanted so
// they roll into the right orbit).
export const GATES = [
  { id: 'shooterGate', a: [524, 792], b: [488, 762], block: [-0.64, 0.77] },
  { id: 'deflectL', a: [2, 455], b: [24, 405], block: [0.915, 0.403] },   // blocks the side above it
];

// Sensors: axis-aligned rectangles, optional direction ('up' | 'down').
export const SENSORS = [
  { id: 'laneL', x0: 180, x1: 208, y0: LANE_Y[0], y1: LANE_Y[1], dir: 'down' },
  { id: 'laneA', x0: 232, x1: 260, y0: LANE_Y[0], y1: LANE_Y[1], dir: 'down' },
  { id: 'laneB', x0: 284, x1: 312, y0: LANE_Y[0], y1: LANE_Y[1], dir: 'down' },
  { id: 'spinner', x0: 0, x1: 66, y0: 552, y1: 568 },
  { id: 'orbitUpL', x0: 0, x1: 48, y0: 770, y1: 800, dir: 'up' },
  { id: 'orbitDownL', x0: 0, x1: 48, y0: 770, y1: 800, dir: 'down' },
  { id: 'orbitUpR', x0: 440, x1: 488, y0: 770, y1: 800, dir: 'up' },
  { id: 'orbitDownR', x0: 440, x1: 488, y0: 700, y1: 730, dir: 'down' },
  { id: 'inlaneL', x0: 48, x1: 84, y0: 250, y1: 280, dir: 'down' },
  { id: 'inlaneR', x0: 404, x1: 440, y0: 250, y1: 280, dir: 'down' },
  { id: 'outlaneL', x0: 0, x1: 48, y0: 250, y1: 280, dir: 'down' },
  { id: 'outlaneR', x0: 440, x1: 488, y0: 250, y1: 280, dir: 'down' },
  { id: 'shooterExit', x0: 488, x1: 524, y0: 700, y1: 740, dir: 'up' },
];
// Zones that change the ball's mode.
export const ZONES = {
  rampMouth: { x0: 306, x1: 354, y0: 596, y1: 614 },
  // Lodestone Lift plate across from the gauntlet: catches up-left tosses (heading a0..a1 deg).
  liftPlate: { x0: 400, x1: 450, y0: 530, y1: 580, a0: 90, a1: 170, vmin: 350 },
  kickback: { x0: 0, x1: 48, y0: 90, y1: 150 },
  shooter: { x0: 488, x1: 524, y0: 0, y1: 70 },
  drainY: 30,
};
export const SHOOTER = { x: 506, y: 42, min: 1000, perPull: 1050 };
export const KICKBACK = { vx: 30, vy: 1650 };

// ---------------------------------------------------------------- ramp rail
// Catmull-Rom control points (x, y, h). The ball rides it with gravity along the
// tangent; it drops into the left inlane.
export const RAMP = {
  pts: [
    [330, 606, 0], [344, 662, 12], [402, 712, 28], [446, 800, 44], [432, 888, 54], [360, 934, 56],
    [240, 940, 56], [140, 926, 54], [100, 872, 50], [112, 780, 42], [114, 680, 33], [108, 560, 22],
    [90, 452, 11], [70, 388, 3], [67, 362, 0],
  ],
  drag: 0.32,     // fraction of speed lost per second
  rub: 120,       // constant wire friction, mm/s^2
  exitV: [0, -1], // direction when it leaves the rail into the inlane
  madeAt: 0.42,   // fraction of the path that counts as a made ramp (past the apex)
};

// ---------------------------------------------------------------- annex deck
const dwalls = [];
const D = (name, pts, opt = {}) => dwalls.push({ name, pts, r: opt.r ?? 3, mat: opt.mat ?? 'wall', h: opt.h ?? 18, kind: opt.kind ?? 'rail' });

// Deck outline (brass rail): left side, top-left arc, top, top-right corner cut, right.
D('deckOuter', [[-151, 532], [-220, 600], [-220, 710], ...arc(-170, 710, 50, 180, 90).slice(1), [-10, 760], [60, 700], [60, 600], [-9, 532]], { r: 4, mat: 'metal', kind: 'deck' });
// Micro-loop inner guide along the overhanging edge.
D('deckLoopGuide', [[-180, 614], [-180, 710], ...arc(-170, 710, 10, 180, 90).slice(1)], { r: 3, mat: 'metal' });

export const DECK = {
  walls: dwalls,
  bounds: { x0: -220, x1: 60, y0: 470, y1: 760 },
  glass: { x0: 0, x1: 60, y0: 500, y1: 760 },   // portion over the playfield is glass
  flippers: [
    { id: 'QL', side: 'left', x: -140, y: 522, len: 44, r0: 8, r1: 5, rest: -28, up: 30 },
    { id: 'QR', side: 'right', x: -20, y: 522, len: 44, r0: 8, r1: 5, rest: 208, up: 150 },
  ],
  bumpers: [{ id: 'crystalBumper', x: -84, y: 645, r: 16, e: 0.25, kick: 300 }],
  standups: [-128, -76, -24].map((x, i) => ({ id: 'rune' + i, x, y: 744, a: [x - 13, 744], b: [x + 13, 744] })),
  saucers: [{ id: 'inkwell', x: 12, y: 612, r: 10, grab: 14, kickDir: [-0.8, -0.6], kick: 420 }],
  posts: [{ x: -151, y: 532, r: 5 }, { x: -9, y: 532, r: 5 }],
  sensors: [
    { id: 'deckLoopUp', x0: -220, x1: -180, y0: 640, y1: 660, dir: 'up' },
    { id: 'deckLoopTop', x0: -160, x1: -140, y0: 728, y1: 760 },
  ],
  drainY: 495,
  landing: { x: 5, y: 725, vx: -160, vy: -60 },
  timer: 30,
};

// Lift (chain elevator) and return pipe — scripted paths, (x, y, h).
export const LIFT = { pts: [[425, 555, 0], [418, 572, 30], [380, 630, 72], [250, 700, 96], [110, 730, 86], [30, 728, DECK_H + 14], [5, 725, DECK_H]], time: 2.2 };
export const PIPE = { pts: [[-80, 492, DECK_H], [-80, 470, 30], [-20, 440, 48], [40, 400, 46], [62, 372, 20], [67, 352, 0]], time: 1.1, exit: { x: 67, y: 352, vx: 0, vy: -260 } };

export const WALLS = walls;
