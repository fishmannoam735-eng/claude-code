// DOM HUD: riveted copper score panel with extruded brass digits, tilt meter, gold
// banner cards (no camera moves), floating score pops, start / game-over cards.
const $ = (id) => document.getElementById(id);

export class Hud {
  constructor() {
    this.score = $('score'); this.ballEl = $('ballno'); this.mission = $('mission'); this.tiltBar = $('tiltbar').firstElementChild;
    this.panel = $('panel'); this.bannerEl = $('banner'); this.pops = $('pops'); this.alert = $('alert');
    this.shown = 0; this.target = 0;
    this.bannerQ = []; this.bannerT = 0;
    this.storyEl = $('story'); this.storyQ = []; this.storyT = 0;
    this.pagesEl = $('pages');
    this.goalEl = $('goal'); this.goalKey = ''; this.goalGot = -1;
    window.addEventListener('resize', () => this.placeGoal());
  }
  // The GOAL box: always says what to do next. Landscape: in the dark beside the table;
  // portrait: right under the score panel.
  setGoal(g) {
    const el = this.goalEl;
    if (!g) { if (this.goalKey) { el.classList.remove('on'); this.goalKey = ''; } return; }
    const key = [g.head, g.how, g.count, g.sub, g.blink, g.step].join('|');
    if (key !== this.goalKey) {
      this.goalKey = key; this.goalGot = -1;
      const pips = g.count && g.count <= 6 ? `<span class="gpips">${'<b></b>'.repeat(g.count)}</span>` : g.count ? '<span class="gbar"><i></i></span>' : '';
      el.innerHTML = `<div class="gt">${g.head}</div><div class="gl">GOAL${g.step ? ' · ' + g.step : ''}</div><div class="gh">${g.how}</div>` +
        (g.count ? `<div class="gp">${pips}<span class="gn"></span><span class="gs"></span></div><div class="gtime"><i></i></div>` : '') + (g.sub ? `<div class="gx">${g.sub}</div>` : '');
      el.classList.toggle('blink', !!g.blink);
      el.classList.add('on');
      this.placeGoal();
    }
    if (g.count) {
      if (g.got !== this.goalGot) {
        this.goalGot = g.got;
        el.querySelector('.gn').textContent = `${g.got} / ${g.count}`;
        const pips = el.querySelectorAll('.gpips b');
        pips.forEach((b, i) => b.classList.toggle('on', i < g.got));
        const bar = el.querySelector('.gbar i'); if (bar) bar.style.width = (100 * g.got / g.count).toFixed(1) + '%';
      }
      const t = el.querySelector('.gtime i');
      t.style.width = (100 * Math.max(0, g.left) / g.time).toFixed(1) + '%';
      t.classList.toggle('low', g.left < 10);
      const sEl = el.querySelector('.gs'); sEl.textContent = Math.ceil(Math.max(0, g.left)) + 's'; sEl.classList.toggle('low', g.left < 10);
    }
  }
  placeGoal() {
    const el = this.goalEl;
    el.style.top = innerWidth > innerHeight ? '' : Math.round(this.panel.getBoundingClientRect().bottom + 6) + 'px';
  }
  // two-line story card under the banner: a scene line, then who speaks (or a diary page)
  story(head, who, text, long = false) {
    if (this.storyQ.length > 1) this.storyQ.shift();
    this.storyQ.push({ head, who, text, long });
  }
  // the eight diary pages in the score panel: found ones glow, the next chapter breathes
  setPages(pages, cur) {
    this.pagesEl.innerHTML = Array.from({ length: 8 }, (_, i) => `<i class="${pages[i] ? 'got' : ''}${i === cur ? ' cur' : ''}"></i>`).join('');
  }
  setScore(v) { this.target = v; this.panel.classList.remove('bump'); void this.panel.offsetWidth; this.panel.classList.add('bump'); }
  setBall(n, balls = 3) { this.ballEl.textContent = n > 0 ? `BALL ${n} / ${balls}` : 'FREE PLAY'; }
  setMission(t) { this.mission.textContent = t; this.mission.style.opacity = t ? 1 : 0; }
  setTilt(v) {
    const k = Math.min(1, v / 3.2);
    this.tiltBar.style.width = (k * 100).toFixed(1) + '%';
    this.tiltBar.style.background = k < 0.5 ? '#4ade80' : k < 0.66 ? '#fbbf24' : '#ef4444';
  }
  flashAlert(text, cls, dur = 1.6) {
    const a = this.alert; a.textContent = text; a.className = 'show ' + cls;
    clearTimeout(this.alertTO); this.alertTO = setTimeout(() => (a.className = ''), dur * 1000);
  }
  banner(title, sub = '') {
    if (this.bannerQ.length > 2) this.bannerQ.shift();
    this.bannerQ.push({ title, sub });
  }
  pop(text, x, y, big = false, small = false) {
    const el = document.createElement('div');
    el.className = 'pop' + (big ? ' big' : '') + (small ? ' small' : '');
    el.textContent = text; el.style.left = x + 'px'; el.style.top = y + 'px';
    this.pops.appendChild(el);
    setTimeout(() => el.remove(), 1100);
  }
  update(dt) {
    // rolling score counter
    if (this.shown !== this.target) {
      const d = this.target - this.shown;
      this.shown = Math.abs(d) < 10 ? this.target : Math.round(this.shown + d * Math.min(1, dt * 12));
      this.score.textContent = this.shown.toLocaleString('en-US');
    }
    this.bannerT -= dt;
    if (this.bannerT <= 0 && this.bannerQ.length) {
      const b = this.bannerQ.shift();
      const el = this.bannerEl;
      el.innerHTML = `<div class="bt">${b.title}</div>${b.sub ? `<div class="bs">${b.sub}</div>` : ''}<i class="shine"></i>` + Array.from({ length: 14 }, (_, i) => `<b class="spark" style="--a:${(i / 14) * 360}deg;--d:${60 + (i % 3) * 30}px"></b>`).join('');
      el.className = ''; void el.offsetWidth; el.className = 'show';
      this.bannerT = this.bannerQ.length ? 1.4 : 2.5;
    }
    if (this.bannerT <= 0 && this.bannerEl.className === 'show') this.bannerEl.className = 'hide';
    this.storyT -= dt;
    if (this.storyT <= 0 && this.storyQ.length) {
      const s = this.storyQ.shift(), el = this.storyEl;
      const esc = (t) => String(t).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]);
      el.innerHTML = (s.head ? `<div class="sh">${esc(s.head)}</div>` : '') + `<div class="sl">${s.who ? `<b>${esc(s.who)}:</b> ` : ''}${esc(s.text)}</div>`;
      el.classList.toggle('diary', !!s.long);
      el.classList.remove('on'); void el.offsetWidth; el.classList.add('on');
      this.storyT = s.long ? 7 : 4.5;
    }
    if (this.storyT <= 0 && this.storyEl.classList.contains('on')) this.storyEl.classList.remove('on');
  }
  card(id, show) { $(id).classList.toggle('on', show); }
}
