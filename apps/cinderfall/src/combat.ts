// Attacks, with the sword and with the fists: what each looks like (key poses),
// when it can hit, how far it carries the body forward, what it costs, and
// the timing rules that chain light swings into a combo.
//
// Character space: x is the hero's left, y up, z forward (the hero faces +z;
// his right hand is on the -x side).

export interface AttackKey {
  /** Seconds from the start of the attack. */
  t: number;
  /** Where the sword fist is, in character space (metres; ground is y=0). */
  fist: [number, number, number];
  /** Blade angle in the swing plane, degrees: 0 points straight ahead. */
  a: number;
  /** Upper body turn, degrees (positive turns to his left). */
  yaw: number;
  /** Upper body lean, degrees (positive leans forward). */
  lean: number;
  /**
   * Blade direction (character space), for swings that leave a single plane,
   * such as one carried round over the head. Used instead of `a`.
   */
  dir?: [number, number, number];
  /**
   * Taken from a filmed swing: where the sword wrist is, from the right
   * shoulder (metres, character space), and which way each elbow points.
   * When given, these place the arms instead of `fist`.
   */
  wrist?: [number, number, number];
  elbow?: [number, number, number];
  lElbow?: [number, number, number];
  /** Empty-handed: where the left wrist is, from the left shoulder. */
  lWrist?: [number, number, number];
}

export interface AttackDef {
  name: string;
  heavy: boolean;
  dur: number;
  /** Swing plane: blade direction = cos(a)·ahead + sin(a)·side. */
  ahead: [number, number, number];
  side: [number, number, number];
  /** Which way the edge faces (+1 or -1), so the wrist turns the short way. */
  edge: 1 | -1;
  keys: AttackKey[];
  /** The blade can hit between these times. */
  hit: [number, number];
  /** Step forward: from, to (seconds) and distance (metres). */
  lunge: [number, number, number];
  cost: number;
  damage: number;
  /** A light swing pressed after this time chains into `next`. */
  chainAt: number;
  next: number;
  /** Second hand joins the grip. */
  twoHand: boolean;
  /** Thrown with the fists (sword on the back); `strike` is the hand that lands. */
  unarmed?: boolean;
  strike?: 'Left' | 'Right';
  /** Elbows kept forward (two-handed overhead) rather than out to the side. */
  elbowsForward?: boolean;
  /** Legs opened out into a wide stance, degrees each side. */
  wide?: number;
  /** How low the hips sink (metres) at the moment of the strike. */
  drop: number;
  /** Foot steps: the foot moves during t0..t1 to `to` metres ahead of the hips (where the hips are at t1). */
  steps: { foot: 'Left' | 'Right'; t0: number; t1: number; to: number; lift: number }[];
}

const n3 = (x: number, y: number, z: number): [number, number, number] => {
  const l = Math.hypot(x, y, z);
  return [x / l, y / l, z / l];
};

export const ATTACKS: AttackDef[] = [
  {
    // Light 1: a full forehand cut. The sword goes back over the right
    // shoulder, comes round through the front and finishes low on the left.
    // A long sword is heavy: the windup takes its time, then a half step in.
    name: 'light-1',
    heavy: false,
    dur: 0.98,
    ahead: [0, 0, 1],
    side: n3(-0.75, 0.66, 0),
    edge: 1,
    keys: [
      { t: 0.27, fist: [-0.3, 1.5, -0.1], a: 150, yaw: -40, lean: -4 },
      { t: 0.45, fist: [-0.1, 1.25, 0.48], a: 0, yaw: 5, lean: 10 },
      { t: 0.57, fist: [0.2, 0.96, 0.3], a: -102, yaw: 38, lean: 14 },
      { t: 0.72, fist: [0.15, 0.99, 0.27], a: -94, yaw: 32, lean: 11 },
    ],
    hit: [0.35, 0.55],
    lunge: [0.3, 0.5, 0.3],
    steps: [
      { foot: 'Left', t0: 0.3, t1: 0.5, to: 0.2, lift: 0.07 },
      { foot: 'Right', t0: 0.54, t1: 0.74, to: -0.15, lift: 0.05 },
    ],
    cost: 18,
    damage: 12,
    chainAt: 0.52,
    next: 1,
    twoHand: false,
    drop: 0.04,
  },
  {
    // Light 2: the full backhand on the way back: from low on the left,
    // round through the front, up to high on the right.
    name: 'light-2',
    heavy: false,
    dur: 0.98,
    ahead: [0, 0, 1],
    side: n3(0.8, -0.35, 0),
    edge: -1,
    keys: [
      { t: 0.25, fist: [0.2, 1.0, 0.12], a: 150, yaw: 40, lean: 10 },
      { t: 0.43, fist: [-0.08, 1.24, 0.5], a: 0, yaw: 0, lean: 8 },
      { t: 0.55, fist: [-0.36, 1.44, 0.16], a: -110, yaw: -38, lean: 2 },
      { t: 0.7, fist: [-0.33, 1.4, 0.15], a: -100, yaw: -32, lean: 2 },
    ],
    hit: [0.33, 0.53],
    lunge: [0.28, 0.48, 0.3],
    steps: [
      { foot: 'Left', t0: 0.28, t1: 0.48, to: 0.2, lift: 0.07 },
      { foot: 'Right', t0: 0.52, t1: 0.72, to: -0.15, lift: 0.05 },
    ],
    cost: 18,
    damage: 12,
    chainAt: 0.52,
    next: 0,
    twoHand: false,
    drop: 0.04,
  },
  {
    // Heavy: from the low guard the blade comes up in front of the face, is
    // taken back to the right shoulder and coiled above the right side of
    // the head, blade level behind it pointing left, body turned away. A long
    // breath there; then it drops back over the right shoulder and comes
    // straight over the top in a forward blow, with a full step through.
    name: 'heavy',
    heavy: true,
    dur: 1.8,
    ahead: [0, 0, 1],
    side: [0, 1, 0],
    edge: 1,
    // Arms and timing taken from the reference film (tracked frame by frame):
    // low guard, blade raised in front of the face, hands to the right
    // shoulder, coiled above the right of the head with the blade level
    // behind it, then back over the shoulder and over the top. The film's
    // long pause in the coil is shortened.
    keys: [
      { t: 0.2, fist: [-0.137, 1.031, 0.252], a: 0, dir: [0.398, 0.597, 0.697], wrist: [0.073, -0.349, 0.222], elbow: [-0.947, -0.282, -0.157], lElbow: [0.987, -0.059, -0.150], yaw: 0, lean: 7 },
      { t: 0.246, fist: [-0.063, 1.141, 0.253], a: 0, dir: [0.319, 0.745, 0.585], wrist: [0.147, -0.239, 0.223], elbow: [-0.834, -0.549, -0.058], lElbow: [0.958, -0.283, -0.034], yaw: -1, lean: -2 },
      { t: 0.292, fist: [-0.097, 1.280, 0.283], a: 0, dir: [0.218, 0.873, 0.436], wrist: [0.113, -0.100, 0.253], elbow: [-0.702, -0.712, 0.017], lElbow: [0.876, -0.481, 0.017], yaw: -2, lean: -2 },
      { t: 0.338, fist: [-0.155, 1.352, 0.314], a: 0, dir: [0.106, 0.958, 0.266], wrist: [0.055, -0.028, 0.284], elbow: [-0.645, -0.763, 0.037], lElbow: [0.811, -0.574, 0.115], yaw: -4, lean: -1 },
      { t: 0.384, fist: [-0.208, 1.430, 0.329], a: 0, dir: [0.000, 0.995, 0.100], wrist: [0.002, 0.050, 0.299], elbow: [-0.549, -0.827, 0.118], lElbow: [0.706, -0.666, 0.240], yaw: -5, lean: -1 },
      { t: 0.43, fist: [-0.260, 1.475, 0.343], a: 0, dir: [-0.052, 0.996, -0.066], wrist: [-0.050, 0.095, 0.313], elbow: [-0.516, -0.847, 0.127], lElbow: [0.538, -0.725, 0.430], yaw: -8, lean: -2 },
      { t: 0.476, fist: [-0.308, 1.530, 0.336], a: 0, dir: [-0.107, 0.965, -0.241], wrist: [-0.098, 0.150, 0.306], elbow: [-0.500, -0.851, 0.159], lElbow: [0.414, -0.654, 0.634], yaw: -10, lean: -4 },
      { t: 0.522, fist: [-0.335, 1.595, 0.331], a: 0, dir: [-0.159, 0.898, -0.410], wrist: [-0.125, 0.215, 0.301], elbow: [-0.452, -0.858, 0.245], lElbow: [0.373, -0.528, 0.763], yaw: -12, lean: -5 },
      { t: 0.568, fist: [-0.362, 1.653, 0.290], a: 0, dir: [-0.202, 0.807, -0.555], wrist: [-0.152, 0.273, 0.260], elbow: [-0.423, -0.847, 0.324], lElbow: [0.350, -0.435, 0.829], yaw: -15, lean: -8 },
      { t: 0.614, fist: [-0.402, 1.686, 0.246], a: 0, dir: [0.417, 0.610, -0.674], wrist: [-0.192, 0.306, 0.216], elbow: [-0.457, -0.832, 0.316], lElbow: [0.268, -0.436, 0.859], yaw: -21, lean: -10 },
      { t: 0.66, fist: [-0.413, 1.738, 0.197], a: 0, dir: [0.852, 0.150, -0.501], wrist: [-0.203, 0.358, 0.167], elbow: [-0.559, -0.783, 0.273], lElbow: [0.214, -0.334, 0.918], yaw: -27, lean: -10 },
      { t: 0.68, fist: [-0.417, 1.783, 0.126], a: 0, dir: [0.857, 0.156, -0.491], wrist: [-0.207, 0.403, 0.096], elbow: [-0.599, -0.731, 0.326], lElbow: [0.220, -0.241, 0.945], yaw: -27, lean: -10 },
      { t: 0.7, fist: [-0.393, 1.811, 0.103], a: 0, dir: [0.861, 0.162, -0.482], wrist: [-0.183, 0.431, 0.073], elbow: [-0.654, -0.679, 0.334], lElbow: [0.223, -0.177, 0.959], yaw: -28, lean: -12 },
      { t: 0.72, fist: [-0.379, 1.812, 0.070], a: 0, dir: [0.866, 0.168, -0.472], wrist: [-0.169, 0.432, 0.040], elbow: [-0.676, -0.643, 0.360], lElbow: [0.141, -0.143, 0.980], yaw: -28, lean: -11 },
      { t: 0.74, fist: [-0.348, 1.832, 0.090], a: 0, dir: [0.870, 0.174, -0.462], wrist: [-0.138, 0.452, 0.060], elbow: [-0.690, -0.606, 0.395], lElbow: [0.045, -0.213, 0.976], yaw: -28, lean: -8 },
      { t: 0.76, fist: [-0.314, 1.815, 0.164], a: 0, dir: [0.874, 0.180, -0.452], wrist: [-0.104, 0.435, 0.134], elbow: [-0.646, -0.627, 0.435], lElbow: [-0.106, -0.383, 0.918], yaw: -29, lean: -7 },
      { t: 0.78, fist: [-0.339, 1.811, 0.089], a: 0, dir: [0.878, 0.186, -0.441], wrist: [-0.129, 0.431, 0.059], elbow: [-0.694, -0.602, 0.396], lElbow: [-0.149, -0.280, 0.948], yaw: -29, lean: -8 },
      { t: 0.8, fist: [-0.341, 1.816, 0.085], a: 0, dir: [0.882, 0.191, -0.431], wrist: [-0.131, 0.436, 0.055], elbow: [-0.716, -0.599, 0.358], lElbow: [-0.185, -0.193, 0.964], yaw: -29, lean: -7 },
      { t: 0.82, fist: [-0.364, 1.841, 0.075], a: 0, dir: [0.885, 0.197, -0.421], wrist: [-0.154, 0.461, 0.045], elbow: [-0.713, -0.615, 0.337], lElbow: [-0.145, -0.225, 0.963], yaw: -30, lean: -4 },
      { t: 0.84, fist: [-0.421, 1.809, 0.005], a: 0, dir: [0.889, 0.203, -0.411], wrist: [-0.211, 0.429, -0.025], elbow: [-0.676, -0.676, 0.292], lElbow: [-0.016, -0.208, 0.978], yaw: -30, lean: -6 },
      { t: 0.86, fist: [-0.458, 1.778, 0.037], a: 0, dir: [0.892, 0.208, -0.400], wrist: [-0.248, 0.398, 0.007], elbow: [-0.606, -0.746, 0.276], lElbow: [0.135, -0.196, 0.971], yaw: -30, lean: -7 },
      { t: 0.88, fist: [-0.489, 1.741, 0.060], a: 0, dir: [0.896, 0.214, -0.390], wrist: [-0.279, 0.361, 0.030], elbow: [-0.540, -0.802, 0.255], lElbow: [0.224, -0.243, 0.944], yaw: -31, lean: -6 },
      { t: 0.9, fist: [-0.530, 1.685, 0.109], a: 0, dir: [0.899, 0.220, -0.379], wrist: [-0.320, 0.305, 0.079], elbow: [-0.451, -0.867, 0.212], lElbow: [0.218, -0.379, 0.899], yaw: -31, lean: -4 },
      { t: 0.923, fist: [-0.459, 1.718, 0.237], a: 0, dir: [0.752, 0.548, -0.365], wrist: [-0.249, 0.338, 0.207], elbow: [-0.451, -0.843, 0.292], lElbow: [0.111, -0.534, 0.838], yaw: -28, lean: -1 },
      { t: 0.947, fist: [-0.415, 1.712, 0.286], a: 0, dir: [0.505, 0.808, -0.303], wrist: [-0.205, 0.332, 0.256], elbow: [-0.425, -0.842, 0.332], lElbow: [0.105, -0.641, 0.760], yaw: -25, lean: 2 },
      { t: 0.97, fist: [-0.465, 1.556, 0.313], a: 0, dir: [0.356, 0.884, -0.303], wrist: [-0.255, 0.176, 0.283], elbow: [-0.403, -0.912, 0.075], lElbow: [0.132, -0.699, 0.703], yaw: -22, lean: 5 },
      { t: 0.993, fist: [-0.411, 1.471, 0.364], a: 0, dir: [0.187, 0.937, -0.295], wrist: [-0.201, 0.091, 0.334], elbow: [-0.429, -0.902, -0.050], lElbow: [0.190, -0.736, 0.650], yaw: -18, lean: 10 },
      { t: 1.017, fist: [-0.377, 1.497, 0.310], a: 0, dir: [0.013, 0.961, -0.276], wrist: [-0.167, 0.117, 0.280], elbow: [-0.484, -0.875, 0.004], lElbow: [0.284, -0.862, 0.419], yaw: -15, lean: 8 },
      { t: 1.04, fist: [-0.354, 1.472, 0.319], a: 0, dir: [-0.151, 0.956, -0.252], wrist: [-0.144, 0.092, 0.289], elbow: [-0.501, -0.865, -0.025], lElbow: [0.271, -0.908, 0.320], yaw: -12, lean: 8 },
      { t: 1.065, fist: [-0.334, 1.427, 0.339], a: 0, dir: [-0.105, 0.994, 0.026], wrist: [-0.124, 0.047, 0.309], elbow: [-0.490, -0.868, -0.085], lElbow: [0.265, -0.937, 0.226], yaw: -8, lean: 10 },
      { t: 1.09, fist: [-0.290, 1.371, 0.353], a: 0, dir: [-0.050, 0.952, 0.301], wrist: [-0.080, -0.009, 0.323], elbow: [-0.493, -0.856, -0.158], lElbow: [0.374, -0.917, 0.138], yaw: -4, lean: 10 },
      // From here the film's blow went down into the ground; this one goes
      // forward: arms out, blade level ahead, with a full step.
      { t: 1.14, fist: [-0.17, 1.33, 0.46], a: 0, dir: [-0.05, 0.62, 0.78], wrist: [0.04, -0.06, 0.42], elbow: [-0.55, -0.83, -0.08], lElbow: [0.5, -0.86, 0.05], yaw: -2, lean: 16 },
      { t: 1.19, fist: [-0.07, 1.24, 0.49], a: 0, dir: [-0.04, 0.05, 1], wrist: [0.14, -0.14, 0.46], elbow: [-0.6, -0.8, 0], lElbow: [0.6, -0.8, 0], yaw: 0, lean: 22 },
      { t: 1.3, fist: [-0.06, 1.12, 0.43], a: 0, dir: [0, -0.3, 0.95], wrist: [0.15, -0.26, 0.4], elbow: [-0.6, -0.8, 0], lElbow: [0.6, -0.8, 0], yaw: 2, lean: 26 },
      { t: 1.5, fist: [-0.06, 1.12, 0.43], a: 0, dir: [0, -0.32, 0.95], wrist: [0.15, -0.26, 0.4], elbow: [-0.6, -0.8, 0], lElbow: [0.6, -0.8, 0], yaw: 2, lean: 22 },
    ],
    hit: [1.04, 1.28],
    lunge: [1.0, 1.22, 0.6],
    steps: [
      // Settle into a wide stance, left foot a little forward.
      { foot: 'Left', t0: 0.08, t1: 0.3, to: 0.16, lift: 0.05 },
      // Full step through with the right as the blow comes forward.
      { foot: 'Right', t0: 1.0, t1: 1.22, to: 0.32, lift: 0.1 },
      // The back foot follows.
      { foot: 'Left', t0: 1.3, t1: 1.55, to: -0.14, lift: 0.06 },
    ],
    cost: 34,
    damage: 30,
    chainAt: 1.55,
    next: 0,
    twoHand: true,
    wide: 12,
    drop: 0.16,
  },
];

// Empty-handed. Both fists up in a guard by the chin; wrists given from each
// arm's own shoulder (character space: x is his left, z ahead). Arm length,
// shoulder to wrist, is about 0.5 m.
const GUARD_R: [number, number, number] = [0.12, 0.03, 0.27];
const GUARD_L: [number, number, number] = [-0.12, 0.02, 0.29];
const DOWN_R: [number, number, number] = [-0.25, -1, 0.15];
const DOWN_L: [number, number, number] = [0.25, -1, 0.15];
const guard = (t: number, yaw = 0, lean = 4) => ({ t, fist: [0, 1.4, 0.3] as [number, number, number], a: 0, yaw, lean, wrist: GUARD_R, elbow: DOWN_R, lWrist: GUARD_L, lElbow: DOWN_L });

ATTACKS.push(
  {
    // Jab: the lead (left) fist snaps straight out and back to the guard,
    // the shoulders turning behind it, with a short step in.
    name: 'jab',
    heavy: false,
    unarmed: true,
    strike: 'Left',
    dur: 0.6,
    ahead: [0, 0, 1],
    side: [1, 0, 0],
    edge: 1,
    keys: [
      guard(0.1, 0, 4),
      { ...guard(0.21, -14, 8), lWrist: [-0.05, 0.06, 0.47], lElbow: [0.6, -0.8, 0] },
      guard(0.33, -4, 6),
      guard(0.45, 0, 4),
    ],
    hit: [0.15, 0.25],
    lunge: [0.06, 0.2, 0.15],
    steps: [
      { foot: 'Left', t0: 0.05, t1: 0.19, to: 0.2, lift: 0.04 },
      { foot: 'Right', t0: 0.2, t1: 0.34, to: -0.12, lift: 0.03 },
    ],
    cost: 10,
    damage: 6,
    chainAt: 0.27,
    next: 4,
    twoHand: false,
    drop: 0.02,
  },
  {
    // Cross: the rear (right) fist, the hips and shoulders turning through
    // to throw it; the left comes back to guard the chin.
    name: 'cross',
    heavy: false,
    unarmed: true,
    strike: 'Right',
    dur: 0.7,
    ahead: [0, 0, 1],
    side: [1, 0, 0],
    edge: 1,
    keys: [
      guard(0.1, -4, 4),
      { ...guard(0.25, 28, 10), wrist: [0.15, 0.06, 0.46], elbow: [-0.6, -0.8, 0], lWrist: [-0.1, 0.04, 0.24] },
      guard(0.38, 8, 6),
      guard(0.52, 0, 4),
    ],
    hit: [0.18, 0.29],
    lunge: [0.08, 0.24, 0.12],
    steps: [
      { foot: 'Left', t0: 0.06, t1: 0.2, to: 0.2, lift: 0.03 },
      { foot: 'Right', t0: 0.24, t1: 0.4, to: -0.12, lift: 0.03 },
    ],
    cost: 12,
    damage: 8,
    chainAt: 0.31,
    next: 3,
    twoHand: false,
    drop: 0.03,
  },
  {
    // Power punch: the right fist is drawn back by the cheek, elbow down and
    // back, the body coiled away; then the whole body turns through behind it
    // with a full step in, the fist driving straight out, and following through.
    name: 'power',
    heavy: true,
    unarmed: true,
    strike: 'Right',
    dur: 1.15,
    ahead: [0, 0, 1],
    side: [1, 0, 0],
    edge: 1,
    keys: [
      guard(0.12, 0, 4),
      { ...guard(0.36, -30, -4), wrist: [-0.02, 0.05, 0.02], elbow: [-0.55, -0.7, -0.45] },
      { ...guard(0.45, -32, -4), wrist: [-0.03, 0.06, 0.0], elbow: [-0.55, -0.7, -0.45] },
      { ...guard(0.58, 34, 16), wrist: [0.16, 0.0, 0.47], elbow: [-0.6, -0.6, 0] },
      { ...guard(0.72, 40, 18), wrist: [0.24, -0.12, 0.39], elbow: [-0.6, -0.2, 0.3] },
      guard(0.95, 6, 6),
    ],
    hit: [0.5, 0.66],
    lunge: [0.32, 0.56, 0.45],
    steps: [
      { foot: 'Left', t0: 0.32, t1: 0.54, to: 0.3, lift: 0.07 },
      { foot: 'Right', t0: 0.66, t1: 0.88, to: -0.1, lift: 0.05 },
    ],
    cost: 26,
    damage: 16,
    chainAt: 0.85,
    next: 3,
    twoHand: false,
    wide: 6,
    drop: 0.08,
  },
);

const HEAVY = 2;
/** The empty-handed set: jab, cross, power punch. */
const JAB = 3;
const POWER = 5;
const STAMINA_MAX = 100;
/** Stamina comes back this fast (per second), after a short pause. */
const REGEN = 38;
const REGEN_DELAY = 0.7;

export type Press = 'light' | 'heavy' | null;

export class Combat {
  /** Index into ATTACKS of the swing under way, or -1. */
  current = -1;
  /** Seconds into the current attack. */
  t = 0;
  /** Counts up with every attack started, so the hero can tell a new one began. */
  serial = 0;
  stamina = STAMINA_MAX;
  /** No sword in hand: the fists are used. */
  unarmed = false;
  readonly staminaMax = STAMINA_MAX;
  /** A press that came a little early, kept for the moment it can be used. */
  private buffered: Press = null;
  private bufferAge = 0;
  private sinceSpend = 99;
  /** Set to the attack index when its blade first connects; one hit per swing. */
  hitDone = false;

  get attack(): AttackDef | null {
    return this.current >= 0 ? ATTACKS[this.current] : null;
  }

  /** True while the hero is committed to a swing (cannot walk or turn freely). */
  get busy(): boolean {
    const a = this.attack;
    return !!a && this.t < a.dur - 0.12;
  }

  update(dt: number, press: Press) {
    if (press) {
      this.buffered = press;
      this.bufferAge = 0;
    } else if (this.buffered) {
      this.bufferAge += dt;
      // Remember an early press for a short while only.
      if (this.bufferAge > 0.45) this.buffered = null;
    }

    const a = this.attack;
    if (a) {
      this.t += dt;
      if (this.t >= a.dur) this.current = -1;
    }

    // Start the next swing if one is wanted and allowed now.
    if (this.buffered) {
      const cur = this.attack;
      const heavy = this.buffered === 'heavy';
      let next = -1;
      const [first, big] = this.unarmed ? [JAB, POWER] : [0, HEAVY];
      if (!cur) next = heavy ? big : first;
      else if (this.t >= cur.chainAt) next = heavy ? big : cur.heavy ? first : cur.next;
      if (next >= 0 && this.stamina > 0) {
        this.start(next);
        this.buffered = null;
      }
    }

    this.sinceSpend += dt;
    if (this.sinceSpend > REGEN_DELAY && !this.busy) this.stamina = Math.min(STAMINA_MAX, this.stamina + REGEN * dt);
  }

  private start(i: number) {
    this.current = i;
    this.t = 0;
    this.serial++;
    this.hitDone = false;
    // As in the genre: you can swing with a little stamina left, going below zero.
    this.stamina = Math.max(-20, this.stamina - ATTACKS[i].cost);
    this.sinceSpend = 0;
  }

  /** Forward speed (m/s) the swing carries the body at this moment. */
  lungeSpeed(): number {
    const a = this.attack;
    if (!a) return 0;
    const [t0, t1, d] = a.lunge;
    if (this.t < t0 || this.t > t1) return 0;
    const u = (this.t - t0) / (t1 - t0);
    // A bell-shaped push whose area is exactly d.
    return ((d / (t1 - t0)) * (1 - Math.cos(u * Math.PI * 2))) as number;
  }

  get canHit(): boolean {
    const a = this.attack;
    return !!a && !this.hitDone && this.t >= a.hit[0] && this.t <= a.hit[1];
  }
}

/** Evaluate an attack's key poses at time t (smooth, through every key). */
export interface Sample {
  fist: number[];
  a: number;
  yaw: number;
  lean: number;
  dir?: number[] | undefined;
  wrist?: number[] | undefined;
  elbow?: number[] | undefined;
  lElbow?: number[] | undefined;
  lWrist?: number[] | undefined;
}

export function sampleAttack(a: AttackDef, t: number, out: Sample) {
  const k = a.keys;
  if (t <= k[0].t) return copyKey(k[0], out);
  if (t >= k[k.length - 1].t) return copyKey(k[k.length - 1], out);
  let i = 0;
  while (i < k.length - 2 && t > k[i + 1].t) i++;
  const k0 = k[Math.max(0, i - 1)];
  const k1 = k[i];
  const k2 = k[i + 1];
  const k3 = k[Math.min(k.length - 1, i + 2)];
  const h = k2.t - k1.t;
  const u = (t - k1.t) / h;
  // Cubic Hermite with tangents from the neighbouring keys (Catmull-Rom for
  // uneven spacing); the first and last keys are held still.
  const tan = (pa: number, pb: number, ta: number, tb: number) => (tb > ta ? ((pb - pa) / (tb - ta)) * h : 0);
  const f = (v0: number, v1: number, v2: number, v3: number) => {
    // The first key is passed through, not stopped at (the swing blends in
    // from the stance around it), so leave it already moving.
    const m1 = i === 0 ? (v2 - v1) * 0.5 : tan(v0, v2, k0.t, k2.t);
    const m2 = i + 1 === k.length - 1 ? 0 : tan(v1, v3, k1.t, k3.t);
    const u2 = u * u;
    const u3 = u2 * u;
    return (2 * u3 - 3 * u2 + 1) * v1 + (u3 - 2 * u2 + u) * m1 + (-2 * u3 + 3 * u2) * v2 + (u3 - u2) * m2;
  };
  for (let j = 0; j < 3; j++) out.fist[j] = f(k0.fist[j], k1.fist[j], k2.fist[j], k3.fist[j]);
  out.a = f(k0.a, k1.a, k2.a, k3.a);
  out.yaw = f(k0.yaw, k1.yaw, k2.yaw, k3.yaw);
  out.lean = f(k0.lean, k1.lean, k2.lean, k3.lean);
  const vec = (name: 'dir' | 'wrist' | 'elbow' | 'lElbow' | 'lWrist') => {
    const a1 = k1[name];
    const a2 = k2[name];
    if (!a1 || !a2) return undefined;
    const a0 = k0[name] ?? a1;
    const a3 = k3[name] ?? a2;
    const o = out[name] ?? [0, 0, 0];
    for (let j = 0; j < 3; j++) o[j] = f(a0[j], a1[j], a2[j], a3[j]);
    return o;
  };
  out.dir = vec('dir');
  out.wrist = vec('wrist');
  out.elbow = vec('elbow');
  out.lElbow = vec('lElbow');
  out.lWrist = vec('lWrist');
  return out;
}

function copyKey(k: AttackKey, out: Sample) {
  out.dir = k.dir ? [...k.dir] : undefined;
  out.wrist = k.wrist ? [...k.wrist] : undefined;
  out.elbow = k.elbow ? [...k.elbow] : undefined;
  out.lElbow = k.lElbow ? [...k.lElbow] : undefined;
  out.lWrist = k.lWrist ? [...k.lWrist] : undefined;
  out.fist[0] = k.fist[0];
  out.fist[1] = k.fist[1];
  out.fist[2] = k.fist[2];
  out.a = k.a;
  out.yaw = k.yaw;
  out.lean = k.lean;
  return out;
}

/** How far the attack's step has carried the body forward by time t (metres). */
export function travelAt(a: AttackDef, t: number): number {
  const [t0, t1, d] = a.lunge;
  const u = Math.min(1, Math.max(0, (t - t0) / (t1 - t0)));
  return d * (u - Math.sin(u * Math.PI * 2) / (Math.PI * 2));
}
