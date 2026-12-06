// Game rules for THE CLOCKWORK CONJURER. Listens to Table events, keeps score and
// modes, and emits UI events (banner, score pops, sounds, lights). No DOM.

export const MISSIONS = [
  { id: 'fire', title: 'FIRE SPELL', sub: 'SHOOT THE ALEMBIC RAMP ×3', need: 'ramp', count: 3, reward: 100000 },
  { id: 'frost', title: 'FROST SPELL', sub: 'SHOOT THE ORBITS ×3', need: 'orbit', count: 3, reward: 150000 },
  { id: 'storm', title: 'STORM SPELL', sub: 'CHARGE THE COILS ×25', need: 'bumper', count: 25, reward: 200000 },
];
const MISSION_TIME = 45;
const BALLS_PER_GAME = 3;

export class Game {
  constructor(table, opts = {}) {
    this.t = table;
    this.ui = [];
    this.rng = opts.rng ?? Math.random;
    this.stats = {};
    table.on((e) => this.onTable(e));
    this.reset();
  }
  onUi(fn) { this.ui.push(fn); }
  out(type, data = {}) { for (const fn of this.ui) fn({ type, ...data }); }
  stat(k, n = 1) { this.stats[k] = (this.stats[k] ?? 0) + n; }

  reset() {
    this.score = 0;
    this.ball = 0;
    this.over = false;
    this.bonusX = 1;
    this.mission = null;
    this.missionIdx = 0;
    this.locks = 0;
    this.multiball = false;
    this.jackpot = 250000;
    this.charge = 0;
    this.lanes = [false, false, false];
    this.crystals = [false, false, false];
    this.runes = [false, false, false];
    this.spellLit = false;
    this.ballSave = 0;
    this.tiltMeter = 0;
    this.combo = 0;
    this.lastShot = -9;
    this.pendingLaunch = [];
    this.bonus = { bumpers: 0, ramps: 0, orbits: 0, spins: 0 };
    this.skillLane = 0;
    this.skillOpen = false;
    this.loopFrom = null;
  }

  start() {
    this.reset();
    this.t.balls.length = 0;
    this.t.kickbackLit = true;
    this.nextBall();
    this.out('start');
  }

  nextBall() {
    this.ball++;
    this.t.tilted = false;
    this.tiltMeter = 0;
    this.t.liftLit = true;
    this.bonus = { bumpers: 0, ramps: 0, orbits: 0, spins: 0 };
    this.skillLane = Math.floor(this.rng() * 3);
    this.skillOpen = true;
    this.t.resetDrops();
    this.t.addBall();
    this.out('ball', { n: this.ball });
  }

  add(pts, why, at) {
    if (this.t.tilted || this.over) return;
    this.score += pts;
    this.out('score', { pts, why, at, total: this.score });
  }

  shot(name, at) {
    // combos: any two major shots within 3 s
    const now = this.t.time;
    if (now - this.lastShot < 3) {
      this.combo++;
      this.add(10000 * this.combo, 'COMBO ×' + (this.combo + 1), at);
      this.out('combo', { n: this.combo + 1 });
    } else this.combo = 0;
    this.lastShot = now;
    if (this.mission && this.mission.need === name) this.missionProgress(at);
  }

  missionProgress(at) {
    const m = this.mission;
    m.got++;
    this.out('mission', { m });
    if (m.got >= m.count) {
      this.add(m.reward, m.title + ' COMPLETE', at);
      this.out('banner', { title: m.title + ' CAST!', sub: (m.reward / 1000) + 'K' });
      this.out('sound', { name: 'jingle' });
      this.stat('missionsDone');
      this.mission = null;
    }
  }

  chargeUp(v) {
    this.charge = Math.min(1, this.charge + v);
    this.out('charge', { v: this.charge });
  }

  update(dt) {
    if (this.ballSave > 0) this.ballSave -= dt;
    if (this.tiltMeter > 0) this.tiltMeter = Math.max(0, this.tiltMeter - 0.4 * dt);
    if (this.mission) {
      this.mission.left -= dt;
      if (this.mission.left <= 0) { this.out('banner', { title: 'SPELL FIZZLED', sub: '' }); this.mission = null; }
    }
    this.charge = Math.max(0, this.charge - 0.004 * dt);
    if (this.pendingLaunch.length) {
      const p = this.pendingLaunch[0];
      p.wait -= dt;
      if (p.wait <= 0 && !this.t.balls.some((b) => b.mode === 'shooter')) {
        this.pendingLaunch.shift();
        this.t.addBall();
        this.t.autoLaunch(0.9 + this.rng() * 0.1);
      }
    }
    // ball search: a ball sitting still somewhere it should not
    for (const b of this.t.balls) {
      if ((b.mode === 'play' || b.mode === 'deck') && b.still > 5) {
        b.still = 0;
        this.stat('stuck');
        this.out('stuck', { x: b.x, y: b.y, world: b.mode });
        b.vx += (this.rng() - 0.5) * 300; b.vy += 250;
        if (b.mode === 'play' && b.x > 40 && b.x < 156 && b.y > 584 && b.y < 708) for (const d of this.t.main.drops) d.up = false; // trapped behind the bank
      }
    }
    // drop targets come back once nobody is in the vault pocket
    if (this.dropReset != null) {
      this.dropReset -= dt;
      const inPocket = this.t.balls.some((b) => (b.mode === 'play' || b.mode === 'held') && b.x > 40 && b.x < 156 && b.y > 584 && b.y < 708);
      if (this.dropReset <= 0 && !inPocket) { this.t.resetDrops(); this.dropReset = null; }
    }
  }

  nudge(kind) {
    if (this.over || this.t.tilted) return;
    const dx = kind === 'left' ? 190 : kind === 'right' ? -190 : 0;
    this.t.nudge(dx, 250);
    this.tiltMeter += 1;
    if (this.tiltMeter >= 3.2) {
      this.t.tilted = true;
      this.ballSave = 0;
      this.out('tilt');
    } else if (this.tiltMeter >= 2.1) this.out('danger');
  }

  launchMore(n) {
    for (let i = 0; i < n; i++) this.pendingLaunch.push({ wait: 0.9 + i * 1.1 });
  }

  liveBalls() { return this.t.balls.filter((b) => b.mode !== 'gone').length + this.pendingLaunch.length; }

  onTable(e) {
    if (this.over) return;
    const at = e.ball ? { x: e.ball.x, y: e.ball.y, h: e.ball.h, world: e.world } : undefined;
    switch (e.type) {
      case 'launch':
        this.ballSave = Math.max(this.ballSave, 8);
        break;
      case 'bumper':
        if (e.world === 'deck') { this.add(2000, '', at); break; }
        this.add(1000, '', at); this.bonus.bumpers++; this.stat('bumper');
        if (this.mission?.need === 'bumper') this.missionProgress(at);
        this.chargeUp(0.006);
        break;
      case 'sling': this.add(110, '', at); this.stat('sling'); break;
      case 'spinner': this.add(150 * e.spins, '', at); this.bonus.spins += e.spins; this.stat('spins', e.spins); break;
      case 'standup': {
        if (e.world === 'deck') { this.rune(Number(e.id.slice(4)), at); break; }
        const i = Number(e.id.slice(7));
        this.add(5000, '', at);
        this.stat('crystal');
        if (!this.crystals[i]) { this.crystals[i] = true; this.out('light', { id: e.id, on: true }); }
        if (this.crystals.every(Boolean)) {
          this.crystals = [false, false, false];
          this.spellLit = true;
          this.t.kickbackLit = true;
          this.out('banner', { title: 'SPELL READY', sub: 'OPEN THE GRIMOIRE VAULT' });
          this.out('lights', { crystals: true });
        }
        break;
      }
      case 'drop':
        this.add(3000, '', at); this.stat('drop');
        if (this.t.dropsDown()) { this.add(10000, 'VAULT OPEN', at); if (!this.mission) this.spellLit = true; this.out('banner', { title: 'VAULT OPEN', sub: this.mission ? 'THE GRIMOIRE AWAITS' : 'SPELL LIT AT THE VAULT' }); }
        break;
      case 'sensor': this.sensor(e, at); break;
      case 'rampEnter': this.stat('rampTry'); break;
      case 'rampMade':
        this.add(25000, 'ALEMBIC RAMP', at); this.bonus.ramps++; this.stat('ramp');
        this.chargeUp(0.12);
        this.shot('ramp', at);
        break;
      case 'saucer': this.saucer(e, at); break;
      case 'eject':
        if (e.id === 'vault') { for (const d of this.t.main.drops) d.up = false; this.dropReset = 1.0; }
        break;
      case 'liftStart':
        this.stat('lift');
        this.out('banner', { title: "THE ENCHANTER'S ANNEX", sub: 'INSCRIBE THE RUNES · 30 SECONDS' });
        break;
      case 'deckEnter': this.add(10000, '', at); this.deckStart = this.t.time; break;
      case 'deckTimeout': this.out('banner', { title: 'INK RUNS DRY', sub: '' }); break;
      case 'deckDrain': this.stat('deckTime', this.t.time - (this.deckStart ?? this.t.time)); break;
      case 'pipeExit': this.t.liftLit = false; break;
      case 'kickback': this.out('banner', { title: 'SPRINGWORK BOOT!', sub: '' }); this.stat('kickback'); break;
      case 'drain': this.drain(e); break;
      case 'flip':
        if (e.up && (e.id === 'L' || e.id === 'R')) this.laneChange(e.id === 'R' ? 1 : -1);
        break;
    }
  }

  laneChange(d) {
    const l = this.lanes;
    this.lanes = d > 0 ? [l[2], l[0], l[1]] : [l[1], l[2], l[0]];
    if (this.skillOpen && this.t.balls.some((b) => b.mode === 'shooter')) this.skillLane = (this.skillLane + d + 3) % 3;
    this.out('lanes', { lanes: this.lanes, skill: this.skillOpen ? this.skillLane : -1 });
  }

  sensor(e, at) {
    const id = e.id;
    if (id.startsWith('lane')) {
      const i = 'LAB'.indexOf(id[4]);
      this.add(2500, '', at); this.stat('lane');
      if (this.skillOpen && e.ball && this.t.time - (e.ball.born ?? 0) < 12) {
        this.skillOpen = false;
        if (i === this.skillLane) { this.add(50000, 'SKILL SHOT', at); this.out('banner', { title: 'SKILL SHOT', sub: '50K' }); this.stat('skill'); }
      }
      this.lanes[i] = true;
      if (this.lanes.every(Boolean)) {
        this.lanes = [false, false, false];
        this.bonusX = Math.min(6, this.bonusX + 1);
        this.t.liftLit = true;
        this.out('banner', { title: 'BONUS ×' + this.bonusX, sub: 'ANNEX LIFT LIT' });
      }
      this.out('lanes', { lanes: this.lanes, skill: -1 });
      return;
    }
    if (id === 'orbitUpL' || id === 'orbitUpR') {
      this.skillOpen = false;
      this.add(15000, id === 'orbitUpL' ? 'AETHER LOOP' : 'CHIMNEY FLUE', at);
      this.bonus.orbits++; this.stat(id);
      this.chargeUp(0.08);
      this.shot('orbit', at);
      this.loopFrom = { side: id === 'orbitUpL' ? 'L' : 'R', t: this.t.time };
      return;
    }
    if (id === 'orbitDownR' || id === 'orbitDownL') {
      const want = id === 'orbitDownR' ? 'L' : 'R';
      if (this.loopFrom && this.loopFrom.side === want && this.t.time - this.loopFrom.t < 2.5) {
        this.add(10000, 'FULL LOOP', at); this.stat('fullLoop');
      }
      this.loopFrom = null;
      return;
    }
    if (id === 'deckLoopUp') { this.deckLoopT = this.t.time; return; }
    if (id === 'deckLoopTop' && this.t.time - (this.deckLoopT ?? -9) < 1.5) {
      this.add(20000, 'QUILL LOOP', at); this.stat('deckLoop'); this.lightNextRune(at);
    }
  }

  rune(i, at) {
    this.add(15000, '', at);
    this.stat('rune');
    if (!this.runes[i]) { this.runes[i] = true; this.out('rune', { i, on: true }); }
    this.checkRunes(at);
  }
  lightNextRune(at) {
    const i = this.runes.indexOf(false);
    if (i >= 0) { this.runes[i] = true; this.out('rune', { i, on: true }); this.checkRunes(at); }
  }
  checkRunes(at) {
    if (!this.runes.every(Boolean)) return;
    this.runes = [false, false, false];
    this.add(500000, 'ENCHANTMENT COMPLETE', at);
    this.out('banner', { title: 'ENCHANTMENT COMPLETE', sub: 'SUPER JACKPOT 500K' });
    this.out('sound', { name: 'jackpot' });
    this.out('runes', { reset: true });
    this.stat('enchant');
  }

  saucer(e, at) {
    const b = e.ball;
    if (e.id === 'inkwell') {
      this.add(25000, 'INKWELL', at); this.lightNextRune(at); this.stat('inkwell');
      return;
    }
    if (e.id === 'vault') {
      this.stat('vault');
      this.shot('vault', at);
      if (this.spellLit && !this.mission) {
        this.spellLit = false;
        const m = MISSIONS[this.missionIdx++ % MISSIONS.length];
        this.mission = { ...m, got: 0, left: MISSION_TIME };
        this.out('banner', { title: m.title, sub: m.sub });
        this.out('missionStart', { m: this.mission });
        this.t.hold(b, 2.6);
        this.stat('missionStart');
      } else {
        this.add(15000, 'GRIMOIRE', at);
      }
      return;
    }
    if (e.id === 'lock') {
      this.stat('lock');
      this.shot('lock', at);
      if (this.multiball) {
        this.add(this.jackpot, 'JACKPOT', at);
        this.out('banner', { title: 'JACKPOT', sub: (this.jackpot / 1000) + 'K' });
        this.out('sound', { name: 'jackpot' });
        this.jackpot += 50000;
        this.t.hold(b, 1.0);
        this.stat('jackpot');
        return;
      }
      this.locks++;
      this.chargeUp(0.2);
      this.add(30000, 'CONTAINMENT ' + this.locks, at);
      if (this.locks >= 3) {
        this.locks = 0;
        this.multiball = true;
        this.jackpot = 250000;
        this.t.hold(b, 2.2);
        this.out('overload');
        this.out('banner', { title: 'OVERLOAD!', sub: 'MULTIBALL · LOCK = JACKPOT' });
        this.ballSave = 12;
        this.launchMore(2);
        this.stat('multiball');
        this.charge = 0;
      } else {
        this.out('banner', { title: 'CONTAINMENT ' + this.locks + ' OF 3', sub: 'CHARGING THE REACTOR' });
      }
    }
  }

  drain(e) {
    this.stat('drain_' + e.where);
    const live = this.liveBalls();
    if (this.ballSave > 0 && !this.t.tilted) {
      this.out('banner', { title: 'BALL SAVED', sub: '' });
      this.stat('saved');
      this.launchMore(1);
      return;
    }
    if (live > 0) {
      if (this.multiball && live === 1) { this.multiball = false; this.out('banner', { title: 'MULTIBALL OVER', sub: '' }); }
      return;
    }
    this.multiball = false;
    this.mission = null;
    this.t.deckTime = 0;
    if (!this.t.tilted) {
      const bo = this.bonus;
      const pts = (bo.bumpers * 200 + bo.ramps * 5000 + bo.orbits * 4000 + bo.spins * 20) * this.bonusX;
      this.score += pts;
      this.out('bonus', { pts, x: this.bonusX, total: this.score });
    }
    this.stat('ballEnd');
    if (this.ball >= BALLS_PER_GAME) {
      this.over = true;
      this.out('over', { score: this.score });
      return;
    }
    this.nextBall();
  }
}
