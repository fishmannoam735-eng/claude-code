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
  /** A second cut in the same swing, if it has one (seconds). */
  hit2?: [number, number];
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
  /** A motion-captured clip (by name) that plays the whole attack, from its start. */
  clip?: string;
  /**
   * Degrees the sword hand turns about the forearm while a clip plays: the
   * filmed hand held its prop a little differently, and without it the
   * blade trails through the body and the legs.
   */
  wristRoll?: number;
  /** A dodge roll, not an attack: it never hits, and leaves the sword where it is. */
  dodge?: boolean;
  /** Struck: not an attack, but it takes over the body like one, for as long as it lasts. */
  flinch?: boolean;
  /** How fast the clip plays (1 = as filmed). */
  rate?: number;
  /** Seconds after which he can walk again (default: just before the end). */
  free?: number;
  /** While nothing can hurt him (seconds into it). */
  iframes?: [number, number];
  /** Seconds of the clip left out at its start. */
  skip?: number;
  /** Elbows kept forward (two-handed overhead) rather than out to the side. */
  elbowsForward?: boolean;
  /** Legs opened out into a wide stance, degrees each side. */
  wide?: number;
  /** How low the hips sink (metres) at the moment of the strike. */
  drop: number;
  /** Foot steps: the foot moves during t0..t1 to `to` metres ahead of the hips (where the hips are at t1). */
  steps: { foot: 'Left' | 'Right'; t0: number; t1: number; to: number; lift: number }[];
}

// With the sword: Mixamo's sword attacks, played whole-body as filmed, the
// sword in the right hand. The keys only set when the attack takes over the
// body and lets go; the clip moves every joint, and the steps it takes carry
// the hero forward (see Hero.attackDrift).
const still = (t: number): AttackKey => ({ t, fist: [0, 1.2, 0.3], a: 0, yaw: 0, lean: 0 });

export const ATTACKS: AttackDef[] = [
  {
    // Light: the sword is raised over the right shoulder, then cut down and
    // across to low on the left with a step in, and brought back.
    name: 'light',
    heavy: false,
    clip: 'swordLight',
    wristRoll: 50,
    dur: 1.45,
    ahead: [0, 0, 1],
    side: [1, 0, 0],
    edge: 1,
    keys: [still(0.08), still(1.25)],
    hit: [0.5, 0.72],
    lunge: [0, 0.1, 0],
    steps: [],
    cost: 18,
    damage: 12,
    chainAt: 0.9,
    next: 0,
    twoHand: false,
    drop: 0,
  },
  {
    // Heavy: a lunge two metres on with two cuts, forehand then backhand
    // (the Paladin's own swing, at his pace).
    name: 'heavy',
    heavy: true,
    clip: 'shieldHeavy',
    wristRoll: 50,
    dur: 1.73,
    ahead: [0, 0, 1],
    side: [1, 0, 0],
    edge: 1,
    keys: [still(0.08), still(1.6)],
    hit: [0.7, 0.95],
    hit2: [1.3, 1.5],
    lunge: [0, 0.1, 0],
    steps: [],
    cost: 34,
    damage: 18,
    chainAt: 1.45,
    next: 0,
    twoHand: false,
    drop: 0,
  },
  {
    // Dodge roll from standing or walking: a dive forward over the shoulder
    // and up again, about four metres. Played a little faster than filmed.
    name: 'roll',
    heavy: false,
    dodge: true,
    clip: 'roll',
    // Straight into the dive: the clip's wind-up (a step back) is left out.
    skip: 0.42,
    rate: 1.3,
    dur: 1.48,
    free: 1.13,
    iframes: [0.05, 0.6],
    ahead: [0, 0, 1],
    side: [1, 0, 0],
    edge: 1,
    keys: [still(0.12), still(1.28)],
    hit: [-1, -1],
    lunge: [0, 0.1, 0],
    steps: [],
    cost: 20,
    damage: 0,
    chainAt: 1.0,
    next: 0,
    twoHand: false,
    drop: 0,
  },
  {
    // From a run: straight on into the roll and up running, six metres.
    name: 'sprint roll',
    heavy: false,
    dodge: true,
    clip: 'sprintRoll',
    rate: 1,
    dur: 1.17,
    free: 0.95,
    iframes: [0.08, 0.62],
    ahead: [0, 0, 1],
    side: [1, 0, 0],
    edge: 1,
    keys: [still(0.04), still(1.0)],
    hit: [-1, -1],
    lunge: [0, 0.1, 0],
    steps: [],
    cost: 20,
    damage: 0,
    chainAt: 0.85,
    next: 0,
    twoHand: false,
    drop: 0,
  },
];

// Empty-handed: Mixamo's boxing clips, the same way.

ATTACKS.push(
  {
    // Right hook: the knees dip, the hips and shoulders turn through, the
    // fist comes round at head height; the rear foot pivots.
    name: 'hook',
    heavy: false,
    unarmed: true,
    strike: 'Right',
    clip: 'hook',
    dur: 1.0,
    ahead: [0, 0, 1],
    side: [1, 0, 0],
    edge: 1,
    keys: [still(0.08), still(0.82)],
    hit: [0.22, 0.4],
    lunge: [0, 0.1, 0],
    steps: [],
    cost: 12,
    damage: 8,
    chainAt: 0.62,
    next: 4,
    twoHand: false,
    drop: 0,
  },
  {
    // Uppercut: the left fist drops, then drives up from the legs to above
    // the head.
    name: 'uppercut',
    heavy: true,
    unarmed: true,
    strike: 'Left',
    clip: 'uppercut',
    dur: 1.25,
    ahead: [0, 0, 1],
    side: [1, 0, 0],
    edge: 1,
    keys: [still(0.08), still(1.05)],
    hit: [0.38, 0.58],
    lunge: [0, 0.1, 0],
    steps: [],
    cost: 26,
    damage: 16,
    chainAt: 0.95,
    next: 4,
    twoHand: false,
    drop: 0,
  },
);

const HEAVY = 1;
/** Dodge rolls: from standing or walking, and from a run. */
const ROLL = 2;
const SPRINT_ROLL = 3;
/** The empty-handed set: hook (light), uppercut (heavy). */
const JAB = 4;
const POWER = 5;
const STAMINA_MAX = 100;
/** How long a press is remembered (seconds): while an attack runs, and otherwise. */
const BUFFER_HELD = 1.2;
const BUFFER = 0.6;
/** Stamina comes back this fast (per second), after a short pause. */
const REGEN = 38;
const REGEN_DELAY = 0.7;

export type Press = 'light' | 'heavy' | 'roll' | null;

// Struck: the sword-and-shield pack's impact (the Paladin's own). He can
// roll or strike again a little before he has quite straightened up.
ATTACKS.push({
  name: 'flinch',
  heavy: false,
  flinch: true,
  clip: 'impact',
  wristRoll: 50,
  dur: 0.7,
  free: 0.45,
  ahead: [0, 0, 1],
  side: [1, 0, 0],
  edge: 1,
  keys: [still(0.05), still(0.45)],
  hit: [-1, -1],
  lunge: [0, 0.1, 0],
  steps: [],
  cost: 0,
  damage: 0,
  chainAt: 0.4,
  next: 0,
  twoHand: false,
  drop: 0,
});
const FLINCH = ATTACKS.length - 1;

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
  /** Running (set each frame): a roll then is the sprinting one. */
  running = false;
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
    return !!a && this.t < (a.free ?? a.dur - 0.12);
  }

  /** Mid-roll, where no blow can land. */
  get invulnerable(): boolean {
    const f = this.attack?.iframes;
    return !!f && this.t >= f[0] && this.t <= f[1];
  }

  update(dt: number, press: Press) {
    if (press) {
      this.buffered = press;
      this.bufferAge = 0;
    } else if (this.buffered) {
      this.bufferAge += dt;
      // A press during an attack is kept until the next one can start (up
      // to BUFFER_HELD); otherwise (out of stamina, say) only for a moment.
      const cur = this.attack;
      const waiting = !!cur && this.t < cur.chainAt;
      if (this.bufferAge > (waiting ? BUFFER_HELD : BUFFER)) this.buffered = null;
    }

    const a = this.attack;
    if (a) {
      const was = this.t;
      this.t += dt;
      // The second cut can land too.
      if (a.hit2 && was < a.hit2[0] && this.t >= a.hit2[0]) this.hitDone = false;
      if (this.t >= a.dur) this.current = -1;
    }

    // Start the next swing if one is wanted and allowed now.
    if (this.buffered) {
      const cur = this.attack;
      const heavy = this.buffered === 'heavy';
      let next = -1;
      const [first, big] = this.unarmed ? [JAB, POWER] : [0, HEAVY];
      if (this.buffered === 'roll') {
        if (!cur || this.t >= cur.chainAt) next = this.running ? SPRINT_ROLL : ROLL;
      } else if (!cur) next = heavy ? big : first;
      else if (this.t >= cur.chainAt) next = heavy ? big : cur.heavy || cur.dodge || cur.flinch ? first : cur.next;
      if (next >= 0 && this.stamina > 0) {
        this.start(next);
        this.buffered = null;
      }
    }

    this.sinceSpend += dt;
    if (this.sinceSpend > REGEN_DELAY && !this.busy) this.stamina = Math.min(STAMINA_MAX, this.stamina + REGEN * dt);
  }

  /** Struck: he reels, whatever he was about is lost, and so is any press he had waiting. */
  flinch() {
    const spent = this.sinceSpend;
    this.start(FLINCH);
    this.sinceSpend = spent;
    this.buffered = null;
  }

  private start(i: number) {
    this.current = i;
    this.t = 0;
    this.serial++;
    this.hitDone = false;
    this.reach = 0;
    // As in the genre: you can swing with a little stamina left, going below zero.
    this.stamina = Math.max(-20, this.stamina - ATTACKS[i].cost);
    this.sinceSpend = 0;
  }

  /**
   * Extra step in (metres) for this swing, set as it starts: a punch closes
   * on an enemy standing just out of reach, before the fist arrives.
   */
  reach = 0;

  /** Forward speed (m/s) the swing carries the body at this moment. */
  lungeSpeed(): number {
    const a = this.attack;
    if (!a) return 0;
    // A bell-shaped push whose area is exactly d.
    const bell = (t0: number, t1: number, d: number) => {
      if (d === 0 || this.t < t0 || this.t > t1) return 0;
      const u = (this.t - t0) / (t1 - t0);
      return (d / (t1 - t0)) * (1 - Math.cos(u * Math.PI * 2));
    };
    const [t0, t1, d] = a.lunge;
    return bell(t0, t1, d) + bell(0.02, Math.max(0.12, a.hit[0]), this.reach);
  }

  get canHit(): boolean {
    const a = this.attack;
    if (!a || this.hitDone) return false;
    const [h0, h1] = a.hit2 && this.t >= a.hit2[0] ? a.hit2 : a.hit;
    return this.t >= h0 && this.t <= h1;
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
