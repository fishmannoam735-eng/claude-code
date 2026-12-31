import * as THREE from 'three';
import { Enemy, EnemyModel, type KINDS } from './enemy';
import type { Player } from './player';
import type { Save } from './save';
import { ARENA, GATE } from './route';
import { BONFIRES, type Bonfire, type Site } from './site';
import { colliders } from './collision';
import { heightAt } from './terrain';

// The first level's rules: who stands where, resting at bonfires, the embers
// he gathers and drops, and the boss behind the fog.

/** Who stands guard, where, and the way he faces (0 looks towards +z). */
const POSTS: [keyof typeof KINDS, number, number, number][] = [
  // The road down from the ledge: one alone, then a pair.
  ['soldier', -27.5, 5.6, 1.6],
  ['soldier', -36.5, 1.6, 1.2],
  ['soldier', -38.6, 5.2, 1.7],
  // The ruined yard: a guard and his dead, and one at the way out.
  ['soldier', -45, -11.5, 0.7],
  ['guard', -47.8, -8.2, 0.9],
  ['soldier', -50.5, -3.4, 1.7],
  ['guard', -54, -19.5, 0.5],
  // The descent.
  ['soldier', -57.6, -29.5, 0.3],
  ['soldier', -60.4, -33, 0.4],
  // The bottom of the ravine: the strongest of them, and three more.
  ['soldier', -56.6, -46.2, 0.3],
  ['paladin', -61.5, -51.5, 0.1],
  ['guard', -66.4, -44.4, 0.6],
  ['soldier', -58, -55.5, 0.2],
  // The way up: the last of them stands before the hollow.
  ['guard', -66.6, -63.5, 0.4],
  ['soldier', -63.8, -66.5, 0.4],
  ['paladin', -69.6, -69.5, 0.4],
];
const BOSS = { x: ARENA.x - 1.2, z: ARENA.z - 6 };
/** Near enough to use (metres). */
const REACH = 2.1;
/** Going through the fog takes three seconds or so; longer than this and something holds him: give up. */
const PASS = 5;

export type LevelEvent = 'light' | 'rest' | 'seated' | 'slain' | 'gate' | 'gather' | 'burst' | 'won' | 'lost';
type Use = { text: string; go: () => void };

export class Level {
  readonly enemies: Enemy[] = [];
  boss: Enemy | null = null;
  /** What just happened, for sounds and banners; read and emptied each frame. */
  readonly events: LevelEvent[] = [];
  embers = 0;
  /** Lying where he last fell. */
  lost: { at: THREE.Vector3; count: number } | null = null;
  /** What he can do here, if anything. */
  use: Use | null = null;
  /** Resting: 0..1 how dark the screen is. */
  dark = 0;
  private restT = -1;
  private restAt: Bonfire | null = null;
  private passT = -1;
  private wasAlive = true;
  /** The fire he last rested at (its place among them), or -1. */
  private fire = -1;
  /** Nightshade is dead. */
  won = false;
  /** In the court with the boss. */
  inside = false;

  constructor(
    private player: Player,
    private site: Site,
  ) {}

  /** `models`: one for each kind. */
  populate(models: Record<keyof typeof KINDS, EnemyModel>) {
    for (const [type, x, z, f] of POSTS) {
      const e = new Enemy(models[type], type);
      e.place(x, z, f);
      this.enemies.push(e);
    }
    this.boss = new Enemy(models.boss, 'boss');
    this.boss.place(BOSS.x, BOSS.z, Math.atan2(GATE.x - BOSS.x, GATE.z - BOSS.z));
    this.enemies.push(this.boss);
    if (this.won) this.boss.bury();
  }

  /** Those he can turn to: not one still waiting behind the fog. */
  get targets() {
    return this.enemies.filter((e) => e !== this.boss || this.inside);
  }

  slain(e: Enemy) {
    this.embers += e.kind.embers;
    if (e.type === 'paladin') this.player.refill();
    this.events.push('slain');
    if (e !== this.boss) return;
    e.gone = true;
    this.inside = false;
    this.openCourt();
    this.events.push('won');
  }

  /** The fog lifts, and a fire waits where she stood. */
  private openCourt() {
    this.won = true;
    this.site.fog = 0;
    colliders.gateShut = false;
    const last = BONFIRES[2];
    last.hidden = false;
    colliders.circle(last.pos.x, last.pos.z, 0.55);
  }

  /** Where he would rise again. */
  get place() {
    return BONFIRES[this.fire]?.name ?? BONFIRES[0].name;
  }

  toSave(): Save {
    const l = this.lost;
    return {
      v: 1,
      embers: this.embers,
      lost: l && { x: +l.at.x.toFixed(2), z: +l.at.z.toFixed(2), count: l.count },
      lit: BONFIRES.map((b) => b.lit),
      fire: this.fire,
      growth: this.player.growth,
      won: this.won,
    };
  }

  /** Before play begins: as it was left, with him at his last fire. */
  resume(s: Save) {
    if (s.won) this.openCourt();
    // (The enemies may not be here yet: `populate` sees to it then.)
    if (s.won) this.boss?.bury();
    BONFIRES.forEach((b, i) => (b.lit ||= !b.hidden && !!s.lit[i]));
    this.embers = s.embers;
    if (s.lost) {
      const { x, z, count } = s.lost;
      this.lost = { at: new THREE.Vector3(x, heightAt(x, z), z), count };
      this.site.drop(this.lost.at);
    }
    this.player.grow(s.growth);
    const f = BONFIRES[s.fire];
    if (f?.lit) this.setCheckpoint(f);
    this.player.rise();
  }

  private rest(b: Bonfire) {
    this.restAt = b;
    this.restT = 0;
    this.player.hold = 1.7;
    this.events.push('rest');
  }

  private light(b: Bonfire) {
    b.lit = true;
    this.site.flare(b);
    this.setCheckpoint(b);
    this.player.hold = 0.9;
    this.player.restore();
    this.events.push('light');
  }

  private setCheckpoint(b: Bonfire) {
    this.fire = BONFIRES.indexOf(b);
    this.player.checkpoint = {
      x: b.pos.x + Math.sin(b.facing) * 1.5,
      z: b.pos.z + Math.cos(b.facing) * 1.5,
      facing: b.facing,
    };
  }

  /** Everyone back to his post. */
  private renew() {
    for (const e of this.enemies) e.reset();
    this.inside = false;
  }

  private findUse(): Use | null {
    const p = this.player;
    if (!p.alive || this.restT >= 0 || this.passT >= 0) return null;
    for (const b of BONFIRES) {
      if (b.hidden || Math.hypot(b.pos.x - p.pos.x, b.pos.z - p.pos.z) > REACH) continue;
      if (!b.lit) return { text: 'Light the bonfire', go: () => this.light(b) };
      if (this.enemies.some((e) => e.engaged && e.alive)) return null;
      return { text: 'Rest', go: () => this.rest(b) };
    }
    if (colliders.gateShut && !this.inside && this.boss) {
      const dx = p.pos.x - GATE.x;
      const dz = p.pos.z - GATE.z;
      const deep = dx * GATE.nx + dz * GATE.nz;
      if (deep < 0 && deep > -3 && Math.abs(-dx * GATE.nz + dz * GATE.nx) < GATE.half + 0.6)
        return {
          text: 'Walk through the fog',
          go: () => {
            this.passT = 0;
            // Straight for the middle of the gate, and on.
            p.walkTo = { x: GATE.x + GATE.nx * 2.6, z: GATE.z + GATE.nz * 2.6 };
            this.events.push('gate');
          },
        };
    }
    return null;
  }

  /** Before the hero and the enemies move. */
  update(dt: number, use: boolean) {
    const p = this.player;
    // He has fallen: what he carried lies there, and what lay before is gone.
    if (this.wasAlive && !p.alive) {
      this.lost = null;
      if (this.embers > 0) {
        const at = p.pos.clone();
        // In the court they wait outside the fog, not behind it.
        if (this.inside) at.set(GATE.x - GATE.nx * 2.4, 0, GATE.z - GATE.nz * 2.4);
        at.y = heightAt(at.x, at.z);
        this.lost = { at, count: this.embers };
        this.embers = 0;
      }
      this.site.drop(this.lost?.at ?? null);
      this.events.push('lost');
    }
    this.wasAlive = p.alive;
    if (p.respawned) this.renew();

    if (this.lost && p.alive && Math.hypot(this.lost.at.x - p.pos.x, this.lost.at.z - p.pos.z) < 1.3) {
      this.embers += this.lost.count;
      this.lost = null;
      this.site.drop(null);
      this.events.push('gather');
    }

    if (this.restT >= 0) {
      const was = this.restT;
      this.restT += dt;
      if (was < 0.75 && this.restT >= 0.75 && this.restAt) {
        p.restore();
        this.setCheckpoint(this.restAt);
        this.renew();
      }
      this.dark = Math.min(1, this.restT / 0.6, Math.max(0, (1.7 - this.restT) / 0.6));
      if (this.restT >= 1.7) {
        this.restT = -1;
        this.events.push('seated');
      }
    } else this.dark = 0;

    if (this.passT >= 0) {
      this.passT += dt;
      if (!p.walkTo || this.passT > PASS) {
        p.walkTo = null;
        this.passT = -1;
        const deep = (p.pos.x - GATE.x) * GATE.nx + (p.pos.z - GATE.z) * GATE.nz;
        if (deep > 0) {
          this.inside = true;
          this.boss?.wake();
        }
      }
    }

    this.use = this.findUse();
    if (use && !p.combat.busy) this.use?.go();
  }

  /** After they have moved: no two in one place, and one attack at a time. */
  settle(before: number[]) {
    const all = this.enemies;
    all.forEach((e, i) => {
      if (e.swings !== before[i]) for (const o of all) if (o !== e) o.turn = 0;
      if (e.erupted) this.events.push('burst');
      if (!e.alive || !e.root.visible) return;
      for (let j = i + 1; j < all.length; j++) {
        const o = all[j];
        if (!o.alive || !o.root.visible) continue;
        const dx = o.pos.x - e.pos.x;
        const dz = o.pos.z - e.pos.z;
        const d = Math.hypot(dx, dz);
        if (d >= 1.15 || d < 1e-4) continue;
        const by = (1.15 - d) / 2 / d;
        e.nudge(-dx * by, -dz * by);
        o.nudge(dx * by, dz * by);
      }
    });
  }
}
