// The Walkman review page: every tune on the tape, played as the original or with the proposed
// revisions (each change switchable), the three critics' reports verbatim, and a notes sheet that
// exports as JSON for the next round of changes.
import './review.css';
import { AudioEngine } from '../audio/engine';
import { Sequencer, type Track } from '../audio/sequencer';
import { SIDES } from '../audio/tracks';
import { addExtraSamples } from './extra';
import { PER_TRACK, revise, TAPE_WIDE, touches, type Change, type Critic, type Env } from './revise';
import naganuma from './reports/naganuma.md?raw';
import theory from './reports/theory.md?raw';
import pop from './reports/pop.md?raw';

// --- data ---------------------------------------------------------------------------------------
const CRITICS: Record<Critic, { name: string; short: string; who: string; src: string }> = {
  N: { name: 'The Naganuma fan', short: 'Naganuma fan', who: 'Loves Jet Set Radio, Bomb Rush Cyberfunk, "Let Mom Sleep": chopped breaks, vocal collage, relentless energy.', src: naganuma },
  T: { name: 'The theorist', short: 'Theorist', who: 'Music theory and modern composition: harmony, voice leading, form, register, wrong notes.', src: theory },
  P: { name: 'The pop-funk & hip-hop fan', short: 'Pop-funk fan', who: 'Bruno Mars, Anderson .Paak, Daft Punk, Outkast, Dre: hooks, pocket, polish, would you skip it?', src: pop },
};
const ORDER: Critic[] = ['N', 'T', 'P'];
const tracks: { side: string; t: Track; n: number }[] = [];
SIDES.forEach((s) => s.tracks.forEach((t) => tracks.push({ side: s.side, t, n: tracks.length + 1 })));
const byId = new Map(tracks.map((x) => [x.t.id, x]));

const norm = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, '');
const idOfTitle = new Map(tracks.map((x) => [norm(x.t.title), x.t.id]));

/** pull each tune's paragraph and score out of a report */
function excerpts(src: string): Map<string, { score: number; text: string }> {
  const lines = src.split('\n');
  const starts: { i: number; id: string; score: number }[] = [];
  lines.forEach((l, i) => {
    const m = /^\s*(?:\*\*)?(?:\d+\.\s+)?([A-Z][A-Z0-9 ',.-]+?)\s+—\s+(\d+(?:\.\d+)?)/.exec(l);
    const id = m && idOfTitle.get(norm(m[1]));
    if (id) starts.push({ i, id, score: parseFloat(m![2]) });
  });
  const out = new Map<string, { score: number; text: string }>();
  starts.forEach((s, k) => {
    let end = k + 1 < starts.length ? starts[k + 1].i : lines.length;
    for (let j = s.i + 1; j < end; j++) if (/^(#|SIDE |OVERALL|---|\*\*(Best|Strongest|On repeat|Weakest|Skip))/.test(lines[j].trim())) { end = j; break; }
    out.set(s.id, { score: s.score, text: lines.slice(s.i, end).join('\n').trim() });
  });
  return out;
}
const EX: Record<Critic, Map<string, { score: number; text: string }>> = { N: excerpts(naganuma), T: excerpts(theory), P: excerpts(pop) };

// --- a tiny markdown renderer (the reports are plain markdown) ----------------------------------
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const inline = (s: string) => esc(s).replace(/`([^`]+)`/g, '<code>$1</code>').replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>').replace(/(^|[\s(])\*([^*\s][^*]*)\*/g, '$1<i>$2</i>');
function md(src: string): string {
  const out: string[] = [];
  let list: string | null = null, para: string[] = [];
  const flushP = () => { if (para.length) out.push(`<p>${inline(para.join(' '))}</p>`); para = []; };
  const flushL = () => { if (list) out.push(`</${list}>`); list = null; };
  for (const raw of src.split('\n')) {
    const l = raw.trimEnd();
    if (!l.trim()) { flushP(); flushL(); continue; }
    let m: RegExpExecArray | null;
    if ((m = /^(#{1,3})\s+(.*)$/.exec(l))) { flushP(); flushL(); const h = m[1].length + 2; out.push(`<h${h}>${inline(m[2])}</h${h}>`); continue; }
    if (/^---+$/.test(l.trim())) { flushP(); flushL(); out.push('<hr>'); continue; }
    if ((m = /^(\s*)[-•]\s+(.*)$/.exec(l))) {
      flushP();
      if (list !== 'ul') { flushL(); out.push('<ul>'); list = 'ul'; }
      out.push(`<li${m[1].length ? ' class="sub"' : ''}>${inline(m[2])}</li>`);
      continue;
    }
    if (/^(\*\*)?\d+\.\s/.test(l.trim()) || /^(SIDE|OVERALL)\b/.test(l.trim())) { flushP(); flushL(); para.push(l.trim()); if (/^(SIDE|OVERALL)\b/.test(l.trim())) { out.push(`<h4>${inline(l.trim())}</h4>`); para = []; } continue; }
    if (list) { flushL(); }
    para.push(l.trim());
  }
  flushP(); flushL();
  return out.join('\n');
}

// --- notes, saved in the browser and exported as JSON ------------------------------------------
type Verdict = '' | 'revised' | 'original' | 'more';
interface Notes { general: string; off: string[]; tracks: Record<string, { verdict: Verdict; notes: string }>; }
const KEY = 'celplanet-music-review-v1';
let notes: Notes = { general: '', off: [], tracks: {} };
try { const s = localStorage.getItem(KEY); if (s) notes = { ...notes, ...JSON.parse(s) }; } catch { /* fresh sheet */ }
const tn = (id: string) => (notes.tracks[id] ??= { verdict: '', notes: '' });
let saveT = 0;
const save = () => { clearTimeout(saveT); saveT = window.setTimeout(() => { try { localStorage.setItem(KEY, JSON.stringify(notes)); } catch { /* private mode */ } flash('saved'); }, 300); };
const isOn = (id: string) => !notes.off.includes(id);

// --- audio --------------------------------------------------------------------------------------
let eng: AudioEngine | null = null;
let seq: Sequencer | null = null;
let ready = false;
const LOOPS = new Set(['wahLoop', 'wahLoopB', 'gtrLoop', 'cfGtr']);
/** before the bank loads, the eighth-note guitar loops are the only ones with long slices */
const stubEnv: Env = { sliceSteps: (s) => (LOOPS.has(s) ? 2 : 1) };
const env: Env = {
  sliceSteps: (s, n, bpm) => {
    const b = eng?.bank[s];
    return b ? (b.duration / n) * (bpm / 15) : stubEnv.sliceSteps(s, n, bpm);
  },
};
const now = { id: '', ver: 'orig' as 'orig' | 'rev' };

async function boot() {
  const bar = document.querySelector<HTMLElement>('.pl-load i')!;
  try {
    eng = new AudioEngine();
    await eng.init((p) => { bar.style.transform = `scaleX(${p})`; });
    await addExtraSamples(eng.bank);
    seq = new Sequencer(eng);
    ready = true;
    document.body.classList.add('ready');
  } catch (e) {
    console.error(e);
    document.querySelector('.pl-now')!.textContent = 'Audio could not start in this browser.';
  }
}

function build(id: string, ver: 'orig' | 'rev'): Track {
  const t = byId.get(id)!.t;
  if (ver === 'orig') return t;
  const { track, errors } = revise(t, isOn, env);
  if (errors.length) console.warn(id, errors);
  return track;
}

function play(id: string, ver: 'orig' | 'rev', section?: string) {
  if (!ready || !seq || !eng) return;
  eng.resume();
  const t = build(id, ver);
  seq.stop();
  seq.load(t);
  if (section) seq.jumpTo(section);
  seq.start();
  now.id = id; now.ver = ver;
  drawPlayer(t);
}

function stop() { seq?.stop(); now.id = ''; drawPlayer(null); }

// --- page ---------------------------------------------------------------------------------------
const $ = <T extends HTMLElement = HTMLElement>(s: string, r: ParentNode = document) => r.querySelector<T>(s)!;
const app = $('#app');
const fmt = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));
const scoresOf = (id: string) => ORDER.map((k) => EX[k].get(id)?.score ?? NaN);
const avg = (xs: number[]) => xs.filter((x) => !isNaN(x)).reduce((a, b, _, arr) => a + b / arr.length, 0);
const tag = (by: Critic[]) => by.map((b) => `<span class="cr cr-${b}" title="${CRITICS[b].name}">${b}</span>`).join('');

const SYNTHESIS = `
<h3>Where the three agree</h3>
<ul>
  <li><b>Hooks are buried and late.</b> The pop fan measured the lead channel at about 0.2–0.3 effective level. The Naganuma fan hears vocals as "punctuation, not hooks". The theorist finds verses with no melodic content for 8 bars. → I raised the lead channel 1.4× tape-wide, added hook teasers and answers to several verses, and turned single-word shouts into chopped vocal hooks in the verses of the tunes that needed it most.</li>
  <li><b>Same form 30 times, with a truck-driver key change.</b> All three named the intro / A / B / break / A2 / B2 + transpose template. → I kept key changes in only 4 tunes, added B2s or breaks where a tune looped after under a minute (Sneaker Scramble, Rooftop Reckoning, Crossfader Chaos), shortened slack sections (Quiero Volar's descarga, Sundown's bridge, two intros) and added a band stop in Get Down Gridlock.</li>
  <li><b>Clones.</b> Right Now Rampage copied Mile High Riot's scratch part, Right On, Sundown copied Late Bus Home's chords, and Dance Floor Dateline is a second Hands Up Highway. → I gave each its own scratches, orchestra rhythm, reharmonisation or kick pattern.</li>
  <li><b>Register.</b> Leads in octave 6 and basses in octaves 0–1 were flagged by two or three critics each. → I moved them into range.</li>
</ul>
<h3>Bugs, not taste (all fixed)</h3>
<ul>
  <li>The <code>wah</code> one-shot is a minor triad, which clashed over major and dominant chords in 7 tunes. The theorist found it. It now plays a power chord.</li>
  <li>Section key changes don't move sample hits. Last Train Loco's brass stayed in G for 8 bars while the band moved to A. The pop fan and theorist both caught it. There's a new opt-in <code>tonal</code> flag on a pattern, and the brass uses it.</li>
  <li>The <code>n .</code> slice grids cut eighth-note loop slices to a 16th, so Side C's "straight" loops were really a stutter. The Naganuma fan found it. Regular bars now hold each slice for its full length.</li>
  <li>Long held notes died with their 0.6–1.6 s one-shots, so the vocoder "pad" was a half-second blip. → There are now sustained lead, sub, talk box and organ voices for tied notes.</li>
  <li>Specific wrong notes: Crossfader's minor piano chords (I confirmed them with a spectrum check: F-Ab-C), Quiero Volar's two harmonic rhythms, Carnival's E against Eb, Tide Pool's E minor comp in an E major bar, Hands Up's guitar roots, Turnstile's A7 stab, Last Train's major-triad whistle, Rooftop's G over Gb, Skyline's A7#9 cluster, and more. Each is listed on its tune.</li>
</ul>
<h3>Where they disagree (my call)</h3>
<ul>
  <li><b>Late Bus Home</b>: the Naganuma fan wants it faster and busier (4/10, "study music"). The theorist (7) and the pop fan (7) like the pocket. → I kept 88 BPM and the feel, filled out the break, and gave it a real lead.</li>
  <li><b>About to Go Down</b>: the Naganuma fan scored it 4 for the wrong energy and the pop fan 8.5 as the best Dre impression. → I kept the lowrider feel and fixed the pocket (bass on the kick) and the guitar's wrong note.</li>
  <li><b>Key changes</b>: the pop fan likes Globe Trottin's lift, while the others want them gone. → I kept 4 (Globe, U-Bahn, Turnstile, Last Train) and dropped 12.</li>
  <li><b>Half-time Sundown</b>: the theorist says the comment promises half-time, but a half-time feel at 90 BPM would be the slowest thing on the tape. → Only the bridge goes half-time.</li>
</ul>
<h3>Not done (needs new recordings or your ear)</h3>
<ul>
  <li>A breakbeat of Side C's own (the Naganuma fan's #2). For now Sneaker Scramble's B2 borrows the funk break quietly. Sourcing a new CC0 break means a crate rebuild.</li>
  <li>Last Train's <code>ltBrass</code> pitch: the theorist's chroma check said it isn't really a G chord. Mine was inconclusive (a low E with noise). Please listen.</li>
  <li>Side C's tunes all still share one drum kit and one scat source. A real clap for Graffiti Groove Patrol needs a new sample. The wah loop in Graffiti Groove Patrol was not added, because it's in E minor over an A minor tune.</li>
  <li>The "acid" lines are still the slap bass with no filter sweep. A real acid voice would be a new synth.</li>
</ul>`;

function render() {
  const rows = tracks.map(({ t, n }) => {
    const s = scoresOf(t.id), a = avg(s);
    return `<tr data-go="${t.id}"><td>${String(n).padStart(2, '0')}</td><td class="tt">${esc(t.title)}</td>${s.map((x) => `<td class="sc" style="--v:${isNaN(x) ? 0 : x}">${isNaN(x) ? '–' : fmt(x)}</td>`).join('')}<td class="sc avg" style="--v:${a}">${a.toFixed(1)}</td><td>${(PER_TRACK[t.id] ?? []).length}</td></tr>`;
  }).join('');

  const cards = SIDES.map((s) => `
    <h2 class="side">SIDE ${s.side} <small>${esc(s.blurb)}</small></h2>
    ${s.tracks.map((t) => card(t)).join('')}`).join('');

  app.innerHTML = `
  <header class="hero">
    <div class="tape"><span>CEL PLANET</span><b>WALKMAN REVIEW</b><span>30 tunes · 3 critics · 1 remix pass</span></div>
    <p>Three critics reviewed every tune on the Walkman: ${ORDER.map((k) => `<b class="cr-${k}t">${CRITICS[k].name}</b>`).join(', ')}. Below, each tune plays as the <b>original</b> or with my <b>proposed revision</b>, in the game's own engine. Each change can be switched off to hear what it does. Leave your verdict and notes on each tune, then <b>export the JSON</b> and hand it back to me for the next pass. The game's tape doesn't change until you approve.</p>
    <div class="hero-btns"><a href="#summary">Summary</a><a href="#scores">Scores</a><a href="#tracks">Tunes</a><a href="#reports">Full reports</a><a href="#notes">Your notes &amp; export</a></div>
  </header>

  <section id="summary" class="panel"><h2>What the critics said, and what I changed</h2>
    <div class="who">${ORDER.map((k) => `<div class="whoc cr-${k}b"><b>${k} · ${CRITICS[k].name}</b><span>${esc(CRITICS[k].who)}</span></div>`).join('')}</div>
    ${SYNTHESIS}
    <h3>Tape-wide changes (each one can be switched off)</h3>
    <ul class="chg">${TAPE_WIDE.map((ch) => chItem(ch)).join('')}</ul>
  </section>

  <section id="scores" class="panel"><h2>Scores</h2>
    <table class="scores"><thead><tr><th>#</th><th>Tune</th>${ORDER.map((k) => `<th title="${CRITICS[k].name}"><span class="cr cr-${k}">${k}</span></th>`).join('')}<th>avg</th><th>edits</th></tr></thead><tbody>${rows}</tbody></table>
  </section>

  <section id="tracks">${cards}</section>

  <section id="reports" class="panel"><h2>The full reports, verbatim</h2>
    <div class="tabs">${ORDER.map((k, i) => `<button class="tab${i ? '' : ' on'}" data-tab="${k}"><span class="cr cr-${k}">${k}</span> ${CRITICS[k].name}</button>`).join('')}</div>
    ${ORDER.map((k, i) => `<article class="report${i ? ' hidden' : ''}" data-rep="${k}">${md(CRITICS[k].src)}</article>`).join('')}
  </section>

  <section id="notes" class="panel"><h2>Your notes &amp; export</h2>
    <p>Your verdicts, notes and switched-off changes are saved in this browser as you go. When you're done, export them and send me the file (or paste the JSON) to act on.</p>
    <label class="gen">Overall notes on the tape<textarea id="general" rows="6" placeholder="Anything across the whole tape: mix, tempo, which critic you agree with, what to try next…">${esc(notes.general)}</textarea></label>
    <div class="tally" id="tally"></div>
    <div class="export">
      <button id="dl">⬇ Download JSON</button>
      <button id="copy">⧉ Copy JSON</button>
      <label class="imp">⬆ Import JSON<input type="file" id="imp" accept="application/json,.json"></label>
      <button id="reset" class="ghost">Clear my notes</button>
    </div>
    <pre id="preview"></pre>
  </section>
  <footer>Cel Planet · Walkman review · the critics are AI reviewers given a persona each; they read the tracker notation and the engine code, and couldn't hear the tape.</footer>

  <div class="player" id="player">
    <div class="pl-load"><i></i></div>
    <button class="pl-btn" id="plPlay" disabled>▶</button>
    <div class="pl-mid">
      <div class="pl-now">Loading the sound bank…</div>
      <div class="pl-secs"></div>
      <div class="pl-prog"><i></i></div>
    </div>
    <div class="pl-ab"><button data-v="orig">ORIGINAL</button><button data-v="rev">REVISED</button></div>
  </div>
  <div class="toast" id="toast"></div>`;
  wire();
  drawTally();
}

function chItem(ch: Change, trackId?: string): string {
  return `<li class="${isOn(ch.id) ? '' : 'off'}"><label><input type="checkbox" data-ch="${ch.id}"${trackId ? ` data-t="${trackId}"` : ''}${isOn(ch.id) ? ' checked' : ''}> <span>${esc(ch.text)}</span></label> ${tag(ch.by)}</li>`;
}

function card(t: Track): string {
  const x = byId.get(t.id)!, own = PER_TRACK[t.id] ?? [];
  const wide = TAPE_WIDE.filter((ch) => touches(t, ch, stubEnv));
  const n = tn(t.id), s = scoresOf(t.id);
  const bars = t.song.reduce((a, q) => a + q.bars, 0);
  return `
  <article class="card${n.verdict ? ` v-${n.verdict}` : ''}" id="t-${t.id}" data-id="${t.id}">
    <header>
      <span class="num">${String(x.n).padStart(2, '0')}</span>
      <div class="ttl"><h3>${esc(t.title)}</h3><span>${esc(t.artist)} · ${t.bpm} BPM · ${bars} bars</span></div>
      <div class="sc3">${ORDER.map((k, i) => `<span class="cr cr-${k}" title="${CRITICS[k].name}">${k} ${isNaN(s[i]) ? '–' : fmt(s[i])}</span>`).join('')}</div>
    </header>
    <div class="ab">
      <button class="pb" data-play="orig">▶ Original</button>
      <button class="pb rev" data-play="rev">▶ Revised</button>
      <span class="secs">${revise(t, () => true, stubEnv).track.song.map((q) => `<button class="sec" data-sec="${esc(q.name)}">${esc(q.name)}</button>`).join('')}</span>
    </div>
    <div class="cols">
      <div class="changes">
        <h4>Proposed changes <small>(untick to hear without)</small></h4>
        <ul class="chg">${own.map((ch) => chItem(ch, t.id)).join('')}</ul>
        ${wide.length ? `<h5>Also, from the tape-wide changes</h5><ul class="chg tw">${wide.map((ch) => `<li class="${isOn(ch.id) ? '' : 'off'}">${esc(ch.short ?? ch.text)} ${tag(ch.by)}</li>`).join('')}</ul>` : ''}
      </div>
      <div class="mine">
        <h4>Your call</h4>
        <div class="verdict">${([['revised', 'Ship the revision'], ['original', 'Keep the original'], ['more', 'Needs more work']] as const).map(([v, l]) => `<label><input type="radio" name="v-${t.id}" value="${v}"${n.verdict === v ? ' checked' : ''}> ${l}</label>`).join('')}</div>
        <textarea data-notes="${t.id}" rows="4" placeholder="What you hear, what to change next…">${esc(n.notes)}</textarea>
      </div>
    </div>
    <details class="said"><summary>What each critic said about this tune</summary>
      ${ORDER.map((k) => { const e = EX[k].get(t.id); return `<div class="ex cr-${k}b"><b>${CRITICS[k].name}</b>${e ? md(e.text) : '<p>–</p>'}</div>`; }).join('')}
    </details>
  </article>`;
}

// --- player ------------------------------------------------------------------------------------
let shown: Track | null = null;
function drawPlayer(t: Track | null) {
  shown = t;
  const p = $('#player');
  p.classList.toggle('on', !!t);
  $('#plPlay').textContent = t ? '■' : '▶';
  $('.pl-now', p).innerHTML = t ? `<b>${esc(t.title)}</b> <span class="badge ${now.ver}">${now.ver === 'orig' ? 'ORIGINAL' : 'REVISED'}</span>` : (ready ? 'Pick a tune and press play' : 'Loading the sound bank…');
  $('.pl-secs', p).innerHTML = t ? t.song.map((q) => `<button data-psec="${esc(q.name)}">${esc(q.name)}</button>`).join('') : '';
  p.querySelectorAll<HTMLButtonElement>('.pl-ab button').forEach((b) => b.classList.toggle('on', !!t && b.dataset.v === now.ver));
  document.querySelectorAll('.card').forEach((c) => {
    const me = (c as HTMLElement).dataset.id === now.id && !!t;
    c.classList.toggle('playing', me);
    c.querySelectorAll<HTMLElement>('[data-play]').forEach((b) => b.classList.toggle('on', me && b.dataset.play === now.ver));
  });
}

function tick() {
  if (seq && shown && seq.playing) {
    const pos = seq.position;
    $('.pl-prog i').style.transform = `scaleX(${pos.songT})`;
    document.querySelectorAll<HTMLElement>('[data-psec]').forEach((b) => b.classList.toggle('cur', b.dataset.psec === pos.section));
    document.querySelectorAll<HTMLElement>('.card.playing .sec').forEach((b) => b.classList.toggle('cur', b.dataset.sec === pos.section));
  }
  requestAnimationFrame(tick);
}

/** switch between original and revised, carrying on from the same section */
function switchTo(ver: 'orig' | 'rev') {
  if (!now.id || !seq) return;
  play(now.id, ver, seq.position.section);
}

// --- wiring ------------------------------------------------------------------------------------
let toastT = 0;
function flash(msg: string) {
  const t = $('#toast');
  t.textContent = msg; t.classList.add('show');
  clearTimeout(toastT); toastT = window.setTimeout(() => t.classList.remove('show'), 1200);
}

function wire() {
  document.querySelectorAll<HTMLElement>('.card').forEach((c) => {
    const id = c.dataset.id!;
    c.querySelectorAll<HTMLButtonElement>('[data-play]').forEach((b) => b.addEventListener('click', () => {
      const v = b.dataset.play as 'orig' | 'rev';
      if (now.id === id && now.ver === v) stop(); else play(id, v, now.id === id ? seq?.position.section : undefined);
    }));
    c.querySelectorAll<HTMLButtonElement>('[data-sec]').forEach((b) => b.addEventListener('click', () => {
      if (now.id === id) { seq?.jumpTo(b.dataset.sec!); } else play(id, 'rev', b.dataset.sec);
    }));
    c.querySelectorAll<HTMLInputElement>('input[type=radio]').forEach((r) => r.addEventListener('change', () => {
      tn(id).verdict = r.value as Verdict; c.className = `card v-${r.value}${now.id === id ? ' playing' : ''}`; save(); drawTally();
    }));
    $<HTMLTextAreaElement>('textarea', c).addEventListener('input', (e) => { tn(id).notes = (e.target as HTMLTextAreaElement).value; save(); drawTally(); });
  });
  document.querySelectorAll<HTMLInputElement>('input[data-ch]').forEach((cb) => cb.addEventListener('change', () => {
    const id = cb.dataset.ch!;
    notes.off = notes.off.filter((x) => x !== id);
    if (!cb.checked) notes.off.push(id);
    document.querySelectorAll<HTMLInputElement>(`input[data-ch="${id}"]`).forEach((o) => { o.checked = cb.checked; o.closest('li')!.classList.toggle('off', !cb.checked); });
    save(); drawTally();
    // hear it straight away if that tune's revision is playing (tape-wide changes affect any tune)
    if (now.ver === 'rev' && now.id && (!cb.dataset.t || cb.dataset.t === now.id)) switchTo('rev');
  }));
  document.querySelectorAll<HTMLElement>('[data-go]').forEach((r) => r.addEventListener('click', () => document.getElementById(`t-${r.dataset.go}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' })));
  document.querySelectorAll<HTMLButtonElement>('.tab').forEach((b) => b.addEventListener('click', () => {
    document.querySelectorAll('.tab').forEach((x) => x.classList.toggle('on', x === b));
    document.querySelectorAll<HTMLElement>('.report').forEach((r) => r.classList.toggle('hidden', r.dataset.rep !== b.dataset.tab));
  }));
  $('#plPlay').addEventListener('click', () => { if (now.id) stop(); else if (ready) play(tracks[0].t.id, 'rev'); });
  document.querySelectorAll<HTMLButtonElement>('.pl-ab button').forEach((b) => b.addEventListener('click', () => switchTo(b.dataset.v as 'orig' | 'rev')));
  $('.pl-secs').addEventListener('click', (e) => { const s = (e.target as HTMLElement).dataset.psec; if (s) seq?.jumpTo(s); });
  $<HTMLTextAreaElement>('#general').addEventListener('input', (e) => { notes.general = (e.target as HTMLTextAreaElement).value; save(); drawTally(); });
  $('#dl').addEventListener('click', () => {
    const blob = new Blob([JSON.stringify(exportJson(), null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = `celplanet-music-review-${new Date().toISOString().slice(0, 10)}.json`;
    a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  });
  $('#copy').addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(JSON.stringify(exportJson(), null, 2)); flash('copied'); } catch { flash('copy failed: use Download'); }
  });
  $<HTMLInputElement>('#imp').addEventListener('change', async (e) => {
    const f = (e.target as HTMLInputElement).files?.[0];
    if (!f) return;
    try { importJson(JSON.parse(await f.text())); flash('imported'); } catch { flash('not a review JSON'); }
  });
  $('#reset').addEventListener('click', () => {
    if (!confirm('Clear all your verdicts, notes and switched-off changes?')) return;
    notes = { general: '', off: [], tracks: {} }; save(); stop(); render();
  });
  // keyboard: space stops/starts, A/B flips version
  document.addEventListener('keydown', (e) => {
    if ((e.target as HTMLElement).closest('textarea, input')) return;
    if (e.key === ' ') { e.preventDefault(); $('#plPlay').click(); }
    else if (e.key === 'a' || e.key === 'b') switchTo(now.ver === 'orig' ? 'rev' : 'orig');
  });
  drawPlayer(shown);
  if (ready) ($('#plPlay') as HTMLButtonElement).disabled = false;
}

function drawTally() {
  const v = { revised: 0, original: 0, more: 0 } as Record<string, number>;
  let noted = 0;
  for (const { t } of tracks) { const n = notes.tracks[t.id]; if (n?.verdict) v[n.verdict]++; if (n?.notes.trim()) noted++; }
  $('#tally').innerHTML = `<span>✔ ship revision <b>${v.revised}</b></span><span>↺ keep original <b>${v.original}</b></span><span>✎ needs work <b>${v.more}</b></span><span>notes on <b>${noted}</b>/30</span><span>changes switched off <b>${notes.off.length}</b></span>`;
  $('#preview').textContent = JSON.stringify(exportJson(), null, 2).slice(0, 1600) + '\n…';
}

function exportJson() {
  return {
    schema: 'celplanet-music-review/1',
    exported: new Date().toISOString(),
    howToRead: 'verdict: revised = apply the proposed revision to the game; original = leave the tune as it is; more = revise again using the notes. changes[].keep = false means the reviewer wants that change dropped.',
    general: notes.general,
    tapeWide: TAPE_WIDE.map((ch) => ({ id: ch.id, text: ch.text, by: ch.by, keep: isOn(ch.id) })),
    tracks: tracks.map(({ side, t, n }) => ({
      n, side, id: t.id, title: t.title,
      scores: Object.fromEntries(ORDER.map((k) => [CRITICS[k].short, EX[k].get(t.id)?.score ?? null])),
      verdict: notes.tracks[t.id]?.verdict || null,
      notes: notes.tracks[t.id]?.notes ?? '',
      changes: (PER_TRACK[t.id] ?? []).map((ch) => ({ id: ch.id, text: ch.text, by: ch.by, keep: isOn(ch.id) })),
    })),
  };
}

function importJson(j: ReturnType<typeof exportJson>) {
  if (j?.schema !== 'celplanet-music-review/1') throw new Error('schema');
  const off: string[] = [];
  for (const ch of j.tapeWide ?? []) if (ch.keep === false) off.push(ch.id);
  const tr: Notes['tracks'] = {};
  for (const t of j.tracks ?? []) {
    tr[t.id] = { verdict: (t.verdict ?? '') as Verdict, notes: t.notes ?? '' };
    for (const ch of t.changes ?? []) if (ch.keep === false) off.push(ch.id);
  }
  notes = { general: j.general ?? '', off, tracks: tr };
  save(); stop(); render();
}

// sanity: every tune's revision builds without errors (shown in the console for the author)
for (const { t } of tracks) { const { errors } = revise(t, () => true, stubEnv); if (errors.length) console.warn('revision errors', t.id, errors); }

render();
requestAnimationFrame(tick);
boot().then(() => { ($('#plPlay') as HTMLButtonElement).disabled = !ready; drawPlayer(shown); });
// a handle for automated checks of the page
(window as unknown as { review: unknown }).review = { play, stop, build, tracks, bank: () => eng?.bank, seq: () => seq };
