// Balance pass (Stage C step 5) with the "average player" bot (sim/bot.mjs AVERAGE).
//   node sim/balance.mjs chapter <1-9> [games]   win rate of one chapter (games start at it)
//   node sim/balance.mjs story [stories]         games needed to finish the story (max 12)
import { runGame } from './bot.mjs';

const [mode, a, b] = process.argv.slice(2);
// OVR='{"5":{"time":300,"counts":[3,2],"actSave":20}}' tries other values (any mode)
{
  const { CHAPTERS, FINALE } = await import('../src/story.js');
  for (const [n, o] of Object.entries(JSON.parse(process.env.OVR || '{}'))) {
    const ch = +n === 9 ? FINALE : CHAPTERS[+n - 1];
    if (o.time) ch.time = o.time;
    if (o.lastTime) ch.lastTime = o.lastTime;
    if (o.actSave) ch.actSave = o.actSave;
    (o.counts ?? []).forEach((k, i) => { if (k) ch.steps[i].count = k; });
    (o.needs ?? []).forEach((k, i) => { if (k) ch.steps[i].need = k; });
  }
}
if (mode === 'chapter') {
  const c = +a, N = +b || 30;
  let start = 0, won = 0, to = 0, time = 0;
  for (let i = 0; i < N; i++) {
    const r = runGame(7000 + c * 1000 + i, { average: true, story: { mode: 'story', chapter: c - 1, pages: Array.from({ length: c - 1 }, () => true) } });
    start += r.stats['chStart' + c] ?? 0; won += r.stats['chWon' + c] ?? 0; if (r.timedOut) to++; time += r.time;
  }
  console.log(`chapter ${c}: ${won} won of ${start} tries (${start ? Math.round((100 * won) / start) : 0}%)  ${(start / N).toFixed(1)} tries a game  avg game ${Math.round(time / N)} s  timeouts ${to}`);
} else if (mode === 'story') {
  const S = +a || 10, from = +b || 0, games = [];   // story <stories> [first story number]
  for (let s = from; s < from + S; s++) {
    let story = { mode: 'story', chapter: 0, pages: [] }, n = 0, done = false;
    const per = {};
    while (!done && n < 40) {
      n++;
      const r = runGame(90000 + s * 100 + n, { average: true, story });
      for (const [k, v] of Object.entries(r.stats)) if (/^ch(Start|Won)/.test(k)) per[k] = (per[k] ?? 0) + v;
      done = (r.stats.chWon9 ?? 0) > 0;
      story = { mode: 'story', chapter: r.chapter, pages: r.pages };
    }
    games.push(done ? n : 99);
    console.log(`story ${s + 1}: ${done ? 'finished in ' + n + ' games' : 'not finished in 40 games, reached chapter ' + (story.chapter + 1)}  ` + [1, 2, 3, 4, 5, 6, 7, 8, 9].map((c) => `${c}:${per['chWon' + c] ?? 0}/${per['chStart' + c] ?? 0}`).join(' '));
  }
  games.sort((x, y) => x - y);
  console.log('games to finish:', games.join(' '), ' median', games[games.length >> 1]);
}

// node sim/balance.mjs attempt <1-9> [games]: starts the chapter as soon as a ball is in play,
// with a long clock, and records when each shot of it was made; then prints, for each count, the
// chance to reach it within 30/45/60/75/90 s (a drained ball ends the try).
if (mode === 'attempt') {
  const { Table, DT } = await import('../src/physics.js');
  const { Game } = await import('../src/rules.js');
  const { mulberry32, Bot } = await import('../src/bot.js');
  const { AVERAGE, wanted, aimFor } = await import('./bot.mjs');
  const c = +a, N = +b || 40, runs = [];
  for (let i = 0; i < N; i++) {
    const rng = mulberry32(31000 + c * 1000 + i), t = new Table({ rng }), g = new Game(t, { rng });
    const bot = new Bot(t, rng, AVERAGE); bot.want = () => wanted(g, t); bot.aimFor = aimFor;
    g.onUi((u) => { if (u.type === 'derbyStart') g.derbyResult(1); });
    g.start({ mode: 'story', chapter: c - 1, pages: Array.from({ length: c - 1 }, () => true) });
    let started = false, t0 = 0; const hits = [];
    let lastGot = 0, lastStep = 0, idx = 0;
    while (!g.over && t.time < 900) {
      for (let k = 0; k < 24; k++) { bot.tick(DT); t.step(); }
      g.update(24 * DT);
      if (!started && t.balls.some((q) => q.mode === 'play')) {
        started = true; t0 = t.time; g.spellLit = true; g.startChapter(null); g.mission.left = 600;
      }
      const m = g.mission;
      if (started && m) {
        if (m.stepI !== lastStep) { while (idx < m.stepI * 100) idx++; lastStep = m.stepI; lastGot = 0; }
        while (lastGot < m.got) { lastGot++; hits.push([m.stepI, lastGot, t.time - t0]); }
      }
      if (started && !m) { if ((g.stats['chWon' + c] ?? 0) > 0) hits.push(['won', 0, t.time - t0]); break; }
    }
    runs.push(hits);
  }
  const T = [30, 45, 60, 75, 90];
  const keys = [...new Set(runs.flat().map(([s, n]) => s + ':' + n))];
  console.log(`chapter ${c}, ${N} tries. chance to have made the shot by time T:`);
  console.log('step:count'.padEnd(12) + T.map((x) => String(x).padStart(6)).join(''));
  for (const k of keys) {
    const row = T.map((x) => runs.filter((h) => h.some(([s, n, tm]) => s + ':' + n === k && tm <= x)).length / N);
    console.log(k.padEnd(12) + row.map((v) => (Math.round(v * 100) + '%').padStart(6)).join(''));
  }
}

// node sim/balance.mjs try <1-9> [games]: one try of the chapter with its real clock and counts,
// started as soon as a ball is in play. OVR='{"2":{"time":60,"counts":[2]}}' tries other values.
if (mode === 'try') {
  const { Table, DT } = await import('../src/physics.js');
  const { Game } = await import('../src/rules.js');
  const { mulberry32, Bot } = await import('../src/bot.js');
  const { AVERAGE, wanted, aimFor } = await import('./bot.mjs');
  const ovr = JSON.parse(process.env.OVR || '{}');
  const c = +a, N = +b || 60; let won = 0, time = 0; const setTimeout0 = [];
  for (let i = 0; i < N; i++) {
    const rng = mulberry32(51000 + c * 1000 + i), t = new Table({ rng }), g = new Game(t, { rng });
    const bot = new Bot(t, rng, AVERAGE); bot.want = () => wanted(g, t); bot.aimFor = aimFor;
    g.start({ mode: 'story', chapter: c - 1, pages: Array.from({ length: c - 1 }, () => true) });
    if (ovr[c]?.hop) g.heartHop = ovr[c].hop;
    // the Derby race is not simulated: a place is drawn, first more often with a longer head start
    g.onUi((u) => { if (u.type === 'derbyStart') setTimeout0.push(() => { const r = rng(); g.derbyResult(r < 0.5 + 0.06 * (u.head ?? 0) ? 1 : r < 0.75 ? 2 : 3); }); });
    let started = false, t0 = 0;
    while (!g.over && t.time < 900) {
      for (let k = 0; k < 24; k++) { bot.tick(DT); t.step(); }
      g.update(24 * DT);
      while (setTimeout0.length) setTimeout0.shift()();
      if (!started && t.balls.some((q) => q.mode === 'play')) { started = true; t0 = t.time; g.spellLit = true; g.startChapter(null); }
      if (started && !g.mission) break;
    }
    if ((g.stats['chWon' + c] ?? 0) > 0) { won++; time += t.time - t0; }
  }
  console.log(`chapter ${c} ${JSON.stringify(ovr[c] ?? {})}: won ${won} of ${N} (${Math.round((100 * won) / N)}%)  avg win at ${won ? Math.round(time / won) : '-'} s`);
}

// node sim/balance.mjs level <easy|normal|hard> [games]: the app's levels (gravity 0.82 / 1 / 1.15).
// Average-player games from chapter I: median and middle-half scores, ball time, chapters won.
if (mode === 'level') {
  const { setLevel, LEVEL_CLOCK } = await import('../src/physics.js');
  if (process.env.CHARGE) Object.assign((await import('../src/rules.js')).CHARGE, JSON.parse(process.env.CHARGE));
  if (process.env.LOCKS) (await import('../src/rules.js')).LOCKS.need = +process.env.LOCKS;
  setLevel(a); const N = +b || 40, sc = [], bt = [], tot = {}; let won = 0, start = 0, time = 0;
  for (let i = 0; i < N; i++) {
    const r = runGame(51000 + i, { average: true, clock: LEVEL_CLOCK[a], story: { mode: 'story', chapter: 0, pages: [] } });
    sc.push(r.score); bt.push(...r.ballTimes); time += r.time;
    for (const k of ['lock', 'lockOpen', 'lockShut', 'multiball', 'jackpot']) tot[k] = (tot[k] ?? 0) + (r.stats[k] ?? 0);
    for (const [k, v] of Object.entries(r.stats)) { if (/^chWon/.test(k)) won += v; if (/^chStart/.test(k)) start += v; }
  }
  sc.sort((x, y) => x - y); bt.sort((x, y) => x - y);
  const q = (arr, f) => arr[Math.floor((arr.length - 1) * f)];
  console.log(`${a}: score median ${q(sc, 0.5)} (middle half ${q(sc, 0.25)}-${q(sc, 0.75)})  ball median ${Math.round(q(bt, 0.5))} s  game ${Math.round(time / N)} s  chapters ${won}/${start} (${Math.round((100 * won) / Math.max(1, start))}%)`);
  console.log('  a game: ' + Object.entries(tot).map(([k, v]) => `${k} ${(v / N).toFixed(1)}`).join('  '));
}
