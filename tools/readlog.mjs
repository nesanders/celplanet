// What a performance log (Settings > PERFORMANCE LOG) says: node tools/readlog.mjs log.txt
// For each square: how fast it went, where the time in a frame goes, what goes with the slow seconds,
// the slowest places, and the frames that stuck.
import { readFileSync } from 'node:fs';
/** a log that was written as it went: a line to an entry, and a line at the top (and wherever the game had been updated) of what the numbers are */
function lines(text) {
  const by = new Map(), seen = new Set(), heads = []; let cols = null, slowCols = null;
  for (const t of text.split('\n')) {
    // (one that was cut short says nothing of the rest)
    let e; try { e = JSON.parse(t); } catch { if (t.trim()) console.log('(a line that can’t be read: left out)'); continue; }
    if (e.celplanet) { heads.push(e); cols ??= e.cols; slowCols ??= e.slowCols; continue; }
    if (seen.has(e.n)) continue; seen.add(e.n);
    const head = heads[heads.length - 1], to = (l, was, now) => (was.join() === now.join() ? l : l.map((r) => now.map((c) => r[was.indexOf(c)])));
    let q = by.get(e.id); if (!q) by.set(e.id, (q = { notes: [], parts: new Map(), rows: [], slow: [] }));
    if (e.k === 'square') Object.assign(q, e); else if (e.k === 'note') q.notes.push([e.t, e.what]);
    else { q.rows.push(...to(e.rows, head.cols, cols)); q.slow.push(...to(e.slow, head.slowCols, slowCols)); for (const [n, ms, top, secs] of e.parts) { const p = q.parts.get(n) ?? [0, 0, 0]; q.parts.set(n, [p[0] + ms, Math.max(p[1], top), p[2] + secs]); } }
  }
  return { build: [...new Set(heads.map((q) => q.build))].join(', '), made: heads[0]?.made, cols, slowCols, squares: [...by.values()].map((q) => ({ ...q, parts: [...q.parts].map(([n, [ms, top, secs]]) => [n, ms / Math.max(1, secs), top]) })) };
}
const text = readFileSync(process.argv[2], 'utf8'), log = /^\{[^\n]*"v":2/.test(text) ? lines(text) : JSON.parse(text), C = Object.fromEntries(log.cols.map((c, i) => [c, i])), S = Object.fromEntries(log.slowCols.map((c, i) => [c, i]));
const avg = (l) => l.reduce((a, b) => a + b, 0) / Math.max(1, l.length), pct = (l, p) => { const s = [...l].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor(s.length * p))] ?? 0; }, f = (v, d = 1) => v.toFixed(d);
// how closely two things go together, -1 to 1, by rank
const rank = (l) => { const o = l.map((v, i) => [v, i]).sort((a, b) => a[0] - b[0]), r = []; for (let i = 0; i < o.length;) { let j = i; while (j < o.length && o[j][0] === o[i][0]) j++; for (let k = i; k < j; k++) r[o[k][1]] = (i + j) / 2; i = j; } return r; };
const goes = (a, b) => { const x = rank(a), y = rank(b), mx = avg(x), my = avg(y); let n = 0, p = 0, q = 0; x.forEach((v, i) => { n += (v - mx) * (y[i] - my); p += (v - mx) ** 2; q += (y[i] - my) ** 2; }); return p && q ? n / Math.sqrt(p * q) : 0; };
console.log(`build ${log.build}, made ${log.made}`);
for (const q of log.squares) {
  const R = q.rows, col = (c) => R.map((r) => r[C[c]]); if (!R.length) continue;
  const fps = R.map((r) => 1000 / r[C.avg]), d = q.device ?? {};
  console.log(`\n== ${q.place} (${q.lat}, ${q.lon}) ${q.at}: ${R.length} s\n   ${d.gpu} · ${d.memoryGB} GB · ${d.cores} cores · ${d.screen} @${d.density} · ${d.browser}\n   ${Object.entries(q.settings ?? {}).map(([k, v]) => `${k} ${v}`).join(', ')}`);
  for (const [t, w] of q.notes) console.log(`   ! ${t} s: ${w}`);
  console.log(`   fps: median ${f(pct(fps, 0.5))}, worst tenth ${f(pct(fps, 0.1))}, lowest ${f(Math.min(...fps))}; seconds under 10: ${fps.filter((v) => v < 10).length}, 10-20: ${fps.filter((v) => v >= 10 && v < 20).length}, 20-28: ${fps.filter((v) => v >= 20 && v < 28).length}, over: ${fps.filter((v) => v >= 28).length}`);
  const part = (l) => ['avg', 'cpu', 'step', 'hud', 'ground', 'cull', 'draw', 'gpu'].map((c) => `${c} ${f(avg(l.map((r) => r[C[c]])))}`).join('  ');
  const by = [...R].sort((a, b) => a[C.avg] - b[C.avg]), n = Math.max(1, Math.floor(R.length / 4));
  console.log(`   quickest quarter, ms: ${part(by.slice(0, n))}\n   slowest quarter, ms:  ${part(by.slice(-n))}`);
  // (the same sum every second: when that's slow, the phone is, and not the game)
  const sums = C.sum === undefined ? [] : col('sum').filter((v) => v > 0);
  if (sums.length) { const m = pct(sums, 0.5); console.log(`   the phone itself: a sum takes ${f(m, 2)} ms, usually; twice that or more in ${sums.filter((v) => v > m * 2).length} s of ${sums.length}`); }
  // (this thread's slow seconds left out: what's drawn is the graphics chip's business)
  const bands = [0, 120, 240, 360, 1e9].map((a, i, l) => [a, l[i + 1], R.filter((r) => r[C.cpu] < 25 && r[C.kcity] >= a && r[C.kcity] < l[i + 1])]).filter(([, , l]) => l.length > 3);
  if (bands.length > 1) console.log('   by how much city is drawn: ' + bands.map(([a, b, l]) => `${a}-${b > 1e6 ? '' : b}k ${f(avg(l.map((r) => r[C.avg])))} ms (${l.length} s)`).join(', '));
  const with_ = ['sum', 'cpu', 'step', 'ground', 'cull', 'draw', 'gpu', 'ratio', 'calls', 'ktri', 'kcity', 'pieces', 'y', 'pitch', 'speed', 'peds', 'cars', 'heap', 'textures', 't'].filter((c) => C[c] !== undefined).map((c) => [c, goes(col(c), col('avg'))]).sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]));
  console.log(`   goes with slow: ${with_.slice(0, 9).map(([c, v]) => `${c} ${f(v, 2)}`).join(', ')}`);
  for (const [k, what] of [['r', 'rain'], ['i', 'indoors'], ['g', 'painting ground'], ['b', 'boosting'], ['p', 'painting a wall']]) { const a = R.filter((r) => r[C.flags].includes(k)), b = R.filter((r) => !r[C.flags].includes(k)); if (a.length > 4 && b.length > 4) console.log(`   ${what}: ${f(1000 / avg(a.map((r) => r[C.avg])))} fps in ${a.length} s, against ${f(1000 / avg(b.map((r) => r[C.avg])))}`); }
  const cell = new Map(); for (const r of R) { const k = `${Math.round(r[C.x] / 80) * 80},${Math.round(r[C.z] / 80) * 80}`; (cell.get(k) ?? cell.set(k, []).get(k)).push(r); }
  console.log('   slowest places: ' + [...cell].filter(([, l]) => l.length > 2).map(([k, l]) => [k, 1000 / avg(l.map((r) => r[C.avg])), l]).sort((a, b) => a[1] - b[1]).slice(0, 5).map(([k, v, l]) => `(${k}) ${f(v)} fps, ${f(avg(l.map((r) => r[C.ktri])), 0)}k tri, ${f(avg(l.map((r) => r[C.calls])), 0)} draws`).join('; '));
  console.log('   what moves, ms a second: ' + q.parts.sort((a, b) => b[1] - a[1]).slice(0, 9).map(([k, ms, top]) => `${k} ${f(ms)} (worst frame ${top})`).join(', '));
  const L = [...q.slow].sort((a, b) => b[S.ms] - a[S.ms]);
  console.log(`   stuck frames: ${L.length}`); for (const r of L.slice(0, 12)) console.log(`     ${r[S.t]} s  ${r[S.ms]} ms = here ${r[S.cpu]} (step ${r[S.step]}, hud ${r[S.hud]}, ground ${r[S.ground]}, cull ${r[S.cull]}, draw ${r[S.draw]}) + elsewhere ${r[S.outside]}; new shaders ${r[S.newPrograms]}, textures ${r[S.newTextures]}, shapes ${r[S.newGeometries]}; memory ${r[S.heapChange]} MB; slowest ${q.names?.[r[S.slowest]] ?? '-'} ${r[S.slowestMs]}`);
}
