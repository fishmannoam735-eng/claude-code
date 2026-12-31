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
  /** Another move pressed for can start after this time. */
  chainAt: number;
  /** The light attack that carries on from this one (by name); without it, the first again. */
  next?: string;
  /** Second hand joins the grip. */
  twoHand: boolean;
  /** Thrown with the fists (sword on the back); `strike` is the hand that lands. */
  unarmed?: boolean;
  strike?: 'Left' | 'Right' | 'Foot';
  /** Leaves the sword wherever it is, and uses no blade (a kick, a parry). */
  bare?: boolean;
  /** While a blow from in front is knocked aside (seconds into it). */
  parry?: [number, number];
  /** Breaks through an enemy who has stopped flinching, and drives him back this far (metres). */
  push?: number;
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
  /** A jump: it never hits, but a light or heavy attack can be made from it, `from`. */
  jump?: { light: string; heavy: string; fistLight: string; fistHeavy: string };
  /** While his feet are off the ground (seconds into it). */
  air?: [number, number];
  /** Struck in the air: the clip moves only what is above the hips; the hips and legs carry on with the jump he is in. */
  over?: boolean;
  /** How fast the swing goes at the cut itself (see swingPace): falling, he has his whole weight behind it. */
  through?: number;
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

/** What is the same for every attack played from a clip. */
const clipped = {
  ahead: [0, 0, 1] as [number, number, number],
  side: [1, 0, 0] as [number, number, number],
  edge: 1 as const,
  lunge: [0, 0.1, 0] as [number, number, number],
  steps: [],
  twoHand: false,
  drop: 0,
};
/** The clip takes over the body in the first moments, and lets go of it over the last. */
const hold = (dur: number, into = 0.08, out = 0.2) => [still(into), still(dur - out)];

export const ATTACKS: AttackDef[] = [
  // The light combo: down from the right shoulder, back up from the left,
  // then a spin into a leaping chop that lands on one knee.
  {
    ...clipped, name: 'light', heavy: false, clip: 'swordLight', wristRoll: 50,
    dur: 1.45, keys: hold(1.45), hit: [0.5, 0.72], cost: 18, damage: 12, chainAt: 0.8, next: 'light 2',
  },
  {
    ...clipped, name: 'light 2', lunge: [0, 0.3, 0.2], heavy: false, clip: 'swordBack', wristRoll: 70, skip: 0.4, rate: 1.1,
    dur: 1.1, keys: hold(1.1, 0.06), hit: [0.3, 0.52], cost: 18, damage: 14, chainAt: 0.62, next: 'light 3',
  },
  {
    ...clipped, name: 'light 3', lunge: [0.1, 0.6, 0.55], heavy: true, clip: 'swordHeavy', wristRoll: 70, skip: 0.5, rate: 1.3,
    dur: 1.45, keys: hold(1.45, 0.08, 0.22), hit: [0.6, 0.82], free: 1.25, cost: 24, damage: 26, chainAt: 1.1,
  },
  {
    // Heavy: the sword drawn back, a leap, and one great chop.
    ...clipped, name: 'heavy', lunge: [0.1, 0.55, 0.7], heavy: true, clip: 'swordChop', wristRoll: 50, rate: 1.25,
    dur: 1.5, keys: hold(1.5, 0.08, 0.22), hit: [0.55, 0.78], free: 1.3, cost: 34, damage: 30, chainAt: 1.15,
  },
  {
    // From a run: a cut across in passing, or a long leap.
    ...clipped, name: 'run light', heavy: false, clip: 'runSlash', wristRoll: 50, rate: 1.1,
    dur: 1.18, keys: hold(1.18, 0.06), hit: [0.36, 0.62], free: 0.95, cost: 20, damage: 18, chainAt: 0.8, next: 'light 2',
  },
  {
    ...clipped, name: 'run heavy', heavy: true, clip: 'runChop', wristRoll: 50, rate: 1.3,
    dur: 1.78, keys: hold(1.78, 0.06, 0.22), hit: [0.74, 0.98], free: 1.5, cost: 36, damage: 36, chainAt: 1.35,
  },
  {
    // Coming up out of a roll: low and quick.
    ...clipped, name: 'roll light', heavy: false, clip: 'swordLow', wristRoll: 70, skip: 0.15, rate: 1.15,
    dur: 1.05, keys: hold(1.05, 0.1, 0.25), hit: [0.28, 0.5], free: 0.85, cost: 16, damage: 14, chainAt: 0.62, next: 'light 2',
  },
  {
    // A kick: little harm, but it goes through any guard and drives him back.
    ...clipped, name: 'kick', heavy: true, bare: true, strike: 'Foot', clip: 'kick', wristRoll: 50, rate: 1.2,
    dur: 1.0, keys: hold(1.0), hit: [0.3, 0.52], push: 1.3, cost: 22, damage: 5, chainAt: 0.75,
  },
  {
    // Parry: the armoured forearm knocks the blade aside.
    ...clipped, name: 'parry', heavy: false, bare: true, parry: [0.06, 0.36], clip: 'parry', wristRoll: 50, rate: 1.7,
    dur: 0.72, keys: hold(0.72, 0.04, 0.16), hit: [-1, -1], cost: 12, damage: 0, chainAt: 0.5,
  },
  {
    // Straight up, or on the way he was walking. The legs come up under him.
    ...clipped, name: 'jump', heavy: false, bare: true, clip: 'jump', wristRoll: 50,
    dur: 0.96, keys: hold(0.96, 0.06, 0.16), hit: [-1, -1], air: [0.17, 0.73], free: 0.8, cost: 14, damage: 0, chainAt: 0.76,
    jump: { light: 'jump light', heavy: 'jump heavy', fistLight: 'jump cross', fistHeavy: 'jump hammer' },
  },
  {
    // From a run: two and a half metres.
    ...clipped, name: 'run jump', heavy: false, bare: true, clip: 'runJump', wristRoll: 50,
    dur: 0.82, keys: hold(0.82, 0.05, 0.12), hit: [-1, -1], air: [0.06, 0.73], free: 0.72, cost: 14, damage: 0, chainAt: 0.72,
    jump: { light: 'jump light', heavy: 'run jump heavy', fistLight: 'jump cross', fistHeavy: 'jump hammer' },
  },
  {
    // In the air: a quick cut across, the legs still in the jump.
    ...clipped, name: 'jump light', heavy: false, clip: 'swordLight', over: true, wristRoll: 50, skip: 0.3, rate: 1.2, through: 0.85,
    dur: 0.86, keys: hold(0.86, 0.06), hit: [0.15, 0.38], free: 0.66, cost: 14, damage: 20, chainAt: 0.6, next: 'light 2',
  },
  {
    // In the air: the sword goes up over his head and comes down with him behind it.
    ...clipped, name: 'jump heavy', heavy: true, clip: 'swordHeavy', wristRoll: 70, skip: 0.9, rate: 1.15, through: 0.85,
    dur: 1.3, keys: hold(1.3, 0.08, 0.22), hit: [0.3, 0.54], air: [0, 0.37], free: 1.08, cost: 28, damage: 38, chainAt: 0.95,
  },
  {
    // The same out of a running jump: higher, and further.
    ...clipped, name: 'run jump heavy', heavy: true, clip: 'runChop', wristRoll: 50, skip: 0.62, rate: 1.2, through: 0.85,
    dur: 1.4, keys: hold(1.4, 0.08, 0.22), hit: [0.34, 0.56], air: [0, 0.47], free: 1.18, cost: 32, damage: 42, chainAt: 1.05,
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
    next: 'roll light',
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
    next: 'roll light',
    twoHand: false,
    drop: 0,
  },
];

// Empty-handed: Mixamo's boxing clips, the same way. Jab, cross, hook; and
// the uppercut.

ATTACKS.push(
  {
    ...clipped, name: 'jab', heavy: false, unarmed: true, strike: 'Left', clip: 'jabCross', skip: 0.08,
    dur: 0.72, keys: hold(0.72, 0.06, 0.18), hit: [0.18, 0.34], cost: 9, damage: 6, chainAt: 0.36, next: 'cross',
  },
  {
    ...clipped, name: 'cross', heavy: false, unarmed: true, strike: 'Right', clip: 'jabCross', skip: 0.42,
    dur: 0.8, keys: hold(0.8, 0.05), hit: [0.08, 0.26], cost: 10, damage: 8, chainAt: 0.38, next: 'hook',
  },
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
    twoHand: false,
    drop: 0,
  },
);

// From a jump: a cross on the way down, and both his weight and his fist together.
ATTACKS.push(
  {
    ...clipped, name: 'jump cross', heavy: false, unarmed: true, strike: 'Right', clip: 'jabCross', over: true, skip: 0.36,
    dur: 0.86, keys: hold(0.86, 0.06), hit: [0.12, 0.34], free: 0.66, cost: 10, damage: 12, chainAt: 0.6, next: 'hook',
  },
  {
    ...clipped, name: 'jump hammer', heavy: true, unarmed: true, strike: 'Right', clip: 'swordHeavy', skip: 0.9, rate: 1.15,
    dur: 1.3, keys: hold(1.3, 0.08, 0.22), hit: [0.3, 0.5], air: [0, 0.37], free: 1.08, cost: 22, damage: 24, chainAt: 0.95,
  },
);

/**
 * The weight of a sword. The filmed swings are quick, light ones (the tip at
 * two or three times the speed of a real blade): here it takes a moment
 * longer to get going, comes round no faster than iron would, and is slow to
 * be stopped. This is how fast a swing's own time runs `t` seconds into it,
 * for cuts that land in the spans `hits`. `through`: at the cut itself.
 */
export function swingPace(t: number, hits: readonly (readonly [number, number])[], through = 0.6) {
  let w = 0;
  for (const [a, b] of hits) {
    const into = Math.min(1, Math.max(0, (t - (a - 0.16)) / 0.16));
    const out = Math.min(1, Math.max(0, (b + 0.2 - t) / 0.2));
    const k = Math.min(into, out);
    w = Math.max(w, k * k * (3 - 2 * k));
  }
  return 1 + (through - 1) * w;
}
/** A blade that has bitten drags for so long (seconds), at this share of its pace. */
export const BITE = 0.13;
export const DRAG = 0.45;

const STAMINA_MAX = 100;
/** The share of a move's cost he really pays. */
const EFFORT = 0.68;
/** How long a press is remembered (seconds): while an attack runs, and otherwise. */
const BUFFER_HELD = 1.2;
const BUFFER = 0.6;
/** Stamina comes back this fast (per second), after a short pause. */
const REGEN = 38;
const REGEN_DELAY = 0.6;
/**
 * Out of breath: once his stamina is spent he can only walk. No attack, no
 * parry, no roll and no running for a moment after that last move; as soon as
 * it begins to come back he can do anything again. A press this long before
 * that moment (seconds) is kept for it.
 */
const EAGER = 0.3;
/** Running costs this much a second while someone is fighting him. */
const RUN_COST = 7;

export type Press = 'light' | 'heavy' | 'roll' | 'jump' | 'parry' | 'kick' | null;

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
  twoHand: false,
  drop: 0,
});

const named = (n: string) => {
  const i = ATTACKS.findIndex((a) => a.name === n);
  if (i < 0) throw new Error(`no attack ${n}`);
  return i;
};
const FLINCH = named('flinch');
/** Moves each attack's `next` points to, looked up once. */
const NEXT = ATTACKS.map((a) => (a.next ? named(a.next) : -1));
/** For so long after a swing has ended, a light attack still carries on the combo (seconds). */
const COMBO_KEEP = 0.35;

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
  /** Grows with his endurance. */
  staminaMax = STAMINA_MAX;
  /** Out of breath (see BREATH). */
  winded = false;
  /** A press refused for want of breath, since the game last looked. */
  refused = false;
  /** Someone is fighting him: running tires him. */
  hunted = false;
  /** A press that came a little early, kept for the moment it can be used. */
  private buffered: Press = null;
  private bufferAge = 0;
  private sinceSpend = 99;
  /** The blade has met something and drags (seconds left). */
  bite = 0;
  /** How fast the swing's own time runs just now. */
  private pace = 1;
  /** The swing that has just ended, and how long ago, so that a press a little late still follows on. */
  private lastSwing = -1;
  private sinceSwing = 99;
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

  /** The jump he is in (or struck from), and how far into it he is. */
  private leapt = -1;
  private leaptAt = 0;
  /** Carried through the air this fast (metres a second), besides what the clip does. Set as he leaves the ground. */
  drift = 0;

  /** Striking from a jump: the jump going on underneath, and the time in it. */
  get under(): { clip: string; t: number } | null {
    const a = this.attack;
    return a?.over && this.leapt >= 0 ? { clip: ATTACKS[this.leapt].clip!, t: this.leaptAt + this.t } : null;
  }

  /** His feet are off the ground. */
  get airborne(): boolean {
    const a = this.attack;
    if (!a) return false;
    const [t, air] = a.over && this.leapt >= 0 ? [this.leaptAt + this.t, ATTACKS[this.leapt].air] : [this.t, a.air];
    return !!air && t >= air[0] && t < air[1];
  }

  /** In the moment of a parry where a blow is knocked aside. */
  get parrying(): boolean {
    const p = this.attack?.parry;
    return !!p && this.t >= p[0] && this.t <= p[1];
  }

  /** A blow has been turned: he can strike at once. */
  parried() {
    const a = this.attack;
    if (a) this.t = Math.max(this.t, a.chainAt);
    this.stamina = Math.min(this.staminaMax, this.stamina + 12);
    // It lifts him: he can always answer it.
    this.winded = false;
  }

  /** Mid-roll, where no blow can land. */
  get invulnerable(): boolean {
    const f = this.attack?.iframes;
    return !!f && this.t >= f[0] && this.t <= f[1];
  }

  update(dt: number, press: Press) {
    if (press && this.winded && (this.busy || this.sinceSpend < REGEN_DELAY - EAGER)) {
      this.refused = true;
      press = null;
    }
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
    this.bite = Math.max(0, this.bite - dt);
    if (a) {
      const sword = !a.dodge && !a.flinch && !a.strike && !a.bare;
      this.pace = sword ? swingPace(this.t, [a.hit], a.through) * (this.bite > 0 ? DRAG : 1) : 1;
      this.t += dt * this.pace;
      if (this.t >= a.dur) {
        this.lastSwing = this.current;
        this.sinceSwing = 0;
        this.current = -1;
      }
    } else this.sinceSwing += dt;

    // Start the next swing if one is wanted and allowed now.
    if (this.buffered) {
      const next = this.pick(this.buffered);
      if (next >= 0 && this.stamina > 0 && !this.winded) {
        this.start(next);
        this.buffered = null;
      }
    }

    // (Spent, he must first finish what he is doing.)
    if (!this.winded || !this.busy) this.sinceSpend += dt;
    if (this.running && this.hunted && !this.attack) this.spend(RUN_COST * dt);
    else if (this.sinceSpend > REGEN_DELAY && !this.busy) this.stamina = Math.min(this.staminaMax, this.stamina + REGEN * dt);
    if (this.stamina > 0) this.winded = false;
  }

  /** Use up breath; at nothing he is winded. */
  spend(n: number) {
    if (n <= 0) return;
    this.stamina = Math.max(0, this.stamina - n);
    this.sinceSpend = 0;
    if (this.stamina <= 0) {
      this.winded = true;
      this.buffered = null;
    }
  }

  /** The attack this press starts now, or -1 if it must wait. */
  private pick(press: Press): number {
    const cur = this.attack;
    // Off the ground, and long enough before he is down again: from the jump itself.
    if (cur?.jump && this.t > cur.air![0] - 0.03 && this.t < cur.air![1] - 0.2) {
      const j = cur.jump;
      if (press === 'light') return named(this.unarmed ? j.fistLight : j.light);
      if (press === 'heavy') return named(this.unarmed ? j.fistHeavy : j.heavy);
    }
    if (cur && this.t < cur.chainAt) return -1;
    const fast = this.running && !cur;
    if (press === 'roll') return named(this.running ? 'sprint roll' : 'roll');
    if (press === 'jump') return named(this.running ? 'run jump' : 'jump');
    if (press === 'parry' || press === 'kick') return named(press);
    if (press === 'heavy') return named(this.unarmed ? 'uppercut' : fast ? 'run heavy' : 'heavy');
    // Light: on along the combo, from the swing under way or one just over.
    const from = cur ? this.current : this.sinceSwing < COMBO_KEEP ? this.lastSwing : -1;
    const on = from >= 0 ? NEXT[from] : -1;
    if (on >= 0 && !!ATTACKS[on].unarmed === this.unarmed) return on;
    return named(this.unarmed ? 'jab' : fast ? 'run light' : 'light');
  }

  /** Struck: he reels, whatever he was about is lost, and so is any press he had waiting. */
  flinch() {
    const spent = this.sinceSpend;
    this.start(FLINCH);
    this.sinceSpend = spent;
    this.buffered = null;
  }

  private start(i: number) {
    if (this.attack?.jump) {
      this.leapt = this.current;
      this.leaptAt = this.t;
    } else this.leapt = -1;
    if (!this.airborne) this.drift = 0;
    this.current = i;
    this.t = 0;
    this.serial++;
    this.bite = 0;
    this.pace = 1;
    this.hitDone = false;
    this.reach = 0;
    // The last of it is enough for one more move, but that one leaves him winded.
    this.sinceSpend = 0;
    this.spend(ATTACKS[i].cost * EFFORT);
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
    return (bell(t0, t1, d) + bell(0.02, Math.max(0.12, a.hit[0]), this.reach) + (this.airborne ? this.drift : 0)) * this.pace;
  }

  get canHit(): boolean {
    const a = this.attack;
    if (!a || this.hitDone) return false;
    const [h0, h1] = a.hit;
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
