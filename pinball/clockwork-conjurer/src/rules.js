// Game rules for THE CLOCKWORK CONJURER. Listens to Table events, keeps score and
// modes, and emits UI events (banner, score pops, sounds, lights). No DOM.

import { CHAPTERS, FINALE, LOSE_LINE, ROMAN, SHOT_NAMES, DERBY_PAY, DERBY_LOSE_LINE, FLAME_SHOTS, FLAME_HOP, SHADOW_HOP, HEAD_SPINS, HEAD_MAX, POTION_COLOURS, HEART_SHOTS, HEART_HOP, WING_LINE } from './story.js';
const BALLS_PER_GAME = 5;   // (Noam 2026-12-12: five balls, to make the story easier)
const EXTRA_MAX = 1;   // Story: extra balls a game (from pages won)
export const AUTO_START = 8;
// The reactor's charge (its orb glows with it) opens the Containment scoop for one lock:
// what each shot adds (1 = full), and how fast it fades while it is not full
export const LOCKS = { need: 2 };   // locks for Overload multiball
export const CHARGE = { bumper: 0.02, ramp: 0.34, orbit: 0.25, shut: 0.12, fade: 0.003 };   // Story: s of play before a lit chapter opens by itself
const K = (v) => (v >= 1e6 ? (v / 1e6).toLocaleString('en-US') + 'M' : (v / 1000).toLocaleString('en-US') + 'K');

export class Game {
  constructor(table, opts = {}) {
    this.t = table;
    this.ui = [];
    this.rng = opts.rng ?? Math.random;
    this.clock = opts.clock ?? 1;   // the app's level: chapter clocks are longer on Easy, shorter on Hard
    this.stats = {};
    table.on((e) => this.onTable(e));
    this.reset();
    this.setStory({});
  }
  // Story mode carries on from the saved chapter with the pages already found; Arcade
  // starts at chapter 1 every game, and after the finale goes round again at double value.
  setStory({ mode = 'arcade', chapter = 0, pages = [] }) {
    this.playMode = mode;
    this.chapter = Math.max(0, Math.min(8, chapter | 0));   // 0-7 = chapters 1-8, 8 = the finale
    this.pages = Array.from({ length: 8 }, (_, i) => !!pages[i]);
    this.lap = 0;
    this.finaleTries = 0;
  }
  current() { return this.chapter < 8 ? CHAPTERS[this.chapter] : FINALE; }
  onUi(fn) { this.ui.push(fn); }
  out(type, data = {}) { for (const fn of this.ui) fn({ type, ...data }); }
  stat(k, n = 1) { this.stats[k] = (this.stats[k] ?? 0) + n; }

  reset() {
    this.score = 0;
    this.ball = 0;
    this.ballsTotal = BALLS_PER_GAME;   // Story: the first page won in a game adds an extra ball
    this.over = false;
    this.bonusX = 1;
    this.mission = null;
    this.locks = 0;
    this.multiball = false;
    this.jackpot = 250000;
    this.charge = 0;
    this.lockLit = false;   // Containment open: the reactor is fully charged
    this.lanes = [false, false, false];
    this.crystals = [false, false, false];
    this.runes = [false, false, false];
    this.spellLit = false;
    this.litT = 0;
    this.ballSave = 0;
    this.wingReady = true;   // Cinder's wing saves one outlane ball per chapter
    this.tiltMeter = 0;
    this.combo = 0;
    this.lastShot = -9;
    this.pendingLaunch = [];
    this.bonus = { bumpers: 0, ramps: 0, orbits: 0, spins: 0 };
    this.skillLane = 0;
    this.skillOpen = false;
    this.loopFrom = null;
  }

  start(story) {
    this.reset();
    this.setStory(story ?? {});
    if (this.playMode === 'story') this.spellLit = true;   // Story: every game begins with the chapter lit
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
    this.out('ball', { n: this.ball, of: this.ballsTotal });
  }

  add(pts, why, at) {
    if (this.t.tilted || this.over) return;
    this.score += pts;
    this.out('score', { pts, why, at, total: this.score });
  }

  shot(name, at, n = 1) {
    // combos: any two major shots within 3 s
    const now = this.t.time;
    if (now - this.lastShot < 3) {
      this.combo++;
      this.add(10000 * this.combo, 'COMBO ×' + (this.combo + 1), at);
      this.out('combo', { n: this.combo + 1 });
    } else this.combo = 0;
    this.lastShot = now;
    this.progress('major', 1, at);
    this.progress(name, n, at);
  }

  // ------------------------------------------------------------------ chapters
  startChapter(b) {
    const ch = this.current(), s = ch.steps[0];
    this.spellLit = false;
    this.mission = { ...ch, stepI: 0, need: s.need, count: s.count, label: s.label, got: 0, left: ch.time ? ch.time * this.clock : Infinity };
    const ready = this.beginStep(this.mission, s, b);
    if (ch.steps.some((s) => s.need === 'rune')) this.t.liftLit = true;   // the Ink Trial needs the lift
    const shuffle = () => { const a = [0, 1, 2]; for (let i = 2; i > 0; i--) { const j = Math.floor(this.rng() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
    if (ch.order) this.mission.order = shuffle();      // Ink Trial: the rune order
    if (ch.recipe) this.mission.recipe = [];           // Potion: the colours added to the vat so far
    if (ch.flame) this.lightFlame();                   // Lights Out: the first shot Cinder lights
    this.wingReady = true;
    if (ch.id === 'reactor') { this.locks = 0; this.out('locks', { n: 0 }); }
    if (ch.id === 'wind') { this.locks = 0; this.lockLit = false; this.charge = 0; this.out('locks', { n: 0 }); this.out('charge', { v: 0 }); }   // (no multiball in chapter I)
    if (ch.finale) { this.finaleTries++; this.launchMore(ch.balls - 1); this.ballSave = Math.max(this.ballSave, 10); }
    this.out('banner', { title: ch.title, sub: ch.finale ? 'THE FINALE' : 'CHAPTER ' + ROMAN[ch.n - 1] });
    this.out('story', { head: ch.beat, who: ch.start[0], text: ch.start[1] });
    this.out('missionStart', { m: this.mission });
    if (b) this.t.hold(b, 0.6);   // (the table already stood still for the introduction)
    this.stat('missionStart'); this.stat('chStart' + ch.n);
    if (ready) this.stepDone(this.mission, null);
  }

  // Lights Out: Cinder's flame moves to another of the six shots
  lightFlame() {
    const m = this.mission; if (!m) return;
    const free = FLAME_SHOTS.filter((s) => s !== m.lit);
    m.lit = free[Math.floor(this.rng() * free.length)]; m.flameT = FLAME_HOP;
    this.out('flame', { lit: m.lit });
  }
  // the Stillstorm: the storm's heart hops to another shot
  moveHeart() {
    const m = this.mission; if (!m) return;
    const free = HEART_SHOTS.filter((s) => s !== m.heart);
    m.heart = free[Math.floor(this.rng() * free.length)]; m.hopT = this.heartHop ?? HEART_HOP;
    this.out('heart', { at: m.heart });
  }
  // one of the six shots was made: it counts in Lights Out only while the flame lights it, and in
  // the Stillstorm only while the storm's heart hovers over it
  flameShot(name, at) {
    const m = this.mission;
    if (m?.need === 'heart' && m.heart === name) {
      this.out('heartHit', { at: name });
      this.add(100000 * 2 ** this.lap, "STORM'S HEART", at);
      this.progress('heart', 1, at);
      if (this.mission === m && m.need === 'heart') this.moveHeart();
      return;
    }
    this.tourShot(name, at);
    if (m?.need === 'shadow' && m.shadow === name) { this.out('shadowHit', { at: name }); this.add(50000, "THE STILL'S SHADOW", at); this.progress('shadow', 1, at); return; }
    if (!m || m.need !== 'flame' || m.lit !== name) return;
    this.progress('flame', 1, at);
    if (this.mission === m) this.lightFlame();
  }
  // a step begins (b: the ball that made the last shot, when known). True when it is already done
  // (Reactor Restart's charge, when the Containment is open already).
  //   tour: each of its shots once (in order when `order`); a failed chapter starts again from its first
  //   drop: the gear targets come back up; rune: the lift lights; shadow: the Still's shadow settles on a shot;
  //   derby: the ball waits in the Vault while the race is run, the horse as far ahead as it was wound
  beginStep(m, s, b) {
    if (s.need === 'tour') { m.shots = s.shots; m.order = !!s.order; m.each = s.each; m.save = s.save ?? 0; m.done = []; m.got = 0; }
    if (s.need === 'drop') { if (this.t.dropsDown?.() || this.t.main.drops.some((d) => !d.up)) this.dropReset = 0.05; }
    if (s.need === 'rune') this.t.liftLit = true;
    if (s.need === 'shadow') this.moveShadow();
    if (s.need === 'derby') {
      this.derbyBall = b ?? null;
      if (b) this.t.hold(b, 1e9);
      m.head = Math.min(HEAD_MAX, Math.floor((m.spins ?? 0) / HEAD_SPINS));
      this.out('derbyStart', { head: m.head });
    }
    return s.need === 'charged' && this.lockLit;
  }
  // Lights Out: the Still's shadow moves to another of the six shots
  moveShadow() {
    const m = this.mission; if (!m) return;
    const free = FLAME_SHOTS.filter((s) => s !== m.shadow && s !== m.lit);
    m.shadow = free[Math.floor(this.rng() * free.length)]; m.flameT = SHADOW_HOP;
    this.out('shadow', { at: m.shadow });
  }
  tourShot(name, at) {
    const m = this.mission;
    if (m?.need !== 'tour' || !m.shots.includes(name) || m.done.includes(name) || this.t.tilted) return;
    if (m.order && m.shots[m.done.length] !== name) return;   // (in order: only the next one counts)
    m.done.push(name);
    this.add(10000, SHOT_NAMES[name] ?? '', at);
    this.out('tourHit', { shot: name, n: m.done.length, of: m.count, id: m.id });
    if (m.save) this.ballSave = Math.max(this.ballSave, m.save);   // (chapter I: each lane found is 30 s of ball save)
    const next = m.order && m.shots[m.done.length];
    if (next && m.each) this.out('banner', { title: m.each + ' ' + m.done.length + ' OF ' + m.count, sub: 'NEXT · ' + SHOT_NAMES[next] + (m.save ? ' · BALL SAVE ' + m.save + 's' : '') });
    this.progress('tour', 1, at);
  }
  // the next rune of the Ink Trial (index into the Annex runes), or -1
  nextRune() { const m = this.mission; return m?.order && m.need === 'rune' ? m.order[m.got] ?? -1 : -1; }
  // the Potion's colours (crystal indexes) not yet in the vat ([] outside its crystal step)
  missingColours() { const m = this.mission; return m?.recipe && m.need === 'crystal' ? [0, 1, 2].filter((i) => !m.recipe.includes(i)) : []; }

  // one more of the shot the chapter's current step asks for
  progress(need, n, at) {
    const m = this.mission;
    if (!m || m.need !== need || this.t.tilted || this.over) return;
    m.got = Math.min(m.count, m.got + n);
    this.out('mission', { m });
    if (m.got >= m.count) this.stepDone(m, at);
  }
  // a step is complete: the next one begins (with its banner and line), or the chapter is won
  stepDone(m, at) {
    const next = m.steps[m.stepI + 1];
    if (next) {
      m.stepI++; m.need = next.need; m.count = next.count; m.label = next.label; m.got = 0;
      const ready = this.beginStep(m, next, this.vaultBall);
      if (m.actSave) this.ballSave = Math.max(this.ballSave, m.actSave);   // (some chapters: each new act is a few seconds of ball save)
      // (chapters II-VIII: no clock while the first acts are played; it starts with the final act, a short
      // countdown for the last shot (Noam 2026-12-14))
      const clockNow = m.lastTime && m.stepI === (m.clockStep ?? m.steps.length - 1);
      if (clockNow) { m.left = m.lastTime * this.clock; m.hurrySaid = m.tenSaid = false; }
      if (next.hint || clockNow) this.out('banner', { title: next.label, sub: (next.hint ?? '') + (clockNow ? (next.hint ? ' · ' : '') + Math.round(m.left) + ' SECONDS' : '') });
      if (next.line) this.out('story', { head: '', who: next.line[0], text: next.line[1] });
      this.out('act', { m });
      if (m.need === 'heart') this.moveHeart();
      if (ready) this.stepDone(m, at);
      return;
    }
    this.chapterWon(at);
  }

  chapterWon(at) {
    const m = this.mission, pts = m.reward * 2 ** this.lap;
    this.mission = null;
    this.add(pts, m.title, at);
    this.out('sound', { name: 'jingle' });
    this.stat('missionsDone'); this.stat('chWon' + m.n);
    if (m.finale) {
      this.out('banner', { title: 'THE STORM BREAKS', sub: K(pts) });
      this.out('story', { head: 'Isadora steps out of the grimoire.', who: m.win[0], text: m.win[1] });
      this.lap++; this.chapter = 0; this.finaleTries = 0;
      this.out('storyDone', { lap: this.lap });
      this.out('chapterWon', { next: 0, pages: this.pages.slice(), done: true });
      if (this.playMode === 'arcade') this.out('banner', { title: 'THE CLOCKS RUN AGAIN', sub: 'CHAPTER I AGAIN · VALUES ×' + 2 ** this.lap });
      return;
    }
    const i = m.n - 1;
    this.pages[i] = true;
    this.chapter = m.n;
    const extra = this.playMode === 'story' && this.ballsTotal < BALLS_PER_GAME + EXTRA_MAX;   // Story: a page won is an extra ball, one a game
    if (extra) { this.ballsTotal++; this.out('extraBall', { of: this.ballsTotal }); this.stat('extraBall'); }
    this.out('banner', { title: 'PAGE ' + ROMAN[i] + ' RETURNS', sub: K(pts) + (extra ? ' · EXTRA BALL' : '') });
    this.out('page', { i });
    this.out('story', { head: "Isadora's diary, page " + ROMAN[i], who: '', text: m.page, long: true });
    this.out('chapterWon', { next: this.chapter, pages: this.pages.slice() });
    // the next chapter is lit at once: the story runs on from one chapter to the next
    this.spellLit = true;
    if (this.chapter === 8) this.out('banner', { title: 'THE STILLSTORM GATHERS', sub: 'ALL EIGHT PAGES · SHOOT THE VAULT' });
    else this.out('banner', { title: 'CHAPTER ' + ROMAN[this.chapter] + ' IS LIT', sub: 'SHOOT THE VAULT' });
  }

  // the Midway Derby has finished (place 1-6): the Vault lets the ball go with a short ball save
  derbyResult(place) {
    const m = this.mission;
    if (m?.need !== 'derby') return;
    const at = { x: 90, y: 650 };   // (the Vault scoop)
    const b = this.derbyBall; this.derbyBall = null;
    if (b) this.t.hold(b, 0.6);
    this.ballSave = Math.max(this.ballSave, 5);
    this.stat('derbyPlace' + place);
    if (place === 1) { this.chapterWon(at); return; }
    this.mission = null;
    this.spellLit = true;
    this.stat('chLost' + m.n);
    const pay = (DERBY_PAY[place] ?? 0) * 2 ** this.lap;
    if (pay) this.add(pay, place === 2 ? 'SECOND PLACE' : 'THIRD PLACE', at);
    this.out('banner', { title: pay ? (place === 2 ? 'SECOND PLACE' : 'THIRD PLACE') : 'THE HORSES RUN ON', sub: (pay ? K(pay) + ' · ' : '') + 'THE CHAPTER STAYS LIT' });
    this.out('story', { head: '', who: DERBY_LOSE_LINE[0], text: DERBY_LOSE_LINE[1] });
    this.out('chapterLost', { n: m.n });
  }

  // the timer ran out (or the last ball drained): the page fades and the chapter stays lit
  chapterLost() {
    const m = this.mission;
    this.mission = null;
    this.stat('chLost' + m.n);
    const retry = !m.finale || this.finaleTries < 2;   // the finale gives one more try per game
    if (retry) this.spellLit = true;
    this.out('banner', { title: 'THE PAGE FADES', sub: m.finale ? (retry ? 'ONE MORE TRY AT THE VAULT' : 'THE STORM WAITS FOR THE NEXT GAME') : 'THE CHAPTER STAYS LIT' });
    this.out('story', { head: '', who: LOSE_LINE[0], text: LOSE_LINE[1] });
    this.out('chapterLost', { n: m.n });
  }

  // Multiball only where the story needs it (Noam): in Story, only Reactor Restart opens the
  // Containment (the finale brings its own second ball); in Arcade, everywhere but chapter I
  noMultiball() { return this.playMode === 'story' ? this.mission?.id !== 'reactor' : this.mission?.id === 'wind'; }
  chargeUp(v) {
    if (this.noMultiball()) { this.charge = Math.min(0.9, this.charge + v); this.out('charge', { v: this.charge }); return; }   // (the Containment stays shut)
    this.charge = Math.min(1, this.charge + v);
    this.out('charge', { v: this.charge });
    if (this.charge >= 1 && !this.lockLit && !this.multiball) {
      this.lockLit = true; this.stat('lockOpen');
      this.out('banner', { title: 'CONTAINMENT OPEN', sub: 'SHOOT THE REACTOR TO LOCK' });
      this.progress('charged', 1);
    }
  }

  update(dt) {
    if (this.ballSave > 0) this.ballSave -= dt;
    if (this.tiltMeter > 0) this.tiltMeter = Math.max(0, this.tiltMeter - 0.4 * dt);
    if (this.mission && this.mission.need !== 'derby') {
      const m = this.mission;
      if (!m.paused) {
        if (m.need === 'heart' && (m.hopT -= dt) <= 0) this.moveHeart();
        if (m.need === 'flame' && (m.flameT -= dt) <= 0) this.lightFlame();   // Cinder breathes again elsewhere
        if (m.need === 'shadow' && (m.flameT -= dt) <= 0) this.moveShadow();
        m.left -= dt;
      }
      if (m.need === 'tour' && m.shots.includes('lift') && !m.done.includes('lift')) this.t.liftLit = true;   // (the lesson needs the lift)
      if (m.left <= 0) this.chapterLost();
    }
    // Story: a lit chapter does not wait for the Vault shot for long; it opens by itself after
    // AUTO_START s of play (not the Derby, which needs the ball held in the Vault)
    // Chapter I never opens by itself: it begins only when the ball enters the Vault (the
    // visitor stumbling onto the workshop's mechanism, Noam 2026-12-15)
    const autoOk = this.playMode === 'story' && this.spellLit && !this.mission && this.chapter !== 0
      && !(this.chapter === 8 && this.finaleTries >= 2) && this.t.balls.some((b) => b.mode === 'play');
    this.litT = autoOk ? (this.litT ?? 0) + dt : 0;
    if (this.litT >= AUTO_START) { this.litT = 0; this.startChapter(null); }
    if (!this.lockLit) this.charge = Math.max(0, this.charge - CHARGE.fade * dt);   // (full stays full)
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
    // a lit chapter opens the Vault: its bank of drop targets goes down until the Vault is shot
    if (((this.spellLit && !this.mission) || this.mission?.need === 'vault') && this.dropReset == null && this.t.main.drops.some((d) => d.up)) {
      for (const d of this.t.main.drops) d.up = false;
      this.out('sound', { name: 'clack' });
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
        if (this.mission?.paused) this.mission.paused = false;
        break;
      case 'bumper':
        if (e.world === 'deck') { this.add(2000, '', at); break; }
        this.add(1000, '', at); this.bonus.bumpers++; this.stat('bumper');
        this.progress('bumper', 1, at);
        this.chargeUp(CHARGE.bumper);
        break;
      case 'sling': this.add(110, '', at); this.stat('sling'); break;
      case 'spinner': {
        this.add(150 * e.spins, '', at); this.bonus.spins += e.spins; this.stat('spins', e.spins);
        const m = this.mission;   // (the Derby: every turn before the race winds the horse)
        if (m?.derby && m.need !== 'derby') { const h0 = Math.floor((m.spins ?? 0) / HEAD_SPINS); m.spins = Math.min(HEAD_SPINS * HEAD_MAX, (m.spins ?? 0) + e.spins); const h1 = Math.floor(m.spins / HEAD_SPINS); if (h1 > h0) this.out('wound', { head: h1 }); }
        this.progress('spin', e.spins, at);
        break;
      }
      case 'standup': {
        if (e.world === 'deck') { this.rune(Number(e.id.slice(4)), at); break; }
        const i = Number(e.id.slice(7));
        this.add(5000, '', at);
        this.stat('crystal');
        this.flameShot('crystals', at);
        // Potion: each crystal pours its own colour into the vat; one already in it pours a colour still missing
        const miss = this.missingColours();
        if (miss.length) this.mission.recipe.push(miss.includes(i) ? i : miss[0]);
        this.progress('crystal', 1, at);
        if (!this.crystals[i]) { this.crystals[i] = true; this.out('light', { id: e.id, on: true }); }
        if (this.crystals.every(Boolean)) {
          this.crystals = [false, false, false];
          this.spellLit = true;
          this.t.kickbackLit = true;
          this.out('banner', { title: 'VAULT LIT', sub: 'SHOOT THE GRIMOIRE VAULT TO BEGIN' });
          this.out('lights', { crystals: true });
        }
        break;
      }
      case 'drop':
        this.add(3000, '', at); this.stat('drop'); this.progress('drop', 1, at);
        if (this.t.dropsDown()) { this.add(10000, 'VAULT OPEN', at); if (!this.mission) this.spellLit = true; this.out('banner', { title: 'VAULT OPEN', sub: this.mission ? 'THE GRIMOIRE AWAITS' : 'SHOOT THE VAULT TO BEGIN' }); }
        break;
      case 'sensor': this.sensor(e, at); break;
      case 'rampEnter': this.stat('rampTry'); break;
      case 'rampMade':
        this.add(25000, 'ALEMBIC RAMP', at); this.bonus.ramps++; this.stat('ramp');
        this.chargeUp(CHARGE.ramp);
        this.shot('ramp', at);
        this.flameShot('ramp', at);
        break;
      case 'saucer': this.saucer(e, at); break;
      case 'eject':
        if (e.id === 'vault') { for (const d of this.t.main.drops) d.up = false; this.dropReset = 1.0; }
        break;
      case 'liftStart':
        this.stat('lift'); this.tourShot('lift', at);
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
    // Cinder's wing: once per chapter, a ball heading down an outlane is saved (not when the
    // kickback will fire, nor when other balls are still in play). Cinder must be awake.
    if ((id === 'outlaneL' || id === 'outlaneR') && this.wingReady && this.pages[0] && this.ballSave <= 0 && !this.t.tilted
        && !(id === 'outlaneL' && this.t.kickbackLit) && this.liveBalls() === 1) {
      this.wingReady = false;
      this.ballSave = 3; this.wingCatch = true;
      this.out('wingSave', { side: id === 'outlaneL' ? 'left' : 'right' });
      this.out('banner', { title: "CINDER'S WING", sub: 'BALL SAVED' });
      this.out('story', { head: '', who: WING_LINE[0], text: WING_LINE[1] });
      this.stat('wingSave');
      return;
    }
    if (id.startsWith('lane')) {
      const i = 'LAB'.indexOf(id[4]);
      this.add(2500, '', at); this.stat('lane'); this.progress('lane', 1, at);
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
      this.chargeUp(CHARGE.orbit);
      const combo = id === 'orbitUpR' && this.t.time - (this.orbitLT ?? -9) < 4;   // left orbit, then right: counts double
      if (id === 'orbitUpL') this.orbitLT = this.t.time; else this.orbitLT = -9;
      this.shot('orbit', at, combo ? 2 : 1);
      this.flameShot(id === 'orbitUpL' ? 'orbitL' : 'orbitR', at);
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
    const want = this.nextRune();
    if (want < 0 || i === want) this.progress('rune', 1, at);
    else { this.out('banner', { title: 'WRONG RUNE', sub: 'HIT THE BLINKING RUNE' }); this.out('sound', { name: 'wrong' }); this.stat('runeWrong'); }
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
      this.stat('vault'); this.vaultBall = b;
      this.shot('vault', at);
      const flameHere = this.mission?.need === 'flame';
      this.flameShot('vault', at);
      if (flameHere) { this.add(15000, 'GRIMOIRE', at); return; }
      if (this.spellLit && !this.mission && !(this.chapter === 8 && this.finaleTries >= 2)) {
        this.startChapter(b);
      } else {
        this.add(15000, 'GRIMOIRE', at);
      }
      return;
    }
    if (e.id === 'lock') {
      this.stat('lock');
      this.shot('reactor', at);   // (a major shot; containment and jackpots count for chapter 8 below)
      this.flameShot('reactor', at);
      if (this.noMultiball()) { this.add(5000, '', at); return; }   // (no locks, so no multiball)
      if (this.multiball) {
        this.add(this.jackpot, 'JACKPOT', at);
        this.out('banner', { title: 'JACKPOT', sub: (this.jackpot / 1000) + 'K' });
        this.out('sound', { name: 'jackpot' });
        this.jackpot += 50000;
        this.t.hold(b, 1.0);
        this.stat('jackpot');
        this.progress('jackpot', 1, at);
        return;
      }
      // shut until the reactor is charged (Reactor Restart asks for its lock: open then)
      if (!this.lockLit && this.mission?.need !== 'lock') {
        this.add(5000, 'CHARGE THE REACTOR', at); this.stat('lockShut');
        this.chargeUp(CHARGE.shut);
        return;
      }
      this.lockLit = false; this.charge = 0; this.out('charge', { v: 0 });
      this.locks++;
      this.add(30000, 'CONTAINMENT ' + this.locks, at);
      const lockNeed = this.mission?.id === 'reactor' && this.mission.need === 'lock' ? this.mission.count - this.mission.got + this.locks - 1 : LOCKS.need;   // Reactor Restart: its own count
      this.progress('lock', 1, at);
      if (this.locks >= lockNeed) {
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
        if (this.mission?.overloadTime) this.mission.left += this.mission.overloadTime;
      } else {
        this.out('banner', { title: 'CONTAINMENT ' + this.locks + ' OF ' + LOCKS.need, sub: 'CHARGING THE REACTOR' });
      }
    }
  }

  drain(e) {
    this.stat('drain_' + e.where);
    const live = this.liveBalls();
    if (this.ballSave > 0 && !this.t.tilted) {
      if (this.wingCatch) this.wingCatch = false; else this.out('banner', { title: 'BALL SAVED', sub: '' });
      this.stat('saved');
      this.launchMore(1);
      return;
    }
    if (live > 0) {
      if (this.multiball && live === 1) { this.multiball = false; this.out('banner', { title: 'MULTIBALL OVER', sub: '' }); }
      return;
    }
    this.multiball = false;
    // a drained ball does not end the chapter: its clock waits and it goes on with the next ball
    // (only the last ball of the game ends it)
    const m = this.mission;
    if (m && (this.ball >= this.ballsTotal || m.need === 'derby')) this.chapterLost();
    else if (m) { m.paused = true; this.out('banner', { title: 'THE CHAPTER WAITS', sub: 'IT GOES ON WITH THE NEXT BALL' + (isFinite(m.left) ? ' · ' + Math.ceil(m.left) + 's LEFT' : '') }); }
    this.t.deckTime = 0;
    if (!this.t.tilted) {
      const bo = this.bonus;
      const pts = (bo.bumpers * 200 + bo.ramps * 5000 + bo.orbits * 4000 + bo.spins * 20) * this.bonusX;
      this.score += pts;
      this.out('bonus', { pts, x: this.bonusX, total: this.score });
    }
    this.stat('ballEnd');
    if (this.ball >= this.ballsTotal) {
      this.over = true;
      this.out('over', { score: this.score });
      return;
    }
    this.nextBall();
  }
}
