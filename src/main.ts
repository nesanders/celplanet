import { Weather, rainbow } from './sim/weather';
import { Flocks } from './sim/flocks';
import { Fireflies } from './sim/fireflies';
import { Steam, steamVents } from './world/steam';
import { CLOUD, WIND, windOn } from './render/wind';
import './cloud/carry';
import '@fontsource/bungee';
import '@fontsource/permanent-marker';
import '@fontsource/rubik-mono-one';
import './style.css';
import * as THREE from 'three';
import { Input, LAYOUTS, keysFor, PAD } from './core/input';
import { PadBar, PadNav, type NavScope } from './ui/padnav';
import { PadKeys } from './ui/padkeys';
import { AudioEngine, samplesNeedWav } from './audio/engine';
import { Babble } from './audio/babble';
import { Chatter } from './sim/chatter';
import { EDGE_MARGIN, pastEdge } from './world/sketchring';
import { HALF, TERRAIN_HALF, TERRAIN_STEP, GAME_TITLE, TUNE, BOOST_LEVELS } from './config';
import { fetchOsm, keepQuick, MapError, osmSource, type OsmData } from './geo/overpass';
import { MapWait } from './geo/mapwait';
import { BusyPanel, FullMapWatch } from './ui/mapbusy';
import type { Say } from './ui/voice';
import { parseOsm, readOsm } from './geo/mapdata';
import { fillHouses, topUpFavorites } from './geo/footprints';
import { fetchTerrain, type Terrain } from './geo/elevation';
import { bareEarth } from './geo/bareearth';
import { prof } from './core/prof';
import { settle } from './render/settle';
import { musicLoading, pumpMusic } from './audio/sequencer';
import { Proj } from './geo/project';
import { buildCity, type City } from './world/city';
import { makeSky, makeClouds, CLOUDS_DAY, CLOUDS_SUNSET, CLOUDS_NIGHT, DAYSKY, SUNSET, NIGHT, type SkyTheme } from './render/sky';
import { DynRes } from './render/dynres';
import { Post } from './render/post';
import { disposeTree, dropSourceAfterUpload } from './render/dispose';
import { Session } from './game/session';
import { beatClock } from './game/anim';
import { esc } from './core/html';
import { CREW } from './game/crew';
import { FLAIR, FLAIR_SLOTS, FLAIR_BY_ID, loadFlair, saveFlair, nextFlair, type FlairState, type FlairSlot } from './game/flair';
import { DensityMap } from './sim/density';
import { Traffic } from './sim/traffic';
import { Trains } from './sim/trains';
import { Boats } from './sim/boats';
import { Flights } from './sim/flights';
import { runwaysNear } from './geo/aero';
import { Crowd } from './sim/crowd';
import { crowdSeed, planIndoors } from './sim/indoors';
import { Locals, CHARACTERS } from './sim/locals';
import { GapScorer } from './game/gaps';
import { ROOMS } from './render/rooms';
import { Districts } from './sim/districts';
import { SCENES } from './render/windowscenes';
import { Fauna } from './sim/fauna';
import { Clutter } from './sim/clutter';
import { Graffiti, CAN_MAX } from './game/graffiti';
import { StreetPaint, RidingPaint, ThingPaint } from './world/streetpaint';
import { Painters } from './sim/painters';
import { seedFor } from './geo/seed';
import { handheld } from './core/device';
import { MagPower } from './game/magnet';
import { LadderPower } from './game/ladder';
import { PowerTrade, POWERS, POWER_BY_ID, TAG_POINTS } from './game/powers';
import { Progress } from './game/progress';
import { Guide, readGuide, ENTRIES, SNAPPED, type Thing } from './game/guide';
import { HUNTS, PhotoQuests, readPhotos, writePhotos } from './game/photoquest';
import { GuideView, Stamps } from './ui/guidebook';
import { putPic, dropPic, toJpeg } from './core/pics';
import { Uncover, BLOCK_POINTS, ALL_POINTS } from './game/uncover';
import { Stores } from './game/stores';
import { Sights } from './game/sights';
import { FpsMeter } from './ui/fpsmeter';
import { cullNear, clearNear } from './render/nearinst';
import { DRAWN } from './render/gather';
import { PerfLog, handOver } from './core/perflog';
import { ReachLine } from './game/climber';
import { Gateways, type Ahead } from './world/gateways';
import type { Gate } from './world/collision';
import { apart } from './game/progress';
import { picture } from './render/nearorder';
import { nearestFirst, ORDER, tellPrograms } from './render/view';
import { Squeezer } from './render/squeeze';
import { gather, untree } from './render/gather';
import { Skyline, SKY } from './render/horizon';
import { Roomy } from './render/roomy';
import { lightFiltering, sendShape, uploadAll, sendRest } from './render/cull';
import { Sunlight, sunFor } from './render/sunlight';
import { CastShadows, cast } from './render/castshadow';
import { placeVisible } from './render/freeze';
import { fontReady, loadDesign, saveDesign, type TagDesign } from './game/tagdesign';
import { TagMaker } from './ui/tagmaker';
import { regionOf } from './geo/region';
import { localRegion } from './world/buildings';
import { countryAt, loadCountries } from './geo/country';
import { breathe, drawn, pause, steps } from './core/breathe';
import { GPU, onGpuLost } from './core/gpu';
import { paintAhead } from './world/buildings';
import { GlobeView, DetailMap, type Pick } from './ui/globe';
import { askName, asking, cancelAsk } from './ui/askname';
import { dropFav, favSimple, favorites, favSaved, storeFav, MAX_FAVS } from './geo/favorites';
import { YOURS } from './cloud/keep';
import { makeCloud } from './cloud/sync';
import { forgetHunts, huntsBy, huntsIn, newHunts } from './cloud/hunts';
import { Recruits, type Mate, type Owed } from './game/recruits';
import { CREWS } from './sim/gangs';
import { CLUES, huntId, huntView, myName, nameOf, newName, squareFor, type Hunt } from './game/hunts';
import { Landing } from './ui/landing';
import { LINK_KEYS, linkTo, mailOut, readLink, sendOut } from './game/sharelink';
import { PLACES, PLACE_TYPES, REGION_LABELS, presetAt, type Place } from './ui/places';
import { startView } from './game/startview';
import { Overlay } from './render/fx';
import { CrewPreview } from './ui/crewpreview';
import { HUD, MAP_COLS, MAP_LAYERS, MAP_GROUND, HELP_NAMES, wallLayer, type MapLayer } from './ui/hud';
import { BuildViz } from './ui/buildviz';
import { drawArrow, MARK, markIcon, drawYou, drawCan, drawPin, drawSkater, strokeRoute, drawFlag, drawShop, drawLift, drawDraft, drawRadio, drawDoor, drawPlane, drawBoat, drawTrain, drawPhoto, drawFavour } from './ui/mapmarks';
import { Gangs, CREW_DICE } from './sim/gangs';
import { GlassRoofs } from './game/glassroof';
import { Secrets, NAMES, unseen } from './game/secrets';
import { Boomboxes } from './sim/boomboxes';
import { climateAt } from './sim/outfits';
import { RouteRecorder, ROUTES_KEPT, fmtDist, fmtTime, type SavedRoute } from './game/route';
import { Walkman } from './ui/walkman';
import { MenuDeck } from './ui/menudeck';
import { WhatsThis } from './ui/lookup';
import { pointInRing } from './geo/geom';
import { TouchControls } from './ui/touch';

// a load step done: top up the music queue before the next one blocks the thread
prof.onMark = pumpMusic;

// ---------------------------------------------------------------------------
// settings
// ---------------------------------------------------------------------------
type TimeOfDay = 'live' | 'day' | 'sunset' | 'night';
interface Settings { /** rooms behind the windows */ windows: boolean; /** the performance log's being kept */ log: boolean; /** these were kept since textures went to phones packed (see squeezer) */ packed: boolean; who: number; time: TimeOfDay; keys: number; music: number; sfx: number; cam: number; quality: number; invertY: boolean; boost: number; helpers: number; full: boolean; sights: boolean; sound: boolean; menuMusic: boolean; /** showers and puddles */ rain: boolean; view: number; detailDist: number; lean: boolean; safe: number; keyHints: boolean; fps: boolean; trade: boolean; free: boolean; rooms: boolean; /** the townsfolk talk (audio/babble.ts) */ voices: boolean; /** always take the quick map (overture.ts) over waiting for the full one */ quick: boolean; /** the gamepad: how fast its stick turns the camera (0..2), and whether it shakes */ stick: number; shake: boolean; /** street map: what's been switched on or off in its legend */ map: Record<string, boolean> }
const mobile = handheld();
const defaults: Settings = { windows: true, packed: true, who: 0, time: 'live', keys: 0, music: 7, sfx: 9, cam: 1, quality: mobile ? 0 : 1, invertY: false, boost: 2, helpers: 2, full: true, sights: true, sound: true, menuMusic: true, rain: !mobile, view: mobile ? 1 : 2, detailDist: mobile ? 1 : 3, lean: mobile, safe: 0, keyHints: !mobile, fps: false, log: false, trade: true, free: false, rooms: true, voices: true, quick: false, stick: 1, shake: true, map: {} };
/** never been here before: nothing of ours is kept in this browser yet (or only since the landing page came up, which they've not got past) */
const newHere = (() => { try { return !!localStorage.getItem('celplanet.new') || !Object.keys(localStorage).some((k) => /^cel(planet)?[.-]/.test(k)); } catch { return false; } })();
const settings: Settings = (() => {
  try { return { ...defaults, ...JSON.parse(localStorage.getItem('celplanet-settings') ?? '{}') }; } catch { return { ...defaults }; }
})();
/** on phones and tablets, skating goes fullscreen (it has to be asked for from a tap, so SKATE IT and RESUME ask) */
type FsDoc = Document & { webkitFullscreenElement?: Element | null; webkitExitFullscreen?: () => Promise<void> };
type FsEl = HTMLElement & { webkitRequestFullscreen?: () => Promise<void> | void };
const fsDoc = document as FsDoc;
const isFull = () => !!(fsDoc.fullscreenElement ?? fsDoc.webkitFullscreenElement);
const canFull = () => !!(document.documentElement.requestFullscreen || (document.documentElement as FsEl).webkitRequestFullscreen);
const touchy = () => mobile || matchMedia('(pointer: coarse)').matches;
function enterFull() {
  if (isFull() || !canFull()) return;
  const el = document.documentElement as FsEl;
  try {
    const p = el.requestFullscreen ? el.requestFullscreen({ navigationUI: 'hide' }) : el.webkitRequestFullscreen?.();
    if (p && 'catch' in p) p.catch(() => { /* refused: carry on in the page */ });
  } catch { /* not allowed here */ }
}
function exitFull() {
  if (!isFull()) return;
  try { const p = document.exitFullscreen ? document.exitFullscreen() : fsDoc.webkitExitFullscreen?.(); if (p) p.catch(() => {}); } catch { /* ignore */ }
}
/** go fullscreen if this is a touch device and the setting is on */
// how far the city is drawn (the fog closes in to match), and how far small things are drawn
// (balconies, roof clutter, the skate kit, street works), in metres; the last is 'all of it'
const VIEW_DISTS = [450, 750, Infinity], VIEW_NAMES = ['NEAR', 'MEDIUM', 'FAR'];
const DETAIL_DISTS = [150, 280, 500, Infinity], DETAIL_NAMES = ['NEAR', 'MEDIUM', 'FAR', 'ALL'];
const viewDist = () => VIEW_DISTS[settings.view] ?? Infinity;
const detailDist = () => DETAIL_DISTS[settings.detailDist] ?? Infinity;
const applyCull = () => { city?.cull.set(viewDist(), detailDist()); };
const autoFull = () => { if (settings.full && touchy()) enterFull(); };
/** what a link set for this visit, and what was there before: not kept, unless it's been changed since */
const lent = new Map<keyof Settings, [now: unknown, own: unknown]>();
const save = () => {
  const s: Record<string, unknown> = { ...settings };
  for (const [k, [now, own]] of lent) if (settings[k] === now) s[k] = own;
  try { localStorage.setItem('celplanet-settings', JSON.stringify(s)); } catch { /* private mode */ }
};
TUNE.boost = BOOST_LEVELS[settings.boost] ?? 3;
const q = new URLSearchParams(location.search);
// ?rooms=0: flat painted windows, for comparing with the rooms behind them
if (q.get('rooms') === '0') ROOMS.uRoomsOn.value = 0;
// ?scenes=all shows a slice of life in every room that can have one, ?scenes=<id> that scene everywhere
{
  const sc = q.get('scenes');
  if (sc) { ROOMS.uSceneRate.value = 1; ROOMS.uSceneForce.value = SCENES.findIndex((s) => s.id === sc); }
}
// (for tests: ?view=0..2 &ddist=0..3 &lean=0|1 &safe=0|1 &windows=0|1, not saved)
if (q.has('view')) settings.view = Number(q.get('view'));
if (q.has('ddist')) settings.detailDist = Number(q.get('ddist'));
if (q.has('lean')) settings.lean = q.get('lean') === '1';
if (q.has('safe')) settings.safe = Math.min(1, Number(q.get('safe')));
if (q.has('windows')) settings.windows = q.get('windows') !== '0';
GPU.safe = settings.safe; GPU.rooms = settings.windows;
if (q.get('wind') === '0') WIND.uWind.value.z = 0;
if (q.has('mode')) { const own = settings.free; settings.free = q.get('mode') === 'free'; lent.set('free', [settings.free, own]); }
// ?interiors=1 cuts rooms to skate into, whatever the setting; ?interiors=0 leaves them out
if (q.has('interiors')) settings.rooms = q.get('interiors') !== '0';
if (['live', 'day', 'sunset', 'night'].includes(q.get('time') ?? '')) { const own = settings.time; settings.time = q.get('time') as TimeOfDay; lent.set('time', [settings.time, own]); }
/** a link opened for the first time ever: they get a page saying what this is, with a picture of where it goes (ui/landing.ts) */
const toLanding = !!q.get('at') && q.get('go') !== '0' && (q.has('landing') || (newHere && !q.has('bot')));
// (by daylight that first time, unless the link says when: half of all links would open on the dark)
if (toLanding && !lent.has('time') && settings.time === 'live') { settings.time = 'day'; lent.set('time', ['day', 'live']); }
/** the rest of what's in the link, for the square it's to (sharelink.ts) */
let arrive: ReturnType<typeof readLink> | null = readLink(q);

// ---------------------------------------------------------------------------
// renderer + shell
// ---------------------------------------------------------------------------
const app = document.getElementById('app')!;
const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance', stencil: false, preserveDrawingBuffer: q.has('bot') });
renderer.localClippingEnabled = true; // (planes rolling out over the square's edge)
renderer.outputColorSpace = THREE.SRGBColorSpace;
// (reading each shader's log back makes the first frame wait for the GPU to finish compiling it)
renderer.debug.checkShaderErrors = import.meta.env.DEV && !q.has('prof');
renderer.setOpaqueSort(nearestFirst); tellPrograms(renderer);
sunFor(renderer);
const basePR = () => Math.min(devicePixelRatio || 1, settings.quality ? 1.5 : 1);
// the ratio actually used: adapts to the frame rate while skating (not in headless test runs,
// whose software GL would sink it to the floor, unless ?dynres=1)
const dynOn = !q.has('bot') || q.get('dynres') === '1';
const dynLimits = (): [number, number, number] => [Math.max(0.5, basePR() * 0.6), Math.max(basePR(), Math.min(devicePixelRatio || 1, 1.5)), basePR()];
const dyn = new DynRes(...dynLimits(), matchMedia('(pointer: coarse)').matches ? 60 : 1000);
/** a phone's canvas is as big as it'll be wanted from the start */
const roomy = new Roomy(renderer.domElement);
const roomFor = () => { const m = dynLimits()[1]; roomy.room(dynOn && settings.lean && q.get('roomy') !== '0' ? [Math.floor(innerWidth * m), Math.floor(innerHeight * m)] : null); };
const resetPR = () => { roomFor(); dyn.reset(...dynLimits()); renderer.setPixelRatio(dyn.pr); picture(innerHeight * dynLimits()[1]); };
roomFor();
renderer.setPixelRatio(basePR());
renderer.setSize(innerWidth, innerHeight, false);
picture(innerHeight * dynLimits()[1]);
renderer.domElement.className = 'gl';
app.appendChild(renderer.domElement);
const post = new Post(renderer);
/** packs the painted textures small, on phones and tablets (?squeeze=0|1 for tests) */
const squeezer = (q.get('squeeze') ?? (touchy() ? '1' : '0')) === '1' ? new Squeezer(renderer) : null;
// A phone that ran out of graphics memory had its graphics turned down, and nothing ever turned them up
// again. With the textures packed a square takes a third less than it did: once, they go back to what
// they'd be on a phone that never had.
try {
  const kept = JSON.parse(localStorage.getItem('celplanet-settings') ?? 'null') as Partial<Settings> | null;
  if (kept && !kept.packed) {
    if (kept.safe && squeezer?.on) {
      const back = { safe: 0, view: defaults.view, detailDist: defaults.detailDist };
      Object.assign(kept, back); if (!q.has('safe')) { Object.assign(settings, back); GPU.safe = 0; }
    }
    localStorage.setItem('celplanet-settings', JSON.stringify({ ...kept, packed: true }));
  }
} catch { /* private mode */ }
// phones: 8-bit targets and no FXAA pass (their dense screens hide the jaggies FXAA would soften)
const postFor = () => post.configure({ msaa: 0, bloom: true, edges: true, fxaa: !touchy() || !!settings.quality, lite: touchy() && !settings.quality });
postFor();
post.setSize();
const input = new Input(renderer.domElement);
/** where the tape is, in beats; null when it isn't really going round (stopped, the sound's off, or the phone has the audio asleep) */
const tapeBeats = () => (walkman?.playing && walkman.seq && audio?.ctx.state === 'running' ? walkman.seq.beats : null);
// a phone puts the sound to sleep for a call or while you're in another app, and it takes a touch to wake it
const wakeSound = () => { if (audio && audio.ctx.state !== 'running' && (mode !== 'play' || !paused) && !document.hidden) audio.resume(); };
for (const e of ['touchend', 'pointerup', 'keydown'] as const) addEventListener(e, wakeSound, { passive: true, capture: true });
/** the buttons on the screen, whenever it's fingers you're playing with (and not when it isn't): asked at the start, and each time that changes */
const touchSide = () => touch.show(mode === 'play' && input.lastDevice === 'touch');
input.layout = LAYOUTS[settings.keys] ?? LAYOUTS[0];
const STICKS = [0.6, 1, 1.5];
input.invertY = settings.invertY; input.stickSpeed = STICKS[settings.stick] ?? 1; input.shake = settings.shake;

const h = (html: string) => { const d = document.createElement('div'); d.innerHTML = html.trim(); return d.firstElementChild as HTMLElement; };

const boot = h(`<div class="boot"><div class="logo"><div class="l1">${GAME_TITLE}</div><div class="l2">skate any square mile on Earth</div></div>
  <div class="bar"><div class="fill"></div></div><div class="bmsg">TUNING THE WALKMAN…</div></div>`);
app.appendChild(boot);
const labels = h('<div class="glabels"></div>');
app.appendChild(labels);
const gscreen = h(`<div class="gscreen hidden">
  <div class="gtitle"><div class="l1">${GAME_TITLE}</div><div class="l2">pick your square mile</div></div>
  <div class="gside">
    <form class="gsearch"><input type="search" placeholder="search…" aria-label="search places" /><button type="submit">GO</button><button type="button" class="gloc" title="skate where you are (asks for your location)" aria-label="use my location">⌖ ME</button><button type="button" class="gset" title="settings: graphics, controls, sound" aria-label="settings">⚙</button></form>
    <div class="gresults hidden"></div>
    <div class="gpresets"></div>
    <div class="goffline hidden"></div>
    <div class="ghelp"></div>
  </div>
  <div class="gpick hidden">
    <button class="gpclose" title="Back to the globe" aria-label="Back to the globe">✕</button>
    <div class="gprow"><h2 class="pname">Somewhere</h2><button class="gfav gren" title="Rename this favorite" aria-label="Rename this favorite" hidden>✎</button><button class="gfav star" aria-label="Favorite this place">☆</button></div><div class="ll"></div><div class="gfavmsg"></div>
    <div class="dslot"></div>
    <div class="attrib">© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors, <a href="https://docs.overturemaps.org/attribution" target="_blank" rel="noopener">Overture Maps</a></div>
    <div class="ctitle">CHOOSE CHARACTER</div>
    <div class="crew"></div>
    <div class="crewrow"><div class="cslot"></div><div class="crewblurb"></div></div>
    <div class="opts"><span>TIME</span></div>
    <div class="opts modes"><span>MODE</span></div>
    <div class="opts"><span>MORE</span><div class="chip gset">⚙ SETTINGS · GRAPHICS</div></div>
    <button class="go">SKATE IT!</button>
  </div>
  <div class="gload hidden"><div class="bar"><div class="fill"></div></div><div class="bmsg"></div><div class="gbusyslot"></div><div class="gerr"></div><button class="chip cancel">✕ CANCEL</button></div>
</div>`);
app.appendChild(gscreen);
// the exploded diagram of the square while it's built (under the rest of the select screen)
const viz = new BuildViz(gscreen);
gscreen.insertBefore(viz.canvas, gscreen.firstChild);
const hud = new HUD(app);
// manga speed lines over the 3D view when you're flying
hud.helpers = settings.helpers;

/** what the game has to say goes through the HUD's one voice (ui/voice.ts) */
const say: Say = (text, color, sub, rank) => hud.announce(text, color, sub, rank);

const fps = new FpsMeter(hud.root.querySelector('.loc')!);
fps.on = settings.fps;
declare const __BUILD__: string;
/** Settings > PERFORMANCE LOG, and how many seconds there are of it */
const plog = new PerfLog(__BUILD__); let logged = 0;
const logMenu = () => { if (menuPage === 'settings' && (paused || setup)) { const at = sel; buildMenu('settings'); sel = at; drawMenu(); } };
plog.changed = logMenu; if (settings.log) void plog.again();
// (the browser may want a yes before it goes on with last time's file, and will only ask on a tap: the first there is, on the title)
for (const e of ['click', 'keydown']) addEventListener(e, () => { if (settings.log && plog.state === 'ask') void plog.allow(true); }, true);
function logOn(on: boolean) {
  plog.on = DRAWN.on = on; renderer.info.autoReset = !on;
  if (session) session.clock = on ? (i, ms) => plog.moved(i, ms) : null;
  if (on && session && mode === 'play') logSquare();
}
const countLog = () => plog.length().then((n) => { if (n !== logged) { logged = n; logMenu(); } });
/** switch it on, having asked where it's to go where that can be asked, or off */
async function logSwitch() {
  const on = !settings.log; if (on && plog.can && (await plog.choose()) === 'stopped') return;
  settings.log = on; save(); logOn(on); if (!on) await plog.finish();
  logMenu(); void countLog();
}
/** what the log says of a square before the rows start: where it is, what it's on, and how it's set */
function logSquare() {
  const c = city, s = session; if (!c || !s) return;
  const gl = renderer.getContext() as WebGL2RenderingContext, info = gl.getExtension('WEBGL_debug_renderer_info'), nav = navigator as Navigator & { deviceMemory?: number };
  const known = new Map<unknown, string>(Object.entries({ guide, photos, recruits, uncover, traffic, crowd, fauna, weather, graffiti, clutter, locals, powers, stores, mag, ladder, route, gangs, boomboxes, sights, painters, chatter, flights, lifts: c.lifts, hoists: c.high.hoists, fleet: c.venues.fleet, ...logNames }).map(([k, v]) => [v, k]));
  plog.square({
    place: here.name, lat: here.lat, lon: here.lon,
    device: { browser: nav.userAgent, gpu: info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : '', memoryGB: nav.deviceMemory ?? 0, cores: nav.hardwareConcurrency, screen: `${innerWidth}x${innerHeight}`, density: devicePixelRatio, multiDraw: !!gl.getExtension('WEBGL_multi_draw'), installed: matchMedia('(display-mode: standalone), (display-mode: fullscreen)').matches, maxTexture: renderer.capabilities.maxTextureSize },
    settings: { quality: settings.quality, view: VIEW_NAMES[settings.view], detail: DETAIL_NAMES[settings.detailDist], rain: settings.rain, memorySaver: settings.lean, windows: settings.windows, light: settings.safe, time: settings.time, free: settings.free, mapOnly: settings.quick, sharpest: +dynLimits()[1].toFixed(2), packed: !!squeezer?.on, buildings: c.md.buildings.length },
    load: prof.list, names: [...s.actors.map((a) => known.get(a) ?? 'other'), 'city'],
  }, gl);
}
function logLook() {
  const s = session!, p = s.player, r = renderer.info, cam = s.camera;
  return { ratio: renderer.getPixelRatio(), every: dyn.every, calls: r.render.calls, tris: r.render.triangles, city: DRAWN.tris, pieces: DRAWN.pieces, x: p.pos.x, y: p.pos.y, z: p.pos.z, yaw: cam.yaw, pitch: cam.pitch, speed: Math.hypot(p.vel.x, p.vel.z), state: p.foot ? 'foot' : p.state,
    flags: (weather && weather.rain > 0 ? 'r' : '') + (city!.world.roomAt(p.pos.x, p.pos.y + 0.3, p.pos.z) ? 'i' : '') + (p.boosting ? 'b' : '') + (graffiti?.painting ? 'p' : '') + (city!.near.busy ? 'g' : '') + (sunFull < 1 ? 'n' : ''), peds: crowd?.activeCount ?? 0, cars: traffic?.activeCount ?? 0, textures: r.memory.textures, geometries: r.memory.geometries, programs: r.programs?.length ?? 0 };
}

// ---- key hints: the keyboard's controls in a corner (Settings > KEY HINTS), lit up when they apply
const keyHints = document.createElement('div');
keyHints.className = 'keyhints';
hud.root.appendChild(keyHints);
let keyHintsWas = '';
function drawKeyHints() {
  const pad = input.lastDevice === 'gamepad', on = settings.keyHints && (pad || (!touchy() && input.lastDevice === 'keyboard')) && !!session && mode === 'play';
  const L = input.layout, k = (a: Parameters<typeof keysFor>[1]) => keysFor(L, a).slice(0, 2).join(' / ');
  const near = !!graffiti && (!!graffiti.near || !!graffiti.rhythm);
  const foot = !!session?.player.foot, n = (i: number) => input.pad.name(i);
  const rows: [string, string, string?][] = !on ? [] : pad ? [
    [n(PAD.down), 'jump'],
    [n(PAD.dDown), foot ? 'blades on' : 'blades off: climb walls', foot ? 'lit' : ''],
    ...(foot ? [] : [[`${n(PAD.l2)} / ${n(PAD.r2)}`, 'boost'], [n(PAD.left), 'trick, in the air or rolling']] as [string, string][]),
    [n(PAD.right), 'spray paint', near ? 'lit' : ''],
    ...(mag?.held ? [[n(PAD.up), 'MAG power-up', 'lit'] as [string, string, string]] : []),
    ...(powers?.on('rocket') ? [[n(PAD.dUp), 'rocket jump', powers.rocketCharge >= 1 ? 'lit' : ''] as [string, string, string]] : []),
    ...(powers?.on('airdash') ? [[n(PAD.r2), 'in the air: air dash', powers.dashReady && session?.player.state === 'air' ? 'lit' : ''] as [string, string, string]] : []),
    ...(powers?.on('hitch') ? [[n(PAD.left), powers.hitched ? `${n(PAD.down)}: let go of the car` : 'behind a car: hitch', powers.hitched || (session && powers.grabbable(session)) ? 'lit' : ''] as [string, string, string]] : []),
    ...(ladder?.held ? [[n(PAD.l3), 'put the ladder up', 'lit'] as [string, string, string]] : []),
    [n(PAD.r3), 'camera behind you'], [n(PAD.view), 'hold: map'], [n(PAD.r1), 'next tune'], [n(PAD.start), 'pause'],
  ] : [
    [keysFor(L, 'move').join(''), 'skate'],
    [k('jump'), 'jump'],
    [k('feet'), session?.player.foot ? 'blades on' : 'blades off: climb walls', session?.player.foot ? 'lit' : ''],
    ...(session?.player.foot ? [] : [[k('boost'), 'boost'], [L.mouse ? `${k('trick')} / CLICK` : k('trick'), 'trick, in the air or rolling']] as [string, string][]),
    [k('spray') + (L.mouse ? ' / MID' : ''), 'spray paint', near ? 'lit' : ''],
    ...(mag?.held ? [[k('power'), 'MAG power-up', 'lit'] as [string, string, string]] : []),
    ...(powers?.on('rocket') ? [[k('rocket'), 'rocket jump', powers.rocketCharge >= 1 ? 'lit' : ''] as [string, string, string]] : []),
    ...(powers?.on('airdash') ? [[k('boost'), 'in the air: air dash', powers.dashReady && session?.player.state === 'air' ? 'lit' : ''] as [string, string, string]] : []),
    ...(powers?.on('hitch') ? [[L.mouse ? `${k('trick')} / CLICK` : k('trick'), powers.hitched ? `${k('jump')}: let go of the car` : 'behind a car: hitch', powers.hitched || (session && powers.grabbable(session)) ? 'lit' : ''] as [string, string, string]] : []),
    ...(ladder?.held ? [[k('ladder'), 'put the ladder up', 'lit'] as [string, string, string]] : []),
    [L.mouse ? `MOUSE · ${k('camReset')}` : `${k('camLeft')} ${k('camRight')} · ${k('camReset')}`, 'camera'],
    ['M / TAB', 'map'], [k('track'), 'next tune'], ['ESC', 'pause'],
  ];
  const html = rows.map(([key, what, c]) => `<div${c ? ` class="${c}"` : ''}><kbd>${key}</kbd><span>${what}</span></div>`).join('');
  if (html === keyHintsWas) return;
  keyHintsWas = html;
  keyHints.innerHTML = html;
  keyHints.classList.toggle('show', on);
}
// (a copy: the defaults' own empty list mustn't be written to)
settings.map = { ...settings.map }; Object.assign(hud.layers, settings.map);
hud.extras.route = () => route?.path ?? [];
hud.extras.skaters = () => gangs?.dots() ?? [];
hud.extras.radios = () => boomboxes?.dots() ?? [];
hud.extras.photos = () => photos?.dots() ?? [];
hud.extras.ways = () => city?.world.gates ?? [];
hud.extras.favour = () => recruits?.marks() ?? [];
hud.extras.goal = (p) => recruits?.goal(p) ?? null;
hud.extras.shops = () => stores?.dots() ?? [];
hud.extras.radar = () => !!powers?.on('radar');
hud.extras.high = () => city?.high.route.links ?? [];
hud.extras.doors = () => city?.world.rooms.flatMap((r) => (unseen(r) ? [] : r.doors.map((d) => ({ x: d.x, z: d.z, secret: !!r.secret })))) ?? [];
hud.extras.tracks = () => trains?.lines ?? [];
hud.extras.trains = () => trains?.trains.flatMap((t) => { const c = t.coaches[t.coaches.length >> 1]; return c.on ? [c] : []; }) ?? [];
hud.extras.boats = () => boats?.list ?? [];
hud.extras.planes = () => flights?.shown() ?? [];
hud.extras.lifts = () => city ? [...city.high.hoists.list, ...city.lifts.list] : [];
hud.extras.drafts = () => city?.high.drafts.list ?? [];
hud.extras.lines = () => (city?.kit.lines.lines ?? []).map((l) => ({ path: l.path, col: l.colour, name: l.name }));
const speedFx = new Overlay();
app.appendChild(speedFx.canvas);
const touch = new TouchControls(app, input, () => setPaused(true), (x, y) => holdLookUp(x, y));
// the country grid, fetched early (it's needed before the first city is built)
void loadCountries();
const menu = h('<div class="menu hidden"><div class="mpanel"><div class="mtitle">PAUSED</div><div class="msub"></div><div class="mlist"></div><div class="mfoot"></div></div></div>');
app.appendChild(menu);
// the big street map, opened from the pause menu: drag to pan, wheel / pinch / buttons to zoom
/** a line of the legend; one with a layer can be pointed at (to see that kind alone) and clicked (to show or hide it) */
const legendRow = (icon: string, t: string, note = '', layer = '') => {
  const count = layer in MAP_LAYERS && layer !== 'flag' ? layer : '';
  return `<div class="lgrow"${layer ? ` data-layer="${layer}" role="button" tabindex="0"` : ''}>${icon}<span class="lgt">${t}${note ? `<small>${note}</small>` : ''}</span>${count ? `<b class="lgc" data-c="${count}"></b>` : ''}</div>`;
};
const swatch = (bg: string, cls = '') => `<i class="lg ${cls}" style="background:${bg}"></i>`;
const bigMap = h(`<div class="bigmap hidden"><div class="bmwrap">
  <div class="bmframe"><canvas width="1400" height="1400"></canvas>
    <div class="bmzoom"><button data-z="in">+</button><button data-z="out">−</button><button data-z="me" title="Centre on me">⌖</button><button data-z="what" title="What's here? Then tap the map">?</button><button data-z="clear" title="Remove the waypoint" hidden>⚑✕</button></div>
</div>
  <div class="bmlegend">
    <div class="lgsec lgmarks"><div class="lguncov hidden"></div><div class="lgtitle">ON THE MAP<span class="lgset"><button data-set="all">ALL</button><button data-set="few">FEWER</button></span></div>
      <div class="lghint">${mobile ? 'TAP ONE TO SHOW OR HIDE IT' : 'POINT AT ONE TO SEE IT ALONE, CLICK TO SHOW OR HIDE IT'}</div>
      ${legendRow(markIcon((g, s) => drawYou(g, 15 * s, 15 * s, s * 0.95, 0.5, false)), 'YOU')}
      ${legendRow(markIcon((g, s) => drawCan(g, 15 * s, 16 * s, s * 1.3)), 'PAINT CAN', '', 'cans')}
      ${legendRow(markIcon((g, s) => drawPin(g, 15 * s, 28 * s, s * 0.95, 'tag')), 'TAG SPOT', '', 'tag')}
      ${legendRow(markIcon((g, s) => drawPin(g, 15 * s, 28 * s, s * 0.95, 'piece')), 'PIECE', '', 'piece')}
      ${legendRow(markIcon((g, s) => drawPin(g, 15 * s, 28 * s, s * 0.95, 'roof')), 'ROOFTOP PIECE', '', 'roof')}
      ${legendRow(markIcon((g, s) => drawPin(g, 15 * s, 29 * s, s * 0.8, 'tag', false, 3)), 'UP HIGH', '★ PAYS ×2, ★★ ×3', 'high')}
      ${legendRow(markIcon((g, s) => drawPin(g, 15 * s, 29 * s, s * 0.78, 'roof', false, 5)), 'CROWN PIECE', 'TOP ROOF, PAYS ×5', 'crown')}
      ${legendRow(markIcon((g, s) => drawPin(g, 15 * s, 23 * s, s * 0.78, 'piece', false, 1, 2, 1)), 'NEEDS A CREW', 'THAT MANY SKATERS WITH YOU')}
      ${legendRow(markIcon((g, s) => drawFavour(g, 15 * s, 28 * s, s * 1.1, '#ffd400')), 'A FAVOUR', 'FOR SOMEBODY WHO’LL JOIN YOU')}
      ${legendRow(markIcon((g, s) => drawPin(g, 15 * s, 28 * s, s * 0.95, 'tag', true)), 'PAINTED', '', 'done')}
      ${legendRow(markIcon((g, s) => drawSkater(g, 15 * s, 15 * s, s * 1.3, MARK.skater)), 'SKATERS', '', 'skaters')}
      ${legendRow(markIcon((g, s) => drawPhoto(g, 15 * s, 15 * s, s * 1.3)), 'PHOTO HUNT', 'SOMEBODY WITH A CAMERA', 'photos')}
      ${legendRow(markIcon((g, s) => drawRadio(g, 15 * s, 15 * s, s * 1.3, MARK.radio)), 'BOOM BOX', 'WITH ITS OWN TUNE', 'radios')}
      ${legendRow(markIcon((g, s) => drawShop(g, 15 * s, 26 * s, s * 1.2, '#ff2e88', 'S')), 'POWER-UP SHOP', 'STOP AT ITS DOOR TO TRADE', 'shops')}
      ${legendRow(markIcon((g, s) => drawDoor(g, 15 * s, 15 * s, s * 1.25)), 'WAY IN', 'A ROOM TO SKATE THROUGH', 'doors')}
      ${legendRow(markIcon((g, s) => { g.font = `${22 * s}px Bungee, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineWidth = 5 * s; g.lineJoin = 'round'; g.strokeStyle = '#14082b'; g.strokeText('?', 15 * s, 16 * s); g.fillStyle = '#ffd23a'; g.fillText('?', 15 * s, 16 * s); }), 'SECRET ROOM', 'A LAMP AND AN ARROW', 'secrets')}
      ${legendRow(markIcon((g, s) => drawArrow(g, 14 * s, 15 * s, s * 2, 0, '#2fd0ff')), 'WAY OUT', 'INTO THE SQUARE NEXT DOOR', 'ways')}
      ${legendRow(markIcon((g, s) => drawLift(g, 15 * s, 15 * s, s * 1.25)), 'LIFT', 'RIDE IT UP TO THE ROOF', 'lifts')}
      ${legendRow(markIcon((g, s) => drawDraft(g, 15 * s, 15 * s, s * 1.25)), 'UPDRAFT', 'THE GLIDER CLIMBS IN IT', 'drafts')}
      ${legendRow(markIcon((g, s) => { g.lineCap = 'round'; for (const [w, c] of [[8, '#14082b'], [4, '#ffc21a']] as [number, string][]) { g.strokeStyle = c; g.lineWidth = w * s * 0.8; g.beginPath(); g.moveTo(5 * s, 23 * s); g.lineTo(25 * s, 7 * s); g.stroke(); } }), 'HIGH ROUTE', 'WIRES AND BRIDGES', 'highway')}
      ${legendRow(markIcon((g, s) => drawFlag(g, 11 * s, 26 * s, s * 1.05)), 'WAYPOINT', '', 'flag')}
      ${legendRow(markIcon((g, s) => { g.lineCap = 'round'; for (const [w, c, d] of [[7, '#14082b', []], [3.6, '#22e4ff', [6, 5]]] as [number, string, number[]][]) { g.strokeStyle = c; g.lineWidth = w * s * 0.8; g.setLineDash(d.map((v) => v * s)); g.beginPath(); g.moveTo(7 * s, 22 * s); g.lineTo(16 * s, 12 * s); g.lineTo(27 * s, 9 * s); g.stroke(); } g.setLineDash([]); g.fillStyle = '#22e4ff'; g.strokeStyle = '#14082b'; g.lineWidth = 2 * s; g.beginPath(); g.arc(7 * s, 22 * s, 4.5 * s, 0, 7); g.fill(); g.stroke(); }), 'SKATE LINE', 'OVER THE ROOFTOPS', 'lines')}
      ${legendRow(markIcon((g, s) => drawTrain(g, 15 * s, 15 * s, s * 1.2)), 'TRAIN', 'AND ITS TRACKS', 'trains')}
      ${legendRow(markIcon((g, s) => drawBoat(g, 15 * s, 15 * s, s * 1.2)), 'BOAT', 'JUMP ABOARD', 'boats')}
      ${legendRow(markIcon((g, s) => drawPlane(g, 15 * s, 15 * s, s * 1.15, 0.6)), 'PLANE', 'ITS WINGS ARE FAIR GAME', 'planes')}
      ${legendRow(markIcon((g, s) => strokeRoute(g, [[3 * s, 22 * s], [12 * s, 8 * s], [19 * s, 20 * s], [28 * s, 7 * s]], s * 0.7)), 'YOUR ROUTE', '', 'route')}
    </div>
    <div class="lgsec"><div class="lgtitle">STREETS</div><div class="lggrid">
      ${legendRow(swatch(MAP_COLS.major, 'lgline'), 'MAJOR ROAD', '', 'major')}${legendRow(swatch(MAP_COLS.building), 'BUILDING', '', 'building')}
      ${legendRow(swatch(MAP_COLS.street, 'lgline'), 'STREET', '', 'street')}${legendRow(swatch(MAP_COLS.park), 'PARK', '', 'park')}
      ${legendRow(swatch(MAP_COLS.path, 'lgline thin'), 'PATH', '', 'path')}${legendRow(swatch(MAP_COLS.water), 'WATER', '', 'water')}
      <span class="lgpark hidden">${legendRow(swatch(MAP_COLS.coaster, 'lgline'), 'COASTER, RIDE', '', 'coaster')}</span>
      ${legendRow(swatch(MAP_COLS.plaza), 'PLAZA', '', 'plaza')}${legendRow('<i class="lg lgedge"></i>', 'EDGE')}
    </div></div>
    <div class="lgsec lgtrack"><div class="lgtitle">GPS TRACK</div>
      <div class="trk"><button class="trec" title="Record your route">● REC</button><span class="tstat"></span></div>
      <button class="tgpx" title="Download this route as a GPX file">⬇ GPX</button>
    </div>
  </div></div>
  <button class="bmclose" title="Close">✕</button>
</div>`);
app.appendChild(bigMap);
const bmCanvas = bigMap.querySelector('canvas')!;
let mapOpen = false;
const mapView = { cx: 0, cz: 0, zoom: 1 };
let mapDirty = false;
const MAP_ZMAX = 8;
function clampView() {
  mapView.zoom = Math.min(MAP_ZMAX, Math.max(1, mapView.zoom));
  const lim = hud.mapHalf * (1 - 1 / mapView.zoom);
  mapView.cx = Math.min(lim, Math.max(-lim, mapView.cx));
  mapView.cz = Math.min(lim, Math.max(-lim, mapView.cz));
  mapDirty = true;
  wake();
}
/** zoom by a factor, keeping the world point under (px, py) (canvas fractions 0..1) still */
function zoomMap(by: number, px = 0.5, py = 0.5) {
  const span = hud.mapHalf * 2;
  const wx = mapView.cx + (px - 0.5) * span / mapView.zoom, wz = mapView.cz + (py - 0.5) * span / mapView.zoom;
  mapView.zoom = Math.min(MAP_ZMAX, Math.max(1, mapView.zoom * by));
  mapView.cx = wx - (px - 0.5) * span / mapView.zoom; mapView.cz = wz - (py - 0.5) * span / mapView.zoom;
  clampView();
}
function centreMapOnMe() { if (session) { mapView.cx = session.player.pos.x; mapView.cz = session.player.pos.z; clampView(); } }
function redrawMap() { if (mapOpen && session) { hud.drawBigMap(bmCanvas, session, mapView); mapDirty = false; updateLegend(); } }
/** the legend's live counts, and the GPS track controls */
function updateLegend() {
  const gr = graffiti, set = (k: string, v: string | null) => {
    const c = bigMap.querySelector<HTMLElement>(`[data-c="${k}"]`)!;
    c.textContent = v ?? '';
    (c.parentElement as HTMLElement).classList.toggle('off', v === null);
  };
  for (const el of bigMap.querySelectorAll<HTMLElement>('[data-layer]')) {
    const l = el.dataset.layer as MapLayer, on = hud.layers[l];
    el.classList.toggle('hid', !on); el.classList.toggle('solo', hud.solo === l); el.setAttribute('aria-pressed', `${on}`);
  }
  // (each wall is counted once: under UP HIGH or CROWN PIECE if it's one of those)
  const open = (k: string) => gr ? gr.spots.filter((sp) => wallLayer(sp) === k).length : 0;
  set('cans', gr ? `${gr.cans.filter((c) => c.away <= 0).length}` : null);
  set('shops', stores?.shops.length ? `${stores.shops.length}` : null);
  set('tag', gr?.spots.length ? `${open('tag')} LEFT` : null);
  set('piece', gr?.spots.length ? `${open('piece')} LEFT` : null);
  set('roof', gr?.spots.length ? `${open('roof')} LEFT` : null);
  const up = gr?.spots.filter((sp) => sp.mult > 1 && !sp.crown && !sp.room) ?? [], hi = city?.high;
  set('high', up.length ? `${up.filter((sp) => !sp.tagged).length} LEFT` : null);
  set('crown', gr?.crown ? (gr.crown.tagged ? 'YOURS' : `${Math.round(gr.crown.c.y - (city?.world.terrainAt(gr.crown.c.x, gr.crown.c.z) ?? 0))} M UP`) : null);
  { const e = bigMap.querySelector<HTMLElement>('.lguncov')!; e.classList.toggle('hidden', !uncover); if (uncover) { const pc = Math.floor(uncover.share * 100); e.innerHTML = `<div class="lgtitle">UNCOVERED<b>${pc}%</b></div><i style="--k:${pc}%"></i><small>${uncover.done}/${uncover.blocks} BLOCKS · SKATE THERE TO FILL IT IN, OR LOOK FROM UP HIGH</small>`; } }
  const known = city?.world.rooms.filter((r) => !unseen(r)).length ?? 0;
  set('doors', known ? `${known}` : null);
  set('secrets', secrets?.rooms.length ? `${secrets.found}/${secrets.rooms.length}` : null);
  { const n = (hi?.hoists.list.length ?? 0) + (city?.lifts.list.length ?? 0); set('lifts', n ? `${n}` : null); }
  set('ways', city?.world.gates.length ? `${city.world.gates.length}` : null);
  set('drafts', hi?.drafts.list.length ? `${hi.drafts.list.length}` : null);
  set('highway', hi?.route.links.length ? `${hi.route.links.length}` : null);
  set('done', gr?.spots.length ? `${gr.done}/${gr.spots.length}` : null);
  const ln = city?.kit.lines.lines.length ?? 0;
  set('lines', ln ? `${ln}` : null);
  set('trains', trains?.trains.length ? `${trains.trains.length}` : null);
  set('boats', boats?.list.length ? `${boats.list.length}` : null);
  { const n = flights?.shown().length ?? 0; set('planes', n ? `${n}` : null); }
  const sk = hud.extras.skaters?.().length ?? 0;
  set('skaters', sk ? `${sk}` : null);
  const bx = hud.extras.radios?.().length ?? 0;
  set('radios', bx ? `${bx}` : null);
  { const n = photos?.dots().length ?? 0; set('photos', n ? `${n}` : null); }
  set('route', route && route.points > 1 ? fmtDist(route.dist) : null);
  const rec = bigMap.querySelector<HTMLElement>('.trec')!;
  rec.classList.toggle('on', !!route?.recording);
  rec.textContent = route?.recording ? '● REC' : '○ OFF';
  bigMap.querySelector<HTMLElement>('.tstat')!.textContent = route ? `${fmtDist(route.dist)} · ${fmtTime(route.seconds)}${route.recording ? '' : ' · PAUSED'}` : '';
  bigMap.querySelector<HTMLButtonElement>('.tgpx')!.disabled = !route || route.points < 2;
}
/** when the map last opened: the click a tap sends after its touch ends lands on the new map's
 * backdrop, and mustn't close it again */
let mapOpenedAt = 0;
function showMap(on: boolean) {
  if (!on && mapOpen && performance.now() - mapOpenedAt < 450) return;
  if (on) mapOpenedAt = performance.now();
  mapOpen = on; hud.solo = null;
  bigMap.classList.toggle('hidden', !on);
  menu.classList.toggle('hidden', on || !paused);
  if (on) { mapView.zoom = 1; mapView.cx = mapView.cz = 0; clampView(); redrawMap(); }
  else { setMapPick(false); whatsThis.close(); }
}
/** set (or clear) the waypoint: a flag on the map and an arrow round the minimap's rim */
function setWaypoint(wp: { x: number; z: number } | null) {
  hud.waypoint = wp;
  bigMap.querySelector<HTMLButtonElement>('[data-z="clear"]')!.hidden = !wp;
  mapDirty = true; redrawMap();
}
let mapPick = false;
/** show one kind of thing on the map alone (pointing at it in the legend) */
let soloRow: (row: HTMLElement | null) => void = () => {};
/** a place on the street map (fractions of it, and how wide it is on the screen): a waypoint put there or taken away, or what's there */
function tapMap(x: number, y: number, w: number, what: boolean) {
  const span = hud.mapHalf * 2, wx = mapView.cx + (x - 0.5) * span / mapView.zoom, wz = mapView.cz + (y - 0.5) * span / mapView.zoom;
  if (what) { lookUp(wx, wz); return; }
  const mpp = span / mapView.zoom / w, wp = hud.waypoint;
  // (the flag stands above its foot, so a tap on the flag itself counts too)
  if (wp && Math.hypot(wp.x - wx, wp.z - (wz + 12 * mpp)) < 22 * mpp) setWaypoint(null);
  else if (Math.abs(wx) < hud.mapHalf && Math.abs(wz) < hud.mapHalf) setWaypoint({ x: wx, z: wz });
}
function setMapPick(on: boolean) {
  mapPick = on;
  bigMap.querySelector('[data-z="what"]')!.classList.toggle('on', on);
  bigMap.classList.toggle('picking', on);
}

// Hold Tab / M (Select on a pad, or press and hold the minimap) for the whole square over the live
// game: where you are, the walls left to paint, cans, skaters and your route. Let go and it's gone.
const peek = h(`<div class="peek hidden"><canvas width="900" height="900"></canvas><div class="pkinfo"></div></div>`);
app.appendChild(peek);
const peekCanvas = peek.querySelector('canvas')!, peekInfo = peek.querySelector<HTMLElement>('.pkinfo')!;
let peekOn = false, peekT = 0;
function showPeek(on: boolean) {
  if (on === peekOn) return;
  peekOn = on; peekT = 0;
  peek.classList.toggle('hidden', !on);
}
function drawPeek(dt: number) {
  if (!peekOn || !session) return;
  peekT -= dt;
  if (peekT > 0) return;
  peekT = 0.25;
  hud.drawBigMap(peekCanvas, session, { cx: 0, cz: 0, zoom: 1 });
  const gr = graffiti, bits: string[] = [];
  if (gr?.spots.length) bits.push(`<b>${gr.spots.length - gr.done}</b> walls left`);
  if (uncover) bits.push(`<b>${Math.floor(uncover.share * 100)}%</b> uncovered`);
  if (gr) bits.push(`<b>${gr.cans.filter((c) => c.away <= 0).length}</b> cans`);
  const sk = hud.extras.skaters?.().length ?? 0;
  if (sk) bits.push(`<b>${sk}</b> skaters`);
  if (ladder?.pickups.length) bits.push(`<b>${ladder.pickups.length}</b> ladders lying about`);
  if (route && route.points > 1) bits.push(`${route.recording ? '● ' : ''}<b>${fmtDist(route.dist)}</b> skated`);
  peekInfo.innerHTML = bits.join(' · ');
}
{
  // press and hold the minimap for the peek; a quick tap or click opens the street map (and it stays up)
  const mm = hud.root.querySelector<HTMLElement>('.minimap')!;
  let holdT = 0, tapAt = 0;
  const on = (e: PointerEvent) => {
    e.preventDefault(); e.stopPropagation();
    tapAt = e.timeStamp; // (the event's own time: a busy frame can't make a tap look like a hold)
    clearTimeout(holdT);
    holdT = window.setTimeout(() => input.setTouchButton('map', true), 420);
  };
  const off = (e: PointerEvent) => {
    clearTimeout(holdT);
    const quick = e.type === 'pointerup' && e.timeStamp - tapAt < 450 && (e.pointerType !== 'mouse' || e.button === 0);
    input.setTouchButton('map', false);
    if (quick && mode === 'play' && session && !paused) { setPaused(true); showMap(true); }
  };
  mm.addEventListener('pointerdown', on);
  for (const ev of ['pointerup', 'pointercancel', 'pointerleave'] as const) mm.addEventListener(ev, off);
}

// "What's this?": look a spot up in the real world (from the paused view or the street map)
const whatsThis = new WhatsThis(app);
/** the field guide: this square's part of it, its pages, and the stamp for each new find */
let guide: Guide | null = null;
const guideView = new GuideView(app, renderer), stamps = new Stamps(hud.root);
const openGuide = (tab?: 'photos') => { guideView.open(guide, readPhotos().album, tab); wake(); };
/** somebody with a camera, and the photo they've given you */
let photos: PhotoQuests | null = null;
/** the crews you can get to ride with you, and whoever does */
let recruits: Recruits | null = null;
/** photos kept in the album: the oldest go when it's full */
const ALBUM = 60;
function keepShot(shot: HTMLCanvasElement, name: string) {
  const key = `album:${Date.now()}`, at = here.name;
  void toJpeg(shot).then(async (b) => {
    if (!b) return;
    await putPic(key, b);
    const k = readPhotos(); k.album.push({ key, name, at });
    while (k.album.length > ALBUM) void dropPic(k.album.shift()!.key);
    writePhotos(k);
  });
}
/** what there is to press, over the view: the crews' and the photographers' */
const asks = { crew: '', photo: '' };
guideView.onClose = () => { if (mode === 'play') { if (menuPage === 'main') buildMenu('main'); drawMenu(); stillFrame(); wake(); } };
/** pictures to take on the next frame, each from its own camera */
const shots: { cam: THREE.PerspectiveCamera; w: number; h: number; done: (c: HTMLCanvasElement) => void }[] = [];
/** (the drawing's gone from the canvas once the frame's over, so it's copied straight off it) */
/** the field guide with keys or a pad */
function guideKeys(f: typeof input.frame, dt: number) {
  if (f.pressed.pause || f.pressed.back) { guideView.close(); return; }
  const P = input.pad, pad = input.lastDevice === 'gamepad';
  if (pad && (P.pressed[PAD.l1] || P.pressed[PAD.r1])) { guideView.turn(P.pressed[PAD.r1] ? 1 : -1); return; }
  const roll = pad ? P.ly + P.ry + (P.down[PAD.dDown] ? 1 : 0) - (P.down[PAD.dUp] ? 1 : 0) : -f.moveY;
  if (Math.abs(roll) > 0.3) guideView.scroll(roll * 900 * dt);
  if (Math.abs(f.moveX) > 0.5) { if (menuCd <= 0) { menuCd = 0.28; guideView.turn(Math.sign(f.moveX)); } } else if (Math.abs(f.moveX) < 0.2) menuCd = Math.min(menuCd, 0);
}
let shotRest = 0;
/** (each is a whole frame more to draw: never two in one, nor in two running) */
function takeShots() {
  if (--shotRest > 0) return;
  shotRest = 15;
  const q = shots.shift()!, c = takeShot(q.cam, q.w, q.h); if (c) q.done(c);
}
/** a picture of the square from a camera, cut out of the middle of the frame, without you in it */
function takeShot(cam: THREE.PerspectiveCamera, w: number, h: number, withMe = false) {
  if (!scene || !session) return null;
  const me = session.player.model.root, was = me.visible, sh = session.player.shadow, wasSh = sh.visible, src = renderer.domElement, { w: pw, h: ph } = roomy, asp = w / h, full = pw / ph, v0 = cam.fov;
  if (!withMe) { me.visible = sh.visible = false; sunlight?.own(false); }
  cam.aspect = full;
  if (full < asp) cam.fov = (2 * Math.atan((Math.tan((v0 * Math.PI) / 360) * asp) / full) * 180) / Math.PI;
  cam.updateProjectionMatrix(); cam.updateMatrixWorld();
  post.render(scene, cam, session.time);
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const sw = full < asp ? pw : ph * asp, sl = full < asp ? pw / asp : ph, [px, py] = roomy.at;
  c.getContext('2d')!.drawImage(src, px + (pw - sw) / 2, py + (ph - sl) / 2, sw, sl, 0, 0, w, h);
  me.visible = was; sh.visible = wasSh; sunlight?.own(was); cam.fov = v0;
  return c;
}
/** the same from somewhere else altogether: what's near there is brought out for it, and what's near you put back */
function shotFrom(eye: THREE.Vector3, at: THREE.Vector3, fov: number, w: number, h: number) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  if (!session) return c;
  const cam = session.camera.cam.clone(), me = session.player.pos;
  cam.position.copy(eye); cam.fov = fov; cam.lookAt(at); cam.updateMatrixWorld();
  sky?.position.copy(eye);
  city?.cull.update(eye); cullNear(eye.x, eye.z, session.time, true, cam);
  post.keepColour(eye);
  // (nor anybody of yours with their back to it)
  const back = recruits?.mates.aside(eye, 2.6), got = takeShot(cam, w, h) ?? c;
  back?.();
  sky?.position.copy(session.camera.cam.position);
  city?.cull.update(session.camera.cam.position); cullNear(me.x, me.z, session.time, true, session.camera.cam);
  post.keepColour(me);
  return got;
}
/** something new for the guide that hasn't a model to pose: a photo of it, from where you're standing */
function snapFor(t: Thing) {
  if (!session || !SNAPPED.has(t.id.split(':')[0] as never)) return;
  const from = session.camera.cam, cam = from.clone();
  if (!t.room) {
    // (from your own eyes, not from behind you, unless there's a tree in them)
    const at = new THREE.Vector3(t.x, t.y, t.z), eye = session.player.pos.clone(); eye.y += 2.1;
    if (eye.distanceTo(at) > t.r * 1.2 + 2 && !city?.props.leaves(eye, at)) cam.position.copy(eye);
    cam.lookAt(at);
    cam.fov = Math.min(62, Math.max(14, (2 * Math.atan((t.r * 1.25) / Math.max(1, cam.position.distanceTo(new THREE.Vector3(t.x, t.y, t.z)))) * 180) / Math.PI));
  }
  shots.push({ cam, w: 240, h: 168, done: (c) => { void toJpeg(c, 0.8).then((b) => { if (b) void putPic(`guide:${t.id}`, b); }); } });
}
let viewPick = false;
/** come to by pressing on the view while skating: out of it, and you're skating again */
let viewQuick = false;
const pickHint = h('<div class="wtpick hidden"><span>TAP ANYTHING TO LOOK IT UP</span><button>◂ BACK</button></div>');
app.appendChild(pickHint);
const pickPin = h('<div class="wtpin hidden"></div>');
app.appendChild(pickPin);
whatsThis.onClose = () => { pickPin.classList.add('hidden'); if (viewPick && viewQuick) endViewPick(); else if (viewPick) pickHint.classList.remove('hidden'); wake(); };
pickHint.querySelector('button')!.addEventListener('click', () => endViewPick());
function startViewPick() {
  if (!session) return;
  viewPick = true; viewQuick = false;
  menu.classList.add('hidden');
  pickHint.classList.remove('hidden');
  app.classList.add('picking');
}
function endViewPick() {
  viewPick = false;
  whatsThis.close();
  pickHint.classList.add('hidden'); pickPin.classList.add('hidden');
  app.classList.remove('picking');
  const quick = viewQuick; viewQuick = false;
  if (quick && paused && !mapOpen) setPaused(false);
  else if (paused && !mapOpen) { menu.classList.remove('hidden'); drawMenu(); }
}
/** look up the real place at local (x, z): the game's own names for it travel along */
function lookUp(x: number, z: number) {
  if (!city) return;
  const md = city.md;
  const b = md.buildings.find((b) => b.name && pointInRing(x, z, b.outer));
  let poi: string | undefined, bd = 30;
  for (const p of md.pois) { if (!p.name) continue; const d = Math.hypot(p.x - x, p.z - z); if (d < bd) { bd = d; poi = p.name; } }
  pickHint.classList.add('hidden'); // (the card goes where that is)
  void whatsThis.open(md.proj.lat(z), md.proj.lon(x), { building: b?.name, poi: poi !== b?.name ? poi : undefined });
}
const pickRay = new THREE.Raycaster(), pickNdc = new THREE.Vector2();
/** march a ray through the collision world (ground, roofs, decks): the first point under a surface */
function pickWorld(ray: THREE.Ray, max: number): THREE.Vector3 | null {
  if (!city) return null;
  const p = new THREE.Vector3(), w = city.world;
  // (as seen from the height the ray was at just before: a bridge or an awning overhead isn't in the way)
  let from = ray.origin.y;
  const under = () => p.y <= w.groundAt(p.x, p.z, Math.max(from, p.y));
  for (let t = 0.5, step = 0.5; t < max; t += step, step = Math.min(4, step * 1.08)) {
    ray.at(t, p);
    if (!under()) { from = p.y; continue; }
    // back off and close in, so the point sits on the wall or roof and not inside it
    let a = t - step, b = t;
    for (let i = 0; i < 8; i++) { const m = (a + b) / 2; ray.at(m, p); if (under()) b = m; else a = m; }
    return ray.at(b, p);
  }
  return null;
}
/** look up whatever is under a screen point (a tap in look-up mode, or a long press while skating) */
function pickAt(cx: number, cy: number) {
  if (!session || !city) return;
  const r = app.getBoundingClientRect();
  pickNdc.set(((cx - r.left) / r.width) * 2 - 1, -((cy - r.top) / r.height) * 2 + 1);
  pickRay.setFromCamera(pickNdc, session.camera.cam);
  let hit: { point: THREE.Vector3 } | undefined = pickRay.intersectObject(city.group, true).find((h) => (h.object as THREE.Mesh).isMesh && h.object.visible);
  // the collision world too: with MEMORY SAVER on the meshes have let go of their vertices
  const w = pickWorld(pickRay.ray, hit ? hit.point.distanceTo(pickRay.ray.origin) : 1500);
  if (w) hit = { point: w };
  if (!hit) { hud.announce('NOTHING THERE', '#9af3ff', '', 'reply'); return; }
  pickPin.style.left = `${cx - r.left}px`; pickPin.style.top = `${cy - r.top}px`;
  pickPin.classList.remove('hidden');
  lookUp(hit.point.x, hit.point.z);
}
/** press and hold on the view: pause and look that spot up */
function holdLookUp(x: number, y: number) {
  if (mode !== 'play' || !session || mapOpen || viewPick || paused) return;
  setPaused(true);
  startViewPick();
  viewQuick = true;
  pickAt(x, y);
}
{
  let down: { x: number; y: number } | null = null;
  renderer.domElement.addEventListener('pointerdown', (e) => { down = { x: e.clientX, y: e.clientY }; });
  renderer.domElement.addEventListener('pointerup', (e) => {
    if (!viewPick || !down || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 8) return;
    pickAt(e.clientX, e.clientY);
  });
}
{
  const frac = (e: { clientX: number; clientY: number }) => { const r = bmCanvas.getBoundingClientRect(); return [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height, r.width] as const; };
  bmCanvas.addEventListener('wheel', (e) => { e.preventDefault(); const [x, y] = frac(e); zoomMap(Math.exp(-e.deltaY * (e.deltaMode ? 0.05 : 0.0018)), x, y); }, { passive: false });
  const ptrs = new Map<number, { x: number; y: number }>();
  let pinch = 0;
  let downAt: { x: number; y: number; moved: number } | null = null;
  bmCanvas.addEventListener('pointerdown', (e) => { bmCanvas.setPointerCapture(e.pointerId); ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY }); pinch = 0; downAt = ptrs.size === 1 ? { x: e.clientX, y: e.clientY, moved: 0 } : null; });
  // a tap (not a drag) drops your waypoint there (tap the flag again to take it away); in look-up
  // mode it asks what's there instead
  bmCanvas.addEventListener('pointerup', (e) => {
    if (!downAt || Math.hypot(e.clientX - downAt.x, e.clientY - downAt.y) > 8) return;
    tapMap(...frac(e), mapPick);
  });
  bmCanvas.addEventListener('pointermove', (e) => {
    const p = ptrs.get(e.pointerId);
    if (!p) return;
    const [, , w] = frac(e);
    if (ptrs.size === 1) {
      const mpp = (hud.mapHalf * 2) / mapView.zoom / w; // metres per css pixel
      mapView.cx -= (e.clientX - p.x) * mpp; mapView.cz -= (e.clientY - p.y) * mpp; clampView();
    }
    p.x = e.clientX; p.y = e.clientY;
    if (ptrs.size === 2) {
      const [a, b] = [...ptrs.values()], d = Math.hypot(a.x - b.x, a.y - b.y);
      if (pinch) { const [x, y] = frac({ clientX: (a.x + b.x) / 2, clientY: (a.y + b.y) / 2 }); zoomMap(d / pinch, x, y); }
      pinch = d;
    }
  });
  const up = (e: PointerEvent) => { ptrs.delete(e.pointerId); pinch = 0; };
  bmCanvas.addEventListener('pointerup', up); bmCanvas.addEventListener('pointercancel', up);
  bmCanvas.addEventListener('dblclick', (e) => { const [x, y] = frac(e); zoomMap(2, x, y); });
  bigMap.querySelector('.bmzoom')!.addEventListener('click', (e) => {
    const z = (e.target as HTMLElement).dataset.z;
    if (z === 'what') { setMapPick(!mapPick); return; }
    if (z === 'clear') { setWaypoint(null); return; }
    if (z === 'in') zoomMap(1.6); else if (z === 'out') zoomMap(1 / 1.6); else if (z === 'me') { if (mapView.zoom < 3) mapView.zoom = 3; centreMapOnMe(); }
  });
  bigMap.querySelector('.bmclose')!.addEventListener('click', () => showMap(false));
  // the legend: pointing at a kind of thing shows it alone, a click shows or hides it for good
  const legend = bigMap.querySelector<HTMLElement>('.bmlegend')!;
  const rowOf = (e: Event) => (e.target as Element | null)?.closest?.<HTMLElement>('[data-layer]') ?? null;
  const solo = (l: MapLayer | null) => { if (hud.solo === l) return; hud.solo = l; redrawMap(); };
  // (just clicked: see what that did, till the pointer goes elsewhere)
  let clicked: HTMLElement | null = null;
  legend.addEventListener('pointerover', (e) => {
    if (e.pointerType !== 'mouse') return;
    const row = rowOf(e);
    if (row && row === clicked) return;
    clicked = null;
    solo(row && !row.classList.contains('off') ? (row.dataset.layer as MapLayer) : null);
  });
  legend.addEventListener('pointerleave', () => { clicked = null; solo(null); });
  soloRow = (row) => solo(row && !row.classList.contains('off') ? (row.dataset.layer as MapLayer) : null);
  const setLayers = (to: Record<string, boolean>) => { Object.assign(hud.layers, to); Object.assign(settings.map, to); save(); hud.solo = null; redrawMap(); };
  const flip = (row: HTMLElement) => { const l = row.dataset.layer!; clicked = row; setLayers({ [l]: !hud.layers[l] }); };
  legend.addEventListener('click', (e) => {
    const set = (e.target as HTMLElement).dataset.set;
    if (set) { setLayers(set === 'all' ? Object.fromEntries([...Object.keys(MAP_LAYERS), ...Object.keys(MAP_GROUND)].map((k) => [k, true])) : { ...MAP_LAYERS, ...MAP_GROUND }); return; }
    const row = rowOf(e); if (row) flip(row);
  });
  legend.addEventListener('keydown', (e) => { const row = rowOf(e); if (row && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); e.stopPropagation(); flip(row); } });
  bigMap.querySelector('.trec')!.addEventListener('click', () => {
    if (!route) return;
    route.setRecording(!route.recording);
    hud.announce(route.recording ? 'GPS TRACK ON' : 'GPS TRACK PAUSED', '#ff2e88', '', 'reply');
    mapDirty = true; redrawMap();
  });
  bigMap.querySelector('.tgpx')!.addEventListener('click', () => { if (route && route.points > 1) { route.save(); route.download(); } });
  // a click on the dark backdrop (not the map or legend) closes it
  bigMap.addEventListener('click', (e) => { if (e.target === bigMap) showMap(false); });
}
// the tag maker: from the pause menu or the globe screen
const maker = new TagMaker(app);
function openMaker() {
  menu.classList.add('hidden');
  input.exitPointerLock();
  void maker.open(design, (d) => {
    design = d;
    saveDesign(d);
    void graffiti?.setDesign(d);
    if (paused) { menu.classList.remove('hidden'); drawMenu(); }
    hud.announce(d.text, d.fill, '', 'reply');
  });
}

let audio: AudioEngine | null = null;
let babble: Babble | null = null;
let walkman: Walkman | null = null;
let deck: MenuDeck | null = null;

// ---------------------------------------------------------------------------
// globe screen
// ---------------------------------------------------------------------------
const globe = new GlobeView(renderer.domElement, labels, renderer.capabilities.maxTextureSize);
labels.style.display = 'none';
const dmap = new DetailMap(300, HALF * 2);
gscreen.querySelector('.dslot')!.appendChild(dmap.canvas);
const pickBox = gscreen.querySelector<HTMLElement>('.gpick')!;
// Links out (Wikipedia, Google Maps, OpenStreetMap...) would take the player out of the game, and
// with no connection out of the installed app into an error page: offline they do nothing, and on a
// touch screen they ask first (a thumb on the wrong spot shouldn't leave the game).
document.addEventListener('click', (e) => {
  const a = (e.target as Element | null)?.closest?.('a[href^="http"]') as HTMLAnchorElement | null;
  if (!a || a.origin === location.origin) return;
  if (!navigator.onLine) {
    e.preventDefault(); e.stopPropagation();
    const t = h('<div class="toast">OFFLINE · LINK NOT OPENED</div>');
    app.appendChild(t); setTimeout(() => t.remove(), 2200);
  } else if (touchy() && !confirm(`Open ${a.hostname} in your browser? It leaves the game.`)) { e.preventDefault(); e.stopPropagation(); }
}, true);

/** the pick card; on a phone it takes the place of the search panel, so show one or the other */
function showPick(on: boolean) {
  pickBox.classList.toggle('hidden', !on);
  gscreen.classList.toggle('picking', on);
}
pickBox.querySelector('.gpclose')!.addEventListener('click', () => showPick(false));
const pname = pickBox.querySelector<HTMLElement>('.pname')!, pll = pickBox.querySelector<HTMLElement>('.ll')!;
let reverseTimer = 0;
let pickName = '';
const showLL = (lat: number, lon: number) => { pll.textContent = `${Math.abs(lat).toFixed(4)}°${lat >= 0 ? 'N' : 'S'}  ${Math.abs(lon).toFixed(4)}°${lon >= 0 ? 'E' : 'W'}`; };
// Take the game's folder out from under any caching service worker the hosting site runs (see
// public/sw.js): ours has no fetch handler, so map downloads go straight to the network.
const swReady: Promise<void> = (async () => {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return;
  const url = new URL('sw.js', location.href).href;
  try {
    await navigator.serviceWorker.register(url, { scope: './' });
    if (navigator.serviceWorker.controller?.scriptURL === url) return;
    await Promise.race([
      new Promise<void>((r) => navigator.serviceWorker.addEventListener('controllerchange', () => r(), { once: true })),
      new Promise<void>((r) => setTimeout(r, 2500)),
    ]);
  } catch { /* not allowed here (private mode, file://): carry on */ }
})();

// Installed as an app (or ?offline=1 to try it in a tab): ask the service worker to save everything
// the game needs, every preset's map and topography included, so it plays with no connection.
const installed = () => ['standalone', 'fullscreen', 'minimal-ui'].some((m) => matchMedia(`(display-mode: ${m})`).matches)
  || (navigator as { standalone?: boolean }).standalone === true;
const offlineLine = gscreen.querySelector<HTMLElement>('.goffline')!;
function saveOffline(force = false) {
  if (!(force || installed() || q.get('offline') === '1')) return;
  void swReady.then(async () => {
    const sw = navigator.serviceWorker?.controller ?? (await navigator.serviceWorker?.ready)?.active;
    if (!sw) return;
    void navigator.storage?.persist?.();
    sw.postMessage({ type: 'offline', wav: samplesNeedWav() });
  });
}
navigator.serviceWorker?.addEventListener('message', (e) => {
  const m = e.data as { type: string; done?: number; total?: number; bytes?: number; failed?: number; stale?: boolean };
  const mb = (b = 0) => `${(b / 1e6).toFixed(0)} MB`;
  if (m.type === 'offline-progress') {
    if (!m.total) return;
    offlineLine.textContent = `SAVING FOR OFFLINE… ${Math.round(((m.done ?? 0) / m.total) * 100)}%`;
  } else if (m.type === 'offline-ready') offlineLine.textContent = `✓ PLAYS OFFLINE · ${PLACES.length} PRESETS · ${mb(m.bytes)}${m.stale ? ' (saved copy)' : ''}`;
  else if (m.type === 'offline-error') offlineLine.textContent = m.failed ? `OFFLINE COPY INCOMPLETE (${m.failed} files): retries next launch` : '';
  else return;
  offlineLine.classList.toggle('hidden', !offlineLine.textContent);
});
// installing from a browser tab: start saving there, so the app's first launch finds it ready
window.addEventListener('appinstalled', () => saveOffline(true));

async function reverse(lat: number, lon: number) {
  clearTimeout(reverseTimer);
  reverseTimer = window.setTimeout(async () => {
    try {
      await swReady;
      const r = await fetch(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=14&accept-language=${encodeURIComponent(navigator.language || "en")}&lat=${lat.toFixed(5)}&lon=${lon.toFixed(5)}`);
      const j = await r.json();
      const a = j.address ?? {};
      const local = a.neighbourhood || a.suburb || a.quarter || a.city_district || a.village || a.town || a.hamlet;
      const city = a.city || a.town || a.county || a.state;
      const n = [local, city !== local ? city : '', a.country].filter(Boolean).slice(0, 2).join(', ');
      if (globe.pick && Math.abs(globe.pick.lat - lat) < 1e-6 && Math.abs(globe.pick.lon - lon) < 1e-6) { pickName = favorites.title(lat, lon) ?? (n || j.name || 'Somewhere'); pname.textContent = pickName; }
    } catch { /* offline: keep the coordinates */ }
  }, 900);
}
globe.onPick = (p: Pick) => {
  if (mode !== 'loading') showPick(true);
  // (a favourite goes by the name you gave it, however you got to it)
  pickName = p.name = favorites.title(p.lat, p.lon) ?? p.name;
  pname.textContent = p.name || 'Somewhere…';
  showLL(p.lat, p.lon);
  dmap.set(p.lat, p.lon);
  if (!p.name) reverse(p.lat, p.lon);
  syncFav();
  audio?.fx('blipHi', 0.4);
  if (input.lastDevice === 'gamepad') nav.want = '.gpick .go';
};
dmap.onMove = (lat, lon) => { globe.movePick(lat, lon); showLL(lat, lon); pname.textContent = 'Somewhere…'; pickName = ''; reverse(lat, lon); syncFav(); };
// presets
const presets = gscreen.querySelector<HTMLElement>('.gpresets')!;
// your tag, and the squares you've been painting
const tmChip = h('<div class="chip tmbtn">✎ TAG MAKER</div>');
tmChip.addEventListener('click', openMaker);
const gdChip = h('<div class="chip gdbtn">FIELD GUIDE</div>');
gdChip.addEventListener('click', () => openGuide());
// (a quiet way to the sync page, where there's one: Settings has it too)
const syncLink = h('<button type="button" class="gsync hidden"></button>');
syncLink.addEventListener('click', () => { setup = true; menu.classList.remove('hidden'); menu.classList.add('setup'); syncLink.blur(); openCloud(true); });
const gwalls = h('<div class="gwalls"></div>');
gscreen.querySelector('.gside')!.insertBefore(gwalls, gscreen.querySelector('.ghelp'));
function renderWalls() {
  const list = Graffiti.progress().slice(0, 6);
  gwalls.innerHTML = list.length ? '<div class="gw-h"><span>YOUR WALLS</span></div>' : '';
  const chips = h('<div class="gw-c"></div>'); chips.append(gdChip, tmChip, syncLink);
  gwalls.prepend(chips);
  for (const w of list) {
    const row = h(`<div class="gw"><span></span><b>${w.done}/${w.total}</b></div>`);
    row.querySelector('span')!.textContent = (w.done === w.total ? '★ ' : '') + (favorites.title(w.lat, w.lon) ?? w.name);
    row.addEventListener('click', () => { pickName = w.name; globe.select(w.lat, w.lon, w.name, true); });
    gwalls.appendChild(row);
  }
}
renderWalls();
// photos other players have hidden, wherever they are
const ghunts = h('<div class="gwalls ghunts"></div>');
gscreen.querySelector('.gside')!.insertBefore(ghunts, gscreen.querySelector('.ghelp'));
async function renderHunts() {
  if (!cloud.available) return;
  const done = new Set(readPhotos().done), l = (await newHunts()).filter((x) => !done.has(huntId(x)) && !(cloud.uid && x.id.startsWith(`${cloud.uid}_`))).slice(0, 5);
  if (l.length) await loadCountries();
  ghunts.innerHTML = l.length ? '<div class="gw-h"><span>PHOTOS TO FIND</span></div>' : '';
  for (const x of l) {
    const row = h('<div class="gw"><span></span><b></b></div>');
    row.querySelector('span')!.textContent = placeOf(x); row.querySelector('b')!.textContent = x.found ? `${x.found}×` : 'NEW'; row.title = `hidden by ${nameOf(x.who)}`;
    row.addEventListener('click', () => {
      // (a preset, if it's in one: they load at once)
      const p = PLACES.find((q1) => Math.max(Math.abs(q1.lat - x.lat) * 110574, Math.abs(q1.lon - x.lon) * 111320 * Math.cos((x.lat * Math.PI) / 180)) < HALF - 60), at = p ?? squareFor(x);
      pickName = p ? `${p.name}, ${p.sub}` : '';
      globe.select(at.lat, at.lon, pickName, true);
      arrive = { pos: null, way: null, shot: x }; huntPick = { lat: round5(at.lat), lon: round5(at.lon) };
    });
    ghunts.appendChild(row);
  }
}
/** the square a photo was picked for, or a link's to: picking another lets go of it */
let huntPick: { lat: number; lon: number } | null = null;
setTimeout(() => void renderHunts(), 2500);
// your GPS tracks: the last few routes, kept in this browser
const groutes = h('<div class="gwalls groutes"></div>');
gscreen.querySelector('.gside')!.insertBefore(groutes, gscreen.querySelector('.ghelp'));
/** a little drawing of a route's shape */
function routeThumb(r: SavedRoute) {
  const c = document.createElement('canvas'), S = 34, k = 2;
  c.width = c.height = S * k; c.className = 'rthumb';
  const g = c.getContext('2d')!, pts = r.segs.flat();
  if (!pts.length) return c;
  const cl = Math.cos(r.lat * Math.PI / 180);
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const [la, lo] of pts) { x0 = Math.min(x0, lo * cl); x1 = Math.max(x1, lo * cl); y0 = Math.min(y0, -la); y1 = Math.max(y1, -la); }
  const sc = (S - 8) * k / Math.max(1e-9, x1 - x0, y1 - y0), ox = (S * k - (x1 - x0) * sc) / 2, oy = (S * k - (y1 - y0) * sc) / 2;
  g.lineJoin = g.lineCap = 'round'; g.lineWidth = 2.2 * k; g.strokeStyle = MARK.route;
  for (const sg of r.segs) { g.beginPath(); sg.forEach(([la, lo], i) => { const x = ox + (lo * cl - x0) * sc, y = oy + (-la - y0) * sc; if (i) g.lineTo(x, y); else g.moveTo(x, y); }); g.stroke(); }
  return c;
}
function renderRoutes() {
  const list = RouteRecorder.saved();
  groutes.innerHTML = list.length ? `<div class="gw-h"><span>YOUR ROUTES</span></div>` : '';
  if (!list.length) return;
  for (const r of list) {
    const d = new Date(r.t0);
    const row = h(`<div class="gw groute"><span class="rtxt"><span class="rname"></span><small></small></span><button class="rdl" title="Download GPX">⬇</button><button class="rdel" title="Forget this route">✕</button></div>`);
    row.prepend(routeThumb(r));
    row.querySelector('.rname')!.textContent = favorites.title(r.lat, r.lon) ?? r.name.split(',')[0];
    row.querySelector('small')!.textContent = `${d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })} ${d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })} · ${fmtDist(r.dist)} · ${fmtTime((r.t1 - r.t0) / 1000)}`;
    row.title = `${r.name}: skate it again`;
    row.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest('button');
      if (b?.classList.contains('rdl')) { RouteRecorder.download(r); return; }
      if (b?.classList.contains('rdel')) { RouteRecorder.remove(r.id); renderRoutes(); return; }
      pickName = r.name; globe.select(r.lat, r.lon, r.name, true);
    });
    groutes.appendChild(row);
  }
}
renderRoutes();
// the presets, grouped by what kind of place they are or by where on Earth they are
// favourites: up to ten squares of your own, kept (map and topography) for offline play
const favBtn = pickBox.querySelector<HTMLButtonElement>('.gfav.star')!, renBtn = pickBox.querySelector<HTMLButtonElement>('.gren')!, favMsg = pickBox.querySelector<HTMLElement>('.gfavmsg')!;
/** download a favourite's map and topography into the favourites cache */
/** straight to the quick map, by the player's own setting (or ?src=quick) */
const quickFirst = () => settings.quick || q.get('src') === 'quick';
async function saveFavorite(lat: number, lon: number): Promise<boolean> {
  // the same point a game started there uses, so the saved topography matches its grid exactly
  lat = round5(lat); lon = round5(lon);
  try {
    await swReady;
    const osm = await fetchOsm(lat, lon, () => {});
    // (nobody's waiting to play it: the traced buildings get all the time they need)
    if (await fillHouses(osm, lat, lon, undefined, 30_000) || osmSource.get(osm) !== 'fav') await storeFav('osm', lat, lon, JSON.stringify(osm));
    await fetchTerrain(new Proj(lat, lon), TERRAIN_HALF, TERRAIN_STEP, () => {});
    return await favSaved(lat, lon);
  } catch { return false; }
}
const savedText = async (lat: number, lon: number) => (await favSimple(round5(lat), round5(lon))) ? '✓ SAVED FOR OFFLINE (QUICK MAP)' : '✓ SAVED FOR OFFLINE PLAY';
/** mark the favourites saved from the quick map */
function badgeFavs() {
  for (const c of presets.querySelectorAll<HTMLElement>('.chip.fav')) void favSimple(+c.dataset.lat!, +c.dataset.lon!).then((is) => {
    c.querySelector('i')?.remove();
    if (is) { c.appendChild(h('<i>QUICK</i>')); c.title = 'Saved from the quick map: skate it online to get the full one'; } else c.removeAttribute('title');
  });
}
/** on the globe with nothing going on: complete the favourites that were saved without the buildings the map lacks */
let toppedUp = false;
function topUp() {
  setTimeout(() => { if (toppedUp || mode !== 'globe' || !navigator.onLine) return; toppedUp = true; void topUpFavorites(() => mode === 'globe'); }, 8000);
}
/** the star, the pencil and the name on the card */
function starred() {
  const p = globe.pick, on = !!p && favorites.has(p.lat, p.lon);
  favBtn.textContent = on ? '★' : '☆';
  favBtn.classList.toggle('on', on);
  favBtn.title = on ? 'Remove from favourites' : `Save to favourites (${favorites.list().length}/${MAX_FAVS})`;
  renBtn.hidden = !on;
  pname.classList.toggle('mine', on);
}
// your progress on your other devices, for whoever's signed in (Settings ▸ SYNC DEVICES)
/** the square on its way in has read what was kept: from here it's in memory, and written from there */
let keptRead = false;
const cloud = makeCloud({
  canTake: () => mode === 'globe' || mode === 'boot' || (mode === 'loading' && !keptRead),
  took: (gone) => {
    for (const f of gone) void dropFav(f.lat, f.lon);
    design = loadDesign(); prefsIn();
    renderPresets(); renderWalls(); renderRoutes(); syncFav();
  },
  changed: () => { drawSync(); if (menuPage === 'cloud' && (paused || setup)) { buildMenu('cloud'); drawMenu(); } },
});
/** settings that have come from another device: yours, not that device's (cloud/keep.ts) */
function prefsIn() {
  let got: Record<string, unknown> = {}; try { got = JSON.parse(localStorage.getItem('celplanet-settings') ?? '{}'); } catch { return; }
  const to = settings as unknown as Record<string, unknown>;
  for (const k of YOURS) if (typeof got[k] === typeof to[k] && got[k] !== null) to[k] = got[k];
  const most = (k: 'who' | 'keys' | 'cam' | 'stick' | 'boost' | 'helpers', n: number) => { settings[k] = Number.isInteger(settings[k]) ? Math.max(0, Math.min(n - 1, settings[k])) : defaults[k]; };
  most('who', CREW.length); most('keys', LAYOUTS.length); most('cam', 3); most('stick', 3); most('boost', BOOST_LEVELS.length); most('helpers', HELP_NAMES.length);
  if (!TIMES.includes(settings.time)) settings.time = 'live';
  input.layout = LAYOUTS[settings.keys]; input.invertY = settings.invertY; input.stickSpeed = STICKS[settings.stick]; input.shake = settings.shake; TUNE.boost = BOOST_LEVELS[settings.boost]; hud.helpers = settings.helpers; Object.assign(hud.layers, settings.map);
  drawCrew(); if (setup) { const at = sel; buildMenu('settings'); sel = at; drawMenu(); }
}
const ago = (t: number) => { const m = Math.floor((Date.now() - t) / 60_000); return m < 1 ? 'JUST NOW' : m < 60 ? `${m} MIN AGO` : m < 1440 ? `${Math.floor(m / 60)} H AGO` : `${Math.floor(m / 1440)} DAYS AGO`; };
/** DELETE CLOUD SAVE has been pressed once */
let sure = false;
/** the sync page was opened from the globe, and goes back there */
let cloudFromGlobe = false;
function openCloud(fromGlobe: boolean) { cloudFromGlobe = fromGlobe; sure = false; void cloud.load().catch(() => {}); buildMenu('cloud'); sel = 0; drawMenu(); }
function drawSync() {
  syncLink.classList.toggle('hidden', !cloud.available);
  const on = cloud.signedIn || (cloud.wanted && cloud.state === 'busy');
  syncLink.textContent = !on ? 'sign in to sync' : cloud.state === 'busy' ? 'syncing…' : cloud.state === 'error' ? 'sync waiting' : '✓ synced';
}
drawSync();
function syncFav() {
  const p = globe.pick;
  starred();
  favMsg.textContent = '';
  if (p && favorites.has(p.lat, p.lon)) void favSaved(p.lat, p.lon).then(async (ok) => { const t = ok ? await savedText(p.lat, p.lon) : ''; if (globe.pick === p && ok) favMsg.textContent = t; });
}
/** a favourite's name changed: everywhere it's showing */
function nowCalled(lat: number, lon: number, name: string) {
  const p = globe.pick, near = (a: number, b: number) => Math.abs(a - b) < 3e-5;
  if (p && near(p.lat, lat) && near(p.lon, lon)) { pickName = p.name = name; pname.textContent = name; }
  if (session && near(here.lat, lat) && near(here.lon, lon)) { here.name = name; hud.setPlace(name, here.lat, here.lon); }
  renderPresets(); renderWalls(); renderRoutes();
}
async function renameFavorite(lat: number, lon: number) {
  const f = favorites.find(lat, lon);
  if (!f) return;
  const v = await askName(app, 'NAME THIS PLACE', f.name, f.place ?? f.name);
  if (v === null) return;
  const name = favorites.rename(lat, lon, v);
  if (name) nowCalled(lat, lon, name);
}
/** star or unstar a square; saves it for offline play when starred. Returns whether it is now a favourite */
async function toggleFavorite(lat: number, lon: number, name: string, msg: (t: string) => void): Promise<boolean> {
  const was = favorites.find(lat, lon);
  if (was) { favorites.remove(lat, lon); if (was.place !== undefined) nowCalled(lat, lon, was.place); renderPresets(); return false; }
  if (!favorites.add({ lat, lon, name })) { msg(`${MAX_FAVS} FAVORITES SAVED: UNSTAR ONE FIRST`); return false; }
  renderPresets();
  msg('SAVING FOR OFFLINE…');
  const ok = await saveFavorite(lat, lon);
  if (ok) badgeFavs();
  msg(ok ? await savedText(lat, lon) : 'NOT SAVED FOR OFFLINE YET: it will be when you skate it');
  return true;
}
favBtn.addEventListener('click', async () => {
  const p = globe.pick;
  if (!p) return;
  const said = (t: string) => { if (globe.pick === p) favMsg.textContent = t; };
  await toggleFavorite(p.lat, p.lon, (pickName || pname.textContent || 'Somewhere').replace(/…$/, ''), said);
  if (globe.pick === p) starred();
});
const renamePick = () => { const p = globe.pick; if (p && favorites.has(p.lat, p.lon)) void renameFavorite(p.lat, p.lon); };
renBtn.addEventListener('click', renamePick);
pname.addEventListener('click', renamePick);
const pickPlace = (p: Place) => globe.select(p.lat, p.lon, `${p.name}, ${p.sub}`, true);
let groupBy: 'type' | 'region' = localStorage.getItem('celplanet.presetGroups') === 'region' ? 'region' : 'type';
function renderPresets() {
  presets.innerHTML = '';
  const bar = h(`<div class="gp-bar"><div class="chip rand">🎲 RANDOM</div><span class="gp-tog"><b data-g="type">BY TYPE</b><b data-g="region">BY REGION</b></span></div>`);
  bar.querySelector('.rand')!.addEventListener('click', () => pickPlace(PLACES[Math.floor(Math.random() * PLACES.length)]));
  for (const b of bar.querySelectorAll<HTMLElement>('[data-g]')) {
    b.classList.toggle('on', b.dataset.g === groupBy);
    b.addEventListener('click', () => { groupBy = b.dataset.g as typeof groupBy; localStorage.setItem('celplanet.presetGroups', groupBy); renderPresets(); });
  }
  presets.appendChild(bar);
  if (favorites.list().length) {
    const favs = favorites.list();
    const g = h(`<div class="gp-group"><div class="gp-h"></div><div class="gp-chips"></div></div>`);
    g.querySelector('.gp-h')!.textContent = `★ FAVORITES`;
    const chips = g.querySelector('.gp-chips')!;
    for (const f of favs) {
      const c = h('<div class="chip fav"></div>');
      c.textContent = f.name; c.dataset.lat = String(f.lat); c.dataset.lon = String(f.lon);
      c.addEventListener('click', () => { pickName = f.name; globe.select(f.lat, f.lon, f.name, true); });
      chips.appendChild(c);
    }
    presets.appendChild(g);
    badgeFavs();
  }
  // (a starred one is up there among the favorites, and not here as well)
  const rest = PLACES.filter((p) => !favorites.has(p.lat, p.lon));
  const groups: [string, Place[]][] = groupBy === 'type'
    ? PLACE_TYPES.map((t) => [t.label, rest.filter((p) => p.type === t.id)])
    : REGION_LABELS.map(([id, label]) => [label, rest.filter((p) => regionOf(p).id === id)]);
  for (const [label, list] of groups) {
    if (!list.length) continue;
    const g = h(`<div class="gp-group"><div class="gp-h"></div><div class="gp-chips"></div></div>`);
    g.querySelector('.gp-h')!.textContent = label;
    for (const p of list) {
      const c = h('<div class="chip place"><span></span><small></small></div>');
      c.firstChild!.textContent = p.name; c.lastChild!.textContent = p.sub.split(',')[0]; c.title = `${p.name}, ${p.sub}`;
      c.addEventListener('click', () => pickPlace(p));
      g.querySelector('.gp-chips')!.appendChild(c);
    }
    presets.appendChild(g);
  }
}
renderPresets();
// search (OpenStreetMap Nominatim; one request per submit)
const form = gscreen.querySelector<HTMLFormElement>('.gsearch')!, results = gscreen.querySelector<HTMLElement>('.gresults')!;
const gsideEl = gscreen.querySelector<HTMLElement>('.gside')!;
/** while results are up they get the whole panel (the presets come back when they close) */
const showResults = (on: boolean) => { results.classList.toggle('hidden', !on); gsideEl.classList.toggle('searching', on); };
const resultsHead = (text: string) => {
  const head = h(`<div class="grhead"><span></span><b class="grclose">✕ CLOSE</b></div>`);
  head.querySelector('span')!.textContent = text;
  head.querySelector('.grclose')!.addEventListener('click', () => showResults(false));
  results.appendChild(head);
};
form.addEventListener('submit', async (e) => {
  e.preventDefault();
  const v = form.querySelector('input')!.value.trim();
  if (!v) return;
  showResults(true);
  results.innerHTML = '';
  resultsHead('searching…');
  try {
    await swReady;
    const r = await fetch(`https://nominatim.openstreetmap.org/search?format=jsonv2&limit=12&q=${encodeURIComponent(v)}`);
    const list = (await r.json()) as { lat: string; lon: string; display_name: string; name?: string }[];
    results.innerHTML = '';
    resultsHead(list.length ? `${list.length} place${list.length > 1 ? 's' : ''}` : 'nothing found');
    for (const it of list) {
      const parts = it.display_name.split(',').map((s) => s.trim());
      const d = h(`<div class="gres"><b></b><small></small></div>`);
      d.querySelector('b')!.textContent = parts[0];
      d.querySelector('small')!.textContent = parts.slice(1).join(', ');
      d.addEventListener('click', () => {
        showResults(false);
        globe.select(+it.lat, +it.lon, parts.slice(0, 2).join(', '), true);
      });
      results.appendChild(d);
    }
  } catch { results.innerHTML = ''; resultsHead('search is offline — click the globe instead'); }
});
form.addEventListener('keydown', (e) => e.stopPropagation());
// where you are: the browser asks for permission; the position only goes where any picked spot
// goes (the map and elevation servers for that square, and the link if you share it)
const locBtn = form.querySelector<HTMLButtonElement>('.gloc')!;
const locSay = (text: string) => { showResults(true); results.innerHTML = ''; resultsHead(text); };
locBtn.addEventListener('click', () => {
  if (!('geolocation' in navigator) || !window.isSecureContext) { locSay('this browser can\'t share its location here'); return; }
  locBtn.classList.add('busy');
  locBtn.textContent = '…';
  navigator.geolocation.getCurrentPosition((pos) => {
    locBtn.classList.remove('busy'); locBtn.textContent = '⌖ ME';
    showResults(false);
    globe.select(pos.coords.latitude, pos.coords.longitude, 'Your location', true);
    audio?.fx('blipHi', 0.4);
  }, (err) => {
    locBtn.classList.remove('busy'); locBtn.textContent = '⌖ ME';
    locSay(err.code === err.PERMISSION_DENIED ? 'location is blocked: allow it for this site in the browser, then try again'
      : err.code === err.TIMEOUT ? 'no fix on your location yet: try again, or search instead' : 'your location isn\'t available right now');
  }, { enableHighAccuracy: false, timeout: 15000, maximumAge: 10 * 60 * 1000 });
});
// crew + time pickers
const crewEl = pickBox.querySelector<HTMLElement>('.crew')!, blurb = pickBox.querySelector<HTMLElement>('.crewblurb')!;
const crewView = new CrewPreview(130, 150);
pickBox.querySelector('.cslot')!.appendChild(crewView.canvas);
const drawCrew = () => {
  crewEl.innerHTML = '';
  CREW.forEach((c, i) => {
    const d = h(`<div class="who${i === settings.who ? ' sel' : ''}" style="--who:${c.css}">${c.name}</div>`);
    d.addEventListener('click', () => { settings.who = i; save(); drawCrew(); audio?.fx('blipLo', 0.4); });
    crewEl.appendChild(d);
  });
  blurb.innerHTML = `<b style="color:${CREW[settings.who].css}">${CREW[settings.who].name}</b>`;
  crewView.set(CREW[settings.who].look, CREW[settings.who].tricks);
};
drawCrew();
const TIMES: TimeOfDay[] = ['live', 'day', 'sunset', 'night'];
const optsEl = pickBox.querySelector<HTMLElement>('.opts')!;
const drawTimes = () => {
  optsEl.querySelectorAll('.chip').forEach((c) => c.remove());
  for (const t of TIMES) {
    const c = h(`<div class="chip${t === settings.time ? ' sel' : ''}">${t === 'live' ? 'LOCAL TIME' : t.toUpperCase()}</div>`);
    c.addEventListener('click', () => { settings.time = t; save(); drawTimes(); });
    optsEl.appendChild(c);
  }
};
drawTimes();
// GAME (earn the power-ups) or FREE SKATE (all of them from the start)
const modesEl = pickBox.querySelector<HTMLElement>('.opts.modes')!;
function drawModes() {
  modesEl.querySelectorAll('.chip').forEach((c) => c.remove());
  for (const [free, name, tip] of [[false, 'GAME', 'tag walls for points, trade them for power-ups at the shops'], [true, 'FREE SKATE', 'every power-up, from the start']] as const) {
    const c = h(`<div class="chip${settings.free === free ? ' sel' : ''}" title="${tip}">${name}</div>`);
    c.addEventListener('click', () => { settings.free = free; save(); drawModes(); });
    modesEl.appendChild(c);
  }
}
drawModes();
pickBox.querySelector('.go')!.addEventListener('click', () => { if (globe.pick) { autoFull(); void startSkate(globe.pick); } });

// ---------------------------------------------------------------------------
// the skate session
// ---------------------------------------------------------------------------
type Mode = 'boot' | 'globe' | 'loading' | 'play';
let mode: Mode = 'boot';
input.onDevice = touchSide;
let paused = false;
let scene: THREE.Scene | null = null;
let city: City | null = null;
/** which way the start faces (a preset faces its landmark), for BACK TO START */
let startFacing: number | null = null;
let session: Session | null = null;
let traffic: Traffic | null = null;
let trains: Trains | null = null;
let boats: Boats | null = null;
let flights: Flights | null = null;
let crowd: Crowd | null = null;
let locals: Locals | null = null;
let fauna: Fauna | null = null;
/** flocks on the squares, steam from under the street, and fireflies after dark */
let flocks: Flocks | null = null, steam: Steam | null = null, flies: Fireflies | null = null, weather: Weather | null = null;
/** showers are wanted (in a link: ?rain=0 none, ?rain=1 one straight away) */
const rainOn = () => (q.has('rain') ? q.get('rain') !== '0' : settings.rain);
let clutter: Clutter | null = null;
let graffiti: Graffiti | null = null;
/** what the town's own writers have painted (world/streetpaint.ts) */
let street: StreetPaint | null = null, painters: Painters | null = null;
let mag: MagPower | null = null;
let ladder: LadderPower | null = null;
/** power-up trade-ins (null when they're off: the old scattered pickups instead) */
let powers: PowerTrade | null = null;
/** the shops that sell them (with trade-ins on) */
let stores: Stores | null = null;
let sights: Sights | null = null;
/** your GPS track in this square */
let route: RouteRecorder | null = null;
let gangs: Gangs | null = null;
let boomboxes: Boomboxes | null = null;
let chatter: Chatter | null = null;
let secrets: Secrets | null = null;
/** points, power-ups, cans and style in this square, as kept between visits */
let progress: Progress | null = null;
/** GAME mode: how much of the street map you've uncovered */
let uncover: Uncover | null = null;
/** for finding everything in a square */
const GUIDE_POINTS = 10;
/** (from the moment play starts to the moment it's torn down; a half-built square has nothing to say) */
const saveProgress = (off = false) => { if (progress && powers && graffiti && session) progress.save({ power: powers.toSave(), cans: graffiti.held, style: session.styleTotal, best: session.bestCombo, map: uncover?.save(), ...recruits?.save(), ...leftOff() }, off); };
/** where you are, to come back to: the last solid ground, whatever you're up to (not aboard something, or on your way out) */
function leftOff() {
  const P = session!.player, w = session!.world, pr = city!.md.proj, way = hud.waypoint, out = way ? { way: { la: pr.lat(way.z), lo: pr.lon(way.x) } } : { way: null };
  const p = P.grounded && !session!.carry.on ? P.pos : P.safe, g = w.groundAt(p.x, p.z, p.y + 0.5);
  if (Math.abs(p.x) > HALF - 4 || Math.abs(p.z) > HALF - 4 || Math.abs(g - p.y) > 1 || w.roomAt(p.x, p.y + 0.5, p.z)) return { ...out, ...(lastSpot ? { spot: lastSpot } : {}) };
  lastSpot = { la: +pr.lat(p.z).toFixed(6), lo: +pr.lon(p.x).toFixed(6), h: Math.round((g - w.terrainAt(p.x, p.z)) * 10) / 10, yaw: Math.round(P.facing * 100) / 100, ...(P.foot ? { foot: true } : {}) };
  return { ...out, spot: lastSpot };
}
let lastSpot: NonNullable<Progress['had']>['spot'];
setInterval(() => { if (mode === 'play') saveProgress(); }, 5000);
addEventListener('pagehide', () => { route?.save(); saveProgress(true); });
// (an installed app that's swiped away may only ever hear that it was hidden)
document.addEventListener('visibilitychange', () => { if (document.hidden) { route?.save(); saveProgress(true); } else wakeSound(); });
let design: TagDesign = loadDesign();
let sky: THREE.Mesh | null = null;
/** how bright the sky's fill is out of doors, and how far into a lit room you are (0..1) */
let skyLight = 1.6, lampLight = 0;
const skyCol = new THREE.Color(), skyGround = new THREE.Color(), LAMP = new THREE.Color(0xfff0dc), CLUB_LAMP = new THREE.Color(0xc99cff), LAMP_FLOOR = new THREE.Color(0xa890a0);
/** shadows from the sun (not with LIGHT GRAPHICS: those are painted on the ground) */
let sunlight: Sunlight | null = null, casting: CastShadows | null = null;
/** the sun's strength out of doors */
let sunFull = 1.8;
/** how high the sun stands for them, degrees: a little higher than it looks, so there's some sun in the streets */
const SUN_UP: Record<string, number> = { day: 46, sunset: 27, night: 44 };
let hemi: THREE.HemisphereLight | null = null, sun: THREE.DirectionalLight | null = null;
let abort: AbortController | null = null;
let lostGpu = false;
/** what moves that nothing else here keeps hold of, by name */
let logNames: Record<string, unknown> = {};
let gateways: Gateways | null = null;
let here = { lat: 0, lon: 0, name: '' };

const loadBox = gscreen.querySelector<HTMLElement>('.gload')!;
const loadCancel = loadBox.querySelector<HTMLElement>('.cancel')!;
const loadMsg = loadBox.querySelector<HTMLElement>('.bmsg')!, loadFill = loadBox.querySelector<HTMLElement>('.fill')!, loadErr = loadBox.querySelector<HTMLElement>('.gerr')!;
/** waiting for the full map: what is happening, and SKIP TO THE QUICK MAP */
const busy = new BusyPanel((on) => loadBox.classList.toggle('isbusy', on));
loadBox.querySelector('.gbusyslot')!.replaceWith(busy.el);
/** skating on the quick map: the tries for the full one (null on a full map) */
let fullMap: FullMapWatch | null = null;
/** up for somebody new who's come by a link, till they press the button */
let landing: Landing | null = null;
const status = (m: string, p?: number) => { landing?.status(m, p); loadMsg.textContent = m.toUpperCase(); if (p !== undefined) loadFill.style.transform = `scaleX(${p})`; };

function localHour(lon: number) {
  const d = new Date();
  return (((d.getUTCHours() + d.getUTCMinutes() / 60 + lon / 15) % 24) + 24) % 24;
}
function themeFor(t: TimeOfDay, lon: number): { sky: SkyTheme; night: number; name: string } {
  let k: Exclude<TimeOfDay, 'live'>;
  if (t === 'live') { const hr = localHour(lon); k = hr < 5.5 || hr >= 19.5 ? 'night' : hr >= 17 || hr < 7 ? 'sunset' : 'day'; } else k = t;
  return k === 'night' ? { sky: NIGHT, night: 1, name: k } : k === 'sunset' ? { sky: SUNSET, night: 0.55, name: k } : { sky: DAYSKY, night: 0, name: k };
}
/** the sky, the haze and the clouds going grey for a shower, and back */
const overcast = {
  was: [] as [THREE.Color, THREE.Color, THREE.Color][], k: -1,
  take(t: SkyTheme) {
    this.k = -1; this.was = []; if (!sky) return;
    const u = (sky.material as THREE.ShaderMaterial).uniforms, dark = t === NIGHT, to = (day: number, night: number) => new THREE.Color(dark ? night : day);
    const put = (c: THREE.Color, d: number, n: number) => this.was.push([c, c.clone(), to(d, n)]);
    put(u.uTop.value, 0x5a659c, 0x16163a); put(u.uMid.value, 0x7d8abb, 0x201f4a); put(u.uHor.value, 0xa3aed2, 0x2c2a5a); put(u.uSun.value, 0x9aa5cc, 0x2a2954);
    for (const c of sky.children[0].children) put(((c as THREE.Sprite).material).color, 0x8d95c0, 0x7a7ab0);
  },
  put() {
    const k = weather?.gloom ?? 0; if (sky) { const b = sky.children.find((c) => c.name === 'rainbow') as THREE.Mesh | undefined; if (b) { b.visible = (weather?.bow ?? 0) > 0; (b.material as THREE.ShaderMaterial).uniforms.uK.value = weather?.bow ?? 0; } }
    if (k === this.k) return; this.k = k;
    for (const [c, a, b] of this.was) c.lerpColors(a, b, k);
    if (sky) { const u = (sky.material as THREE.ShaderMaterial).uniforms; (scene?.fog as THREE.Fog | null)?.color.copy(this.haze).lerp(u.uHor.value, k * 0.85); post.skyIn.copy(u.uMid.value); }
  },
  haze: new THREE.Color(),
};
function applyTime() {
  if (!scene || !city) return;
  const th = themeFor(settings.time, here.lon);
  if (sky) { scene.remove(sky); disposeTree(sky); }
  sky = makeSky(th.sky);
  sky.add(makeClouds(th.name === 'night' ? CLOUDS_NIGHT : th.name === 'sunset' ? CLOUDS_SUNSET : CLOUDS_DAY, 14, (seedFor(here.lat, here.lon) & 0xffff) + 1));
  sky.add(rainbow(th.sky.sunDir));
  sky.scale.setScalar(2.4);
  overcast.take(th.sky);
  scene.add(sky);
  CLOUD.uCloud.value.w = q.get('clouds') === '0' ? 0 : th.name === 'night' ? 0.6 : 1;
  const near = th.name === 'night' ? 160 : 260;
  // (a shorter view distance brings the fog in, so what's culled past it never pops)
  const far = Math.min(th.name === 'night' ? 1100 : 1500, viewDist());
  scene.fog = new THREE.Fog(th.sky.fog, Math.min(near, far * 0.35), far); overcast.haze.set(th.sky.fog); overcast.put();
  // warm sun, cool sky fill: shaded sides read blue-violet like painted cels
  hemi!.color.set(th.name === 'night' ? 0x8f96ff : th.name === 'sunset' ? 0xe0c8ff : 0xcbd4ff);
  hemi!.groundColor.set(th.name === 'night' ? 0x2a2050 : 0x7a68b0);
  skyCol.copy(hemi!.color); skyGround.copy(hemi!.groundColor);
  hemi!.intensity = skyLight = th.name === 'night' ? 0.9 : th.name === 'sunset' ? 1.3 : 1.6;
  sun!.color.set(th.name === 'night' ? 0x9fb4ff : th.name === 'sunset' ? 0xffc890 : 0xfff4e2);
  sun!.intensity = th.name === 'night' ? 0.55 : th.name === 'sunset' ? 1.5 : 1.8;
  // (with real shadows the sun can be as strong as it likes: there's somewhere for the dark to go)
  if (sunlight) {
    hemi!.intensity = skyLight = th.name === 'night' ? 0.95 : th.name === 'sunset' ? 1.05 : 1.15;
    sun!.intensity = th.name === 'night' ? 0.85 : th.name === 'sunset' ? 2.35 : 2.3;
  }
  sunFull = sun!.intensity;
  const from = th.sky.sunDir.clone();
  if (sunlight) from.y = Math.hypot(from.x, from.z) * Math.tan(((SUN_UP[th.name] ?? 40) * Math.PI) / 180); else from.copy(DAYSKY.sunDir);
  sun!.position.copy(from.normalize()).multiplyScalar(100);
  sunlight?.sun(from);
  cast.sun(from, th.name === 'night' ? 0.32 : 0.46, th.name === 'night' ? 0x060420 : 0x160c40);
  city.setNight(th.night);
  trains?.setNight(th.night); steam?.setNight(th.night); street?.setNight(th.night); flies?.setNight(th.night); weather?.setNight(th.night); gateways?.setNight(th.night);
  boats?.setNight(th.night);
  flights?.setNight(th.night);
  post.paperNight = th.night;
}

function teardown() {
  saveProgress(true); progress = null; lastSpot = undefined; uncover = null; guide = null; stamps.clear(); shots.length = 0;
  audio?.setRoom(0);
  abort?.abort();
  city?.near.dispose(); SKY.line = null;
  session?.player.dispose();
  if (scene) disposeTree(scene);
  mag?.dispose(); mag = null;
  clearNear();
  ladder?.dispose(); ladder = null;
  powers?.dispose(); powers = null;
  stores?.dispose(); stores = null;
  sights?.dispose(); sights = null;
  photos?.dispose(); photos = null; hud.ask = '';
  gateways?.dispose(); gateways = null;
  showPeek(false);
  route?.save(); route = null; gangs = null; recruits?.dispose(); recruits = null;
  boomboxes?.dispose(); boomboxes = null; secrets = null;
  chatter?.dispose(); chatter = null;
  fullMap?.dispose(); fullMap = null;
  busy.stop();
  document.body.classList.remove('has-mag', 'has-ladder', 'has-rocket', 'on-foot');
  audio?.loop('roll', 0); audio?.loop('falls', 0); audio?.loop('jet', 0); audio?.loop('prop', 0);
  scene = null; city = null; session = null; traffic = null; trains = null; boats = null; flights = null; crowd = null; locals = null; fauna = null; flocks = null; street = null; painters = null; steam = null; flies = null; weather?.stop(); weather = null; clutter = null; graffiti = null; hud.forget(); sky = null;
  // (the lights know their scene: holding them kept the whole old square alive on the globe)
  hemi = null; sun = null;
  sunlight?.dispose(); sunlight = null;
  casting?.dispose(); casting = null; cast.clear();
}

// ---------------------------------------------------------------------------
// shareable links: ?at=lat,lon (5 decimals ≈ 1 m) opens the same square for everyone
// ---------------------------------------------------------------------------
const round5 = (v: number) => Math.round(v * 1e5) / 1e5;
function setLink(lat: number | null, lon = 0, name = '') {
  const u = new URL(location.href);
  for (const k of ['at', 'name', 'go', ...LINK_KEYS]) u.searchParams.delete(k);
  if (lat !== null) {
    u.searchParams.set('at', `${lat.toFixed(5)},${lon.toFixed(5)}`);
    // (a link says what the map calls the place: your own name for it stays with you)
    const own = favorites.find(lat, lon)?.place;
    if (own ?? name) u.searchParams.set('name', own ?? name);
    if (settings.time !== 'live') u.searchParams.set('time', settings.time);
  }
  history.replaceState(null, '', u.toString().replace(/%2C/g, ','));
}
/** the browser has taken the graphics away: stop, say so, and offer the same square again, lighter if it was in use */
onGpuLost(renderer.domElement, (away) => {
  const at = mode === 'loading' || mode === 'play' ? here : null;
  route?.save();
  abort?.abort();
  if (session) session.paused = true;
  audio?.suspend();
  lostGpu = true; plog.note('the graphics stopped');
  const lighter = !away && (settings.safe < 1 || settings.windows);
  // (the rooms behind the windows are the last to go)
  if (!away) { if (settings.safe < 1) settings.safe = 1; else settings.windows = false; settings.quality = 0; settings.view = Math.min(settings.view, 0); settings.detailDist = 0; settings.lean = true; save(); }
  const box = document.createElement('div');
  box.className = 'gpulost';
  box.innerHTML = `<b>THE GRAPHICS STOPPED</b><p>${away ? 'Your browser took the graphics back while you were away.' : 'Your browser ran out of graphics memory, or gave up waiting for it.'}${lighter ? ' Reload to carry on with lighter graphics.' : ' Reload to carry on.'}</p><button>RELOAD</button>${lighter ? `<small>To go back: SETTINGS, GRAPHICS, ${settings.windows ? 'LIGHT GRAPHICS' : 'ROOMS IN WINDOWS'}</small>` : ''}`;
  box.querySelector('button')!.addEventListener('click', () => { if (at) setLink(at.lat, at.lon, at.name); location.reload(); });
  document.body.appendChild(box);
  // (the game's stopped: nothing else is looking at the pad)
  setInterval(() => { input.poll(); if (input.pad.pressed[input.pad.ok]) box.querySelector('button')!.click(); }, 60);
});
const copyText = async (t: string) => { try { await navigator.clipboard.writeText(t); return true; } catch { return false; } };

// ---------------------------------------------------------------------------
// sending somebody here (sharelink.ts), and players' photo hunts (hunts.ts)
// ---------------------------------------------------------------------------
/** what goes in the link; as you last had it, for the visit */
const shareOpts = { mode: 'theirs' as 'theirs' | 'game' | 'free', start: 'here' as 'here' | 'usual', time: 'theirs' as 'theirs' | 'day' | 'sunset' | 'night', way: true, hunt: true };
let shareMsg = '', huntMsg = '', huntSure = '';
/** the photo you've just taken for others; what they've left in this square; and yours, everywhere */
let draft: Hunt | null = null, huntsHere: Hunt[] = [], myHunts: Hunt[] | null = null;
function shareUrl(): string {
  const S = shareOpts, P = session?.player, pr = city?.md.proj, wp = hud.waypoint, own = favorites.find(here.lat, here.lon)?.place;
  return linkTo({
    at: { lat: here.lat, lon: here.lon, name: own ?? here.name }, mode: S.mode === 'theirs' ? undefined : S.mode, time: S.time === 'theirs' ? undefined : S.time,
    pos: S.start === 'here' && P && pr && city ? { lat: pr.lat(P.pos.z), lon: pr.lon(P.pos.x), h: Math.max(0, P.pos.y - city.world.terrainAt(P.pos.x, P.pos.z)), yaw: (P.facing * 180) / Math.PI } : null,
    way: S.way && wp && pr ? { lat: pr.lat(wp.z), lon: pr.lon(wp.x) } : null, shot: draft ?? (S.hunt ? photos?.quest?.by : null),
  });
}
const redraw = (page: typeof menuPage) => { if (menuPage === page && (paused || setup)) { buildMenu(page); drawMenu(); } };
function openPage(page: 'share' | 'hunts' | 'crew') {
  shareMsg = huntMsg = huntSure = '';
  if (page === 'share') shareOpts.start = draft ? 'usual' : 'here';
  buildMenu(page); sel = 0; drawMenu();
  if (page === 'hunts' && cloud.uid) void huntsBy(cloud.uid).then((l) => { myHunts = l.sort((a, b) => b.n - a.n); redraw('hunts'); });
}
/** put a photo up for everyone: in a place that's free, or where your oldest is */
async function postHunt(h: Hunt) {
  draft = h;
  if (!cloud.signedIn) { setPaused(true); openPage('hunts'); huntMsg = 'SIGN IN, AND IT CAN GO UP FOR EVERYONE'; redraw('hunts'); return; }
  const uid = cloud.uid!;
  forgetHunts();
  const mine = await huntsBy(uid), used = new Map(mine.map((m) => [Number(m.id.slice(uid.length + 1)), m]));
  let slot = Array.from({ length: 10 }, (_, i) => i).find((i) => !used.has(i));
  slot ??= [...used].sort((a, b) => a[1].n - b[1].n)[0][0];
  const bad = await cloud.act((f) => f.post(h, slot));
  if (!bad) { draft = null; forgetHunts(); myHunts = null; }
  if (paused) { huntMsg = bad ? `NOT POSTED: ${bad}` : 'IT’S UP: ANYONE CAN FIND IT NOW'; redraw('hunts'); if (!bad) void huntsBy(uid).then((l) => { myHunts = l; redraw('hunts'); }); }
  else say(bad ? 'NOT POSTED' : 'PHOTO POSTED', bad ? '#ff9ac8' : '#5cff6a', bad ? bad.toLowerCase() : 'anyone can find it now', 'win');
}
/** near which of the presets, or in what country */
function placeOf(h: Hunt): string {
  const near = PLACES.map((p) => ({ p, d: Math.hypot((p.lat - h.lat) * 110574, (p.lon - h.lon) * 111320 * Math.cos((h.lat * Math.PI) / 180)) })).sort((a, b) => a.d - b.d)[0];
  if (near.d < 2500) return `${near.p.name}, ${near.p.sub.split(',')[0]}`;
  const c = countryAt(h.lat, h.lon);
  try { if (c) return `${new Intl.DisplayNames(['en'], { type: 'region' }).of(c.toUpperCase())} · ${h.lat.toFixed(2)}, ${h.lon.toFixed(2)}`; } catch { /* no name for it */ }
  return `${h.lat.toFixed(2)}, ${h.lon.toFixed(2)}`;
}

/** thrown when a square has no map to speak of but does have hills worth skating */
class BareLand extends Error {}

/** is there enough land and enough up and down in this terrain to make a skate park of it alone? */
function skateableRelief(t: Terrain) {
  if (!t.ok) return false;
  const land: number[] = [];
  for (const v of t.raw.data) if (v > 0.5) land.push(v);
  if (land.length < t.raw.data.length * 0.4) return false;
  land.sort((a, b) => a - b);
  return land[Math.floor(land.length * 0.95)] - land[Math.floor(land.length * 0.05)] > 12;
}

/** what a skater takes along when the same square is rebuilt on the full map */
interface Carry {
  pos: THREE.Vector3; facing: number; free: boolean; foot: boolean;
  power: ReturnType<PowerTrade['pack']> | null; cans: number;
  crew?: Mate[]; favour?: Owed | null;
  style: number; best: number; route: RouteRecorder | null; waypoint: { x: number; z: number } | null;
  /** in from the square next door: where on the edge, and the way you were going */
  cross?: { lat: number; lon: number; nx: number; nz: number };
  /** back in the one you were leaving, after all */
  back?: boolean;
}
/** what you'd have with you wherever you went next */
function packUp(): Omit<Carry, 'pos' | 'facing'> {
  return { foot: session!.player.foot, free: !!powers?.free, power: powers && !powers.free ? powers.pack() : null, cans: graffiti?.held ?? 3, ...recruits?.pack(), style: session!.styleTotal, best: session!.bestCombo, route: null, waypoint: null };
}

// ---- on into the next square (world/gateways.ts) ------------------------------------------------
/** on the way from one to another: where from, and how things stood there, should you think better of it */
let crossing: { from: Pick; back: Carry } | null = null;
/** the squares you've skated through since you picked one: go back the way you came and it's the same one */
const trail: Pick[] = [];
/** the map of the one beyond a way out, fetched while you're still on your way to it */
let ahead: { lat: number; lon: number; osm: Promise<OsmData>; stop: AbortController; wait: MapWait; state: Ahead } | null = null;
function forgetAhead() { ahead?.stop.abort(); ahead = null; }
/** the square beyond this way out: a mile on, or somewhere known if that's as good as the same place */
function nextDoor(g: Gate): Pick {
  const pr = city!.md.proj, lat = round5(pr.lat(g.nz * HALF * 2)), lon = round5(((pr.lon(g.nx * HALF * 2) + 540) % 360) - 180);
  const known = [...trail, ...favorites.list(), ...PLACES].find((q) => apart(q.lat, q.lon, lat, lon) < 60);
  return known ? { lat: round5(known.lat), lon: round5(known.lon), name: known.name } : { lat, lon, name: '' };
}
function lookAhead(g: Gate): Ahead {
  const to = nextDoor(g);
  if (!ahead || ahead.lat !== to.lat || ahead.lon !== to.lon) {
    forgetAhead();
    const stop = new AbortController(), wait = new MapWait(), a = ahead = { lat: to.lat, lon: to.lon, stop, wait, state: 'wait' as Ahead, osm: fetchOsm(to.lat, to.lon, () => {}, stop.signal, quickFirst() ? 'quick' : 'auto', wait) };
    a.osm.then((osm) => { a.state = osm.elements.some((e) => { const t = (e as { tags?: Record<string, string> }).tags; return !!t && (!!t.highway || !!t.building); }) ? 'ready' : { no: 'there’s nothing that way but open country, or sea' }; },
      () => { a.state = { no: navigator.onLine ? 'the map of it can’t be had just now' : 'you’re offline, and the map of it isn’t on this device' }; });
  }
  return ahead!.state;
}
/** over the line */
function crossOver(g: Gate) {
  if (mode !== 'play' || !session || !city) return;
  const P = session.player, pr = city.md.proj, to = nextDoor(g), from: Pick = { lat: here.lat, lon: here.lon, name: here.name };
  P.bankCombo(session);
  const kit = packUp(), way = new THREE.Vector3(g.x - g.nx * 9, g.y, g.z - g.nz * 9);
  const back: Carry = { ...kit, pos: way, facing: Math.atan2(-g.nx, -g.nz), waypoint: hud.waypoint ? { ...hud.waypoint } : null, back: true };
  const carry: Carry = { ...kit, pos: way, facing: Math.atan2(g.nx, g.nz), cross: { lat: pr.lat(g.z), lon: pr.lon(g.x), nx: g.nx, nz: g.nz } };
  if (!trail.some((q) => q.lat === from.lat && q.lon === from.lon)) { trail.push(from); if (trail.length > 40) trail.shift(); }
  const kept = ahead; ahead = null;
  backToGlobe();
  ahead = kept; crossing = { from, back };
  pickName = to.name;
  void startSkate(to, false, carry);
}
/** a load called off: to the globe, or (between two squares) back where you were */
function quitLoad() {
  const c = crossing; backToGlobe(); if (!c) return;
  pickName = c.from.name; void startSkate(c.from, false, c.back);
}
/** swap the quick map for the full one, just downloaded: the same square again, with you where you were */
function switchToFullMap() {
  if (mode !== 'play' || !session || !city || landing) return;
  const P = session.player, w = city.world;
  P.bankCombo(session);
  // in the air, on a wall or a rail: the ground underneath; in the water: the last dry spot
  const pos = w.inWater(P.pos.x, P.pos.z, P.pos.y) ? P.safe.clone() : P.pos.clone();
  if (!P.grounded) pos.y = w.groundAt(pos.x, pos.z, pos.y);
  const carry: Carry = {
    pos, facing: P.facing, foot: P.foot, free: !!powers?.free, power: powers && !powers.free ? powers.pack() : null, cans: graffiti?.held ?? 3,
    ...recruits?.pack(), style: session.styleTotal, best: session.bestCombo, route, waypoint: hud.waypoint ? { ...hud.waypoint } : null,
  };
  const { lat, lon, name } = here;
  backToGlobe();
  pickName = name;
  void startSkate({ lat, lon, name }, false, carry);
}

/** compile what the scene draws with, and finish it, with the loading screen still drawing */
async function readyShaders(cam: THREE.PerspectiveCamera, stop: AbortSignal) {
  // (where the GPU can compile in the background, wait for it here rather than stall the first frame of play)
  await post.compileAsync(scene!, cam, breathe);
  // without parallel shader compiling, each program finishes linking the first time it is used: all
  // in the first frame of play. Finish them here instead, a few per frame of the loading screen
  let t0 = performance.now();
  for (const pr of [...renderer.info.programs ?? []]) {
    if (stop.aborted) return;
    (pr as unknown as { getUniforms(): unknown }).getUniforms();
    if (performance.now() - t0 > 25) { await breathe(); t0 = performance.now(); }
  }
}

/** the square's ready behind the page they landed on: stop it there, and take its picture for them */
function holdForLanding(l: Landing, c: City, shot: Hunt | null) {
  if (!session) return;
  paused = session.paused = true; audio?.suspend();
  stillFrame();
  const v = shot && huntView(c, shot), [w, h] = l.size;
  const pic = v ? shotFrom(v.eye, v.at, v.fov, w, h) : takeShot(session.camera.cam, w, h, true);
  if (pic) l.picture(pic);
}
async function startSkate(p0: Pick, bare = false, carry: Carry | null = null) {
  if (mode === 'loading') return;
  if (setup) showSetup(false);
  GPU.safe = settings.safe; GPU.rooms = settings.windows;
  // everything downstream uses the rounded point, exactly what a shared link carries
  const p: Pick = { ...p0, lat: round5(p0.lat), lon: round5(p0.lon) };
  // presets with nothing much mapped (Everest) go straight to the bare hills
  bare ||= !!presetAt(p.lat, p.lon)?.bare;
  audio?.resume();
  mode = 'loading';
  loadCancel.textContent = crossing ? 'TURN BACK' : 'CANCEL';
  if (huntPick && (huntPick.lat !== p.lat || huntPick.lon !== p.lon)) arrive = null;
  huntPick = null;
  // the build blocks the main thread for seconds at a time: queue the music well ahead meanwhile
  musicLoading(true);
  globe.locked = true;
  here = { lat: p.lat, lon: p.lon, name: pickName || p.name };
  showPick(false);
  gscreen.querySelector('.gside')!.classList.add('hidden');
  loadBox.classList.remove('hidden');
  loadErr.innerHTML = '';
  loadCancel.classList.remove('hidden');
  viz.begin();
  globe.select(p.lat, p.lon, here.name, true);
  globe.zoomTo(1.25);
  keptRead = false;
  abort = new AbortController();
  const signal = abort.signal;
  try {
    prof.start();
    // the topography needs only the point, so it downloads while the map does
    const preset = presetAt(p.lat, p.lon);
    const terrainP = fetchTerrain(new Proj(p.lat, p.lon), TERRAIN_HALF, TERRAIN_STEP, () => {}, signal, preset && `presets/${preset.slug}.elev.gz`);
    terrainP.catch(() => {});
    // and the walls' paint needs only the place: done while the map downloads
    paintAhead(p.lat, p.lon, signal);
    // (and the runways round about, for whose planes come over)
    const strips = runwaysNear(p.lat, p.lon);
    status('fetching the streets from OpenStreetMap…', 0.05);
    await swReady;
    let osm: OsmData;
    // test fixtures only: a shared link can't point the game at someone else's map file
    const fixture = /^dev\/[\w-]+\.json$/.test(q.get('osm') ?? '') ? q.get('osm') : null;
    if (fixture) osm = await (await fetch(fixture, { signal })).json();
    else {
      // (it may be on its way already: you've just come through from next door)
      const a = ahead && ahead.lat === p.lat && ahead.lon === p.lon ? ahead : null, wait = a?.wait ?? new MapWait();
      if (a) signal.addEventListener('abort', () => a.stop.abort()); else forgetAhead();
      busy.watch(wait);
      osm = a ? await a.osm : await fetchOsm(p.lat, p.lon, (m) => status(m), signal, carry && !carry.cross ? 'auto' : q.get('src') === 'tiles' ? 'tiles' : quickFirst() ? 'quick' : 'auto', wait);
      busy.stop(); ahead = null;
    }
    // the buildings the map hasn't got, traced from the air (on their way since the map was asked for)
    const filled = !fixture && await fillHouses(osm, p.lat, p.lon, signal);
    if (signal.aborted) return;
    // a favourite keeps the map it was played with (not again when that is the saved copy)
    if (!fixture && favorites.has(p.lat, p.lon) && (filled || osmSource.get(osm) !== 'fav')) void storeFav('osm', p.lat, p.lon, JSON.stringify(osm));
    else if (!fixture && osmSource.get(osm) === 'tiles') void keepQuick(p.lat, p.lon, osm);
    prof.mark('fetch map');
    status('reading the map…', 0.25);
    await new Promise((r) => setTimeout(r, 0));
    if (q.has('shuffle')) for (let i = osm.elements.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [osm.elements[i], osm.elements[j]] = [osm.elements[j], osm.elements[i]]; }
    // servers return elements in their own order: sort them so generation sees the same input everywhere
    osm.elements.sort((a, b) => (a.type < b.type ? -1 : a.type > b.type ? 1 : a.id - b.id));
    prof.mark('sort');
    await breathe(); if (signal.aborted) return;
    const md = await steps(readOsm(osm, p.lat, p.lon, HALF, await strips));
    prof.mark('parse');
    // ?edge=sketch: past the edge, the rest of the download is drawn as a sketch (off by default: it costs about 5% of a frame)
    const ring = q.get('edge') === 'sketch' ? parseOsm(pastEdge(osm, md.proj, HALF), p.lat, p.lon, HALF + EDGE_MARGIN) : null;
    post.paperEdge = ring ? HALF : 0; post.rain = rainOn();
    post.thin = !!(md.parks.length || md.coasters.length || md.rides.length || md.slides.length || md.venues.some((v) => v.kind === 'farm'));
    prof.mark('parse past the edge');
    await breathe(); if (signal.aborted) return;
    const empty = md.buildings.length + md.roads.length < 3 && !md.aero.runways.some((r) => r.here);
    if (!here.name) here.name = md.label || (empty ? 'The Wilds' : 'Somewhere');
    if (landing) { const a = arrive?.shot ? null : arrive?.pos; landing.name(here.name); landing.sketch(md, a ? md.proj.x(a.lon) : 0, a ? md.proj.z(a.lat) : 0); }
    status('reading the topography…', 0.3);
    // (rooftops taken back out of the topography, where the tiles carry them)
    const relief = await terrainP;
    hud.voice.clear();
    const terrain = await steps(bareEarth(relief, md)); if (signal.aborted) return;
    viz.setData(md, terrain);
    prof.mark('terrain');
    await breathe(); if (signal.aborted) return;
    // nothing mapped: no go, unless there are hills, and then only if the skater wants bare hills
    if (empty && !bare) {
      if (skateableRelief(terrain)) throw new BareLand('Nothing much is mapped here, but the land has some shape to it. Skate the bare hills?');
      throw new Error('Nothing much is mapped here — open water or flat wilderness. Try somewhere with streets!');
    }
    // which country (and so which regional character): the grid is a chunk of its own, fetched once
    await loadCountries();
    const c = await buildCity(md, terrain, { enter: carry?.cross ? { x: md.proj.x(carry.cross.lon), z: md.proj.z(carry.cross.lat) } : null, carried: (['leaves', 'autumn', 'petals', 'snow', 'seeds'] as const).find((k) => k === q.get('drift')), detail: settings.quality ? 1 : 0.6, texSize: settings.quality ? 4096 : GPU.safe ? 1024 : 2048, sunDir: DAYSKY.sunDir, sunlit: !GPU.safe, split: detailDist() < Infinity, lean: settings.lean, ring, interiors: settings.rooms }, (pp, m) => { status(m, 0.35 + pp * 0.55); viz.activate(pp < 0.1 ? 'water' : pp < 0.4 ? 'buildings' : pp < 0.65 ? 'streets' : pp < 0.75 ? 'trees' : 'skate'); });
    viz.setSkate(c.world.allRails.filter((r) => r.name !== 'roof edge' && r.name !== 'train track'), c.kit.spots);
    if (!q.has('bot') && !landing) await viz.finish();
    if (signal.aborted) return;
    // presets start you looking at their landmark (before anything settles round the spawn)
    const view = startView(c, presetAt(p.lat, p.lon));
    if (view) c.spawn.copy(view.pos);
    startFacing = view?.facing ?? null;
    status('waking up the city…', 0.93);
    await new Promise((r) => setTimeout(r, 0));
    prof.mark('city (rest)');
    scene = new THREE.Scene();
    placeVisible(scene);
    city = c;
    scene.add(c.group);
    hemi = new THREE.HemisphereLight(0xffffff, 0x8070a0, 1.6);
    sun = new THREE.DirectionalLight(0xffffff, 1.8);
    scene.add(hemi, sun);
    // the city itself goes to the GPU as soon as there is one (MEMORY SAVER): its shapes, and then what's
    // painted on them. That's 350 MB that needn't be held on to while the rest of it's made, and a phone that
    // runs short spends the next minute putting memory away, with everything else running at half speed
    const eye = new THREE.PerspectiveCamera(60, innerWidth / innerHeight, 0.1, 2000);
    settle(c.group);
    ORDER.walls = (q.get('gather') ?? (settings.lean ? '1' : '0')) === '1';
    if (ORDER.walls) { const go = gather(c.group, renderer, settings.lean); let r = go.next(); while (!r.done) { if (r.value && settings.lean) sendShape(renderer, eye, r.value); await pause(); if (signal.aborted) return; r = go.next(); } prof.mark('gather'); }
    SKY.line = ORDER.walls && q.get('horizon') !== '0' ? new Skyline(c.buildings.infos.filter((i) => i.opaque && !i.room && !i.lobby && !i.garage).map((i) => ({ ring: i.b.outer, top: i.top })), md.half, (x, z) => c.world.terrainAt(x, z)) : null;
    if (!settings.quality) { lightFiltering(renderer, c.group); c.venues.crops.most = 900; }
    // the textures go up a few to a frame, so that doesn't freeze the first frame of play; and packed as they go,
    // where there's a squeezer: plain and packed, all at once, is more than some phones have
    const sendTextures = async (root: THREE.Object3D) => {
      const seen = new Set<THREE.Texture>();
      const take = (v: unknown) => { if (v instanceof THREE.Texture && !(v as THREE.Texture & { isRenderTargetTexture?: boolean }).isRenderTargetTexture && v.image) seen.add(v); };
      root.traverse((o) => {
        const ms = (o as THREE.Mesh).material;
        if (!ms) return;
        for (const m of Array.isArray(ms) ? ms : [ms]) {
          for (const v of Object.values(m)) take(v);
          for (const v of (m.userData.textures as unknown[] | undefined) ?? []) take(v);
          // (the uniforms the renderer holds, so textures added when a shader was patched count too)
          const u = (renderer.properties.get(m) as { uniforms?: Record<string, { value: unknown }> }).uniforms ?? (m as THREE.ShaderMaterial).uniforms;
          if (u) for (const k in u) { const v = u[k]?.value; if (Array.isArray(v)) v.forEach(take); else take(v); }
        }
      });
      let t0 = performance.now();
      for (const t of seen) {
        renderer.initTexture(t);
        squeezer?.squeeze(t);
        if (performance.now() - t0 > 25) { await breathe(); if (signal.aborted) return; t0 = performance.now(); }
      }
      // (and what they were painted on needn't be kept: nobody paints on those again)
      if (settings.lean) for (const t of seen) { const im = t.image as HTMLCanvasElement | undefined; if (t.userData.still && im instanceof HTMLCanvasElement && im.width > 1) im.width = im.height = 1; }
    };
    if (settings.lean) {
      c.group.updateMatrixWorld(true);
      await uploadAll(renderer, scene, eye, c.group, pause, signal, true); if (signal.aborted) return;
      prof.mark('upload shapes');
      if (squeezer) { globe.pack(squeezer, renderer); await sendTextures(c.group); if (signal.aborted) return; prof.mark('pack the city'); }
    }
    const dens = new DensityMap(md, c.buildings.infos);
    prof.mark('density');
    await pause(); if (signal.aborted) return;
    // the country's character, leaned toward what this square's own map tags show
    const region = localRegion(md);
    const net = await steps(Traffic.net(md, c.world, c.el)); if (signal.aborted) return;
    traffic = new Traffic(md, c.world, c.el, dens, settings.quality ? 90 : 55, seedFor(p.lat, p.lon), region, net);
    // trains, where the map has tracks for them; cars give way to them, and they brake for cars
    trains = new Trains(md, c.world, c.kit.tracks, traffic.left, c.spawn, settings.quality ? 8 : 4, seedFor(p.lat, p.lon) ^ 0x7ac);
    { const tr = traffic, tn = trains; tn.cars = () => tr.cars; tr.trains = () => tn.spots; }
    prof.mark('traffic');
    await pause(); if (signal.aborted) return;
    // (what's kept is read from here on: let a sync that's under way land first, but not for long)
    await cloud.settled(2500); if (signal.aborted) return;
    keptRead = true; cloud.playing(true);
    // boats, wherever there's water enough
    boats = new Boats(md, c.world, { region: region.id, country: countryAt(p.lat, p.lon), lat: p.lat, lon: p.lon }, seedFor(p.lat, p.lon) ^ 0xb0a7);
    prof.mark('boats');
    // planes: in and out of the airport if there's one here, over the top on their way to one, or just high up
    flights = new Flights(md, c.world, c.field, seedFor(p.lat, p.lon) ^ 0xa1f);
    prof.mark('flights');
    await pause(); if (signal.aborted) return;
    // (whoever's in the rooms: planned a room at a time)
    const indoor = await steps(planIndoors(c.world.rooms, c.world, crowdSeed(seedFor(p.lat, p.lon) ^ 0x9e3779b9), settings.quality ? 1 : 0.6)); if (signal.aborted) return;
    // who's out and what they're wearing: the hour the sky shows, and a guess at the weather
    const hour = settings.time === 'live' ? localHour(p.lon) : settings.time === 'night' ? 22.5 : settings.time === 'sunset' ? 18.6 : 13;
    crowd = new Crowd(md, c.world, c.el, dens, settings.quality ? 220 : 120, seedFor(p.lat, p.lon) ^ 0x9e3779b9, { region: region.id, roads: c.roads, near: c.spawn, indoor, climate: (() => { const cl = climateAt(p.lat, p.lon, q.get('hour') ? Number(q.get('hour')) : hour); if (q.get('temp')) cl.temp = Number(q.get('temp')); return cl; })() });
    // costume flair earned in this square (by spraying pieces), kept between visits
    flairSeed = seedFor(p.lat, p.lon); flair = loadFlair(flairSeed);
    session = new Session(c, crewDef(), innerWidth / innerHeight, audio, {
      trick: (t, pts) => hud.trick(t, pts),
      combo: (names, pts) => hud.combo(names, pts),
    });
    session.onFeel = feel;
    prof.mark('crowd+session');
    await breathe(); if (signal.aborted) return;
    session.camera.zoom = [0.8, 1, 1.3][settings.cam] ?? 1;
    if (view) {
      session.player.spawn(c.spawn, view.facing);
      session.camera.snapBehind(session.player);
      session.camera.setView(view.pitch);
    }
    fauna = new Fauna(md, c.world, region, settings.quality ? 260 : 130, seedFor(p.lat, p.lon) ^ 0x51ed27, settings.quality);
    if (c.venues.surf.mesh) fauna.tide = (x, z) => c.venues.surf.up(x, z);
    prof.mark('fauna');
    flocks = new Flocks(md, c.world, c.roads, dens, seedFor(p.lat, p.lon) ^ 0x3b1d);
    steam = new Steam(steamVents(md, c.world, dens, seedFor(p.lat, p.lon) ^ 0x57ea), c.world, seedFor(p.lat, p.lon));
    flies = new Fireflies(md, c.world, c.props, c.roads);
    weather = new Weather(md, c.world, c.roads, crowd!, !settings.quality); weather.on = rainOn();
    if (q.get('rain') === '1') setTimeout(() => weather?.start(), 2500);
    prof.mark('flocks, steam, fireflies');
    await breathe(); if (signal.aborted) return;
    graffiti = await steps(new Graffiti(c, design, { lat: p.lat, lon: p.lon, name: here.name, seed: seedFor(p.lat, p.lon) }, dens.richness).build()); if (signal.aborted) return;
    if (q.get('paint') !== '0') { street = await steps(new StreetPaint(c, [...graffiti.spots, ...graffiti.spare], dens, seedFor(p.lat, p.lon), p.lat, p.lon).build(settings.quality ? 2048 : 1024)); if (signal.aborted) return; dropSourceAfterUpload(street.tex); c.group.add(street.group); if (trains) trains.group.add((trains.paint = new RidingPaint(street, 160, seedFor(p.lat, p.lon))).mesh); if (traffic) traffic.group.add((traffic.paint = new RidingPaint(street, 60, seedFor(p.lat, p.lon) ^ 5)).mesh); painters = new Painters(street, graffiti, seedFor(p.lat, p.lon)); prof.mark('street paint'); }
    // pieces earn flair; any painted before flair existed earn theirs now
    graffiti.onPiece = () => earnFlair(true);
    { const pieces = graffiti.spots.filter((s) => s.tagged && s.kind !== 'tag').length; let n = 0; while (flair.have.length < pieces && earnFlair(false)) n++; if (n) { saveFlair(flairSeed, flair); session.player.setLook(crewDef().look); } }
    // pieces are sprayed to the Walkman's beat (or a metronome of our own when it's off)
    // (as it's heard, not as it's sent: a phone's sound can be a tenth of a second behind; settled before a piece, not during)
    let lag = 0;
    graffiti.beat = () => { const beats = tapeBeats(), bpm = walkman?.track.bpm ?? 0; if (beats === null) return null; if (!graffiti?.painting) lag = Math.min(0.18, audio?.ctx.outputLatency || audio?.ctx.baseLatency || 0); return { beats: Math.max(0, beats - (lag * bpm) / 60), bpm }; };
    graffiti.announce = say;
    hud.graffiti = graffiti;
    prof.mark('graffiti');
    await breathe(); if (signal.aborted) return;
    clutter = new Clutter(md, c.world, c.roads, region.id, settings.quality ? 1 : 0.6, seedFor(p.lat, p.lon) ^ 0x2c1b3c6d, c.spawn, c.world.rooms.flatMap((r, room) => (r.loose ?? []).map((q) => ({ ...q, room }))));
    if (street) clutter.group.add(new ThingPaint(street, clutter, seedFor(p.lat, p.lon)).mesh);
    prof.mark('clutter');
    await breathe(); if (signal.aborted) return;
    // one-of-a-kind characters: a few per square, never the same one twice in it
    locals = new Locals(md, c.world, region.id, themeFor(settings.time, p.lon).night, seedFor(p.lat, p.lon), c.spawn, (def, first, total) =>
      hud.announce(def.name.toUpperCase(), '#b4ff3a', first ? def.blurb : `${total}/${CHARACTERS.length} met`), q.get('locals')?.split(',') ?? [],
      crowd.gatherings.filter((st) => !st.g.room).flatMap((st) => {
        const g = st.g, out = [{ x: g.x, z: g.z, r: g.r + 2 }];
        // a march: every 8 m of its route
        if (g.route) for (let i = 0; i + 3 < g.route.length; i += 2) {
          const ax = g.route[i], az = g.route[i + 1], bx = g.route[i + 2], bz = g.route[i + 3], L = Math.hypot(bx - ax, bz - az);
          for (let d = 0; d <= L; d += 8) out.push({ x: ax + ((bx - ax) * d) / L, z: az + ((bz - az) * d) / L, r: g.r + 2 });
        }
        return out;
      }));
    prof.mark('locals');
    await breathe(); if (signal.aborted) return;
    // the neighbourhood you're in: a title card each time you cross into another
    const districts = new Districts(md, (pl, first) => {
      hud.setDistrict(pl.name, !first);
    });
    hud.setDistrict('');
    // MAG traction: a power-up hidden a few places in the square
    // power-ups traded for with tagging points (Settings, or ?trade=0 / ?trade=1), or found lying about
    // (?trade=0 is the old game, with MAG and ladders lying about; GAME / FREE SKATE from the select screen)
    const trade = !q.has('trade') || q.get('trade') !== '0';
    const free = carry ? carry.free : settings.free;
    mag = new MagPower(c, seedFor(p.lat, p.lon) ^ 0x6a91, hud.root, say, !trade);
    mag.meter = !trade;
    sights = new Sights(c, hud.root, say); sights.hush = () => hud.voice.busy;
    sights.enabled = settings.sights;
    ladder = new LadderPower(c, dens, seedFor(p.lat, p.lon) ^ 0x1add, hud.root, say, !trade);
    powers = trade ? new PowerTrade(mag, ladder, hud.root, say) : null;
    { const pw = powers; graffiti.onTagged = (s) => { pw?.earn(TAG_POINTS[s.kind] * s.mult + (s.crew ?? 0) * 2); if (s.crew) recruits?.mates.cheer(s.stand); painters?.seen(s); }; }
    // what you had here last time
    const kept = powers ? new Progress(p.lat, p.lon) : null;
    let back = '';
    if (powers && kept) {
      if (kept.had) powers.unpack(kept.had.power);
      else if (!carry || carry.cross) {
        // walls already yours, from before points were kept or from a square that overlaps this one: they still count
        const pts = graffiti.spots.reduce((n, s) => n + (s.tagged ? TAG_POINTS[s.kind] * s.mult : 0), 0);
        powers.points = powers.earned = pts;
      }
      // (next door: what you've with you, and whatever you'd earned there before)
      if (carry?.power && carry.cross) {
        const a = carry.power, b = powers.pack(), owned = [...new Set([...a.owned, ...b.owned])];
        powers.unpack({ ...a, points: Math.max(a.points, b.points), earned: Math.max(a.earned, b.earned), owned, equipped: owned.filter((id) => (a.owned.includes(id) ? a.equipped : b.equipped).includes(id)), ladders: Math.max(a.ladders, b.ladders) });
      } else if (carry?.power) powers.unpack(carry.power);
      if (!carry && !free && powers.points) back = `welcome back · ${powers.points} pts`;
      if (free) powers.unlockAll();
      powers.onChange = saveProgress;
      kept.onFail = () => hud.announce('CAN’T SAVE', '#ff4d2e', 'this browser is not keeping progress', 'reply', 4);
    }
    stores = powers && !free ? new Stores(c, powers, seedFor(p.lat, p.lon), hud.root, say,
      [...graffiti.cans.map((o) => ({ x: o.pos.x, z: o.pos.z })), ...graffiti.spots.map((o) => ({ x: o.stand.x, z: o.stand.z })), ...clutter.items.map((o) => ({ x: o.x, z: o.z }))]) : null;
    // the mouse is free at a counter (to click, and so Esc reaches the game), and taken back after
    if (stores) { let had = false; stores.onCounter = (open) => { app.classList.toggle('at-counter', open); if (open) { had = input.pointerLocked; input.exitPointerLock(); } else if (had && !paused) input.requestPointerLock(); }; }
    if (powers) { const tr = traffic; const all = [...tr.cars, ...(trains?.trains.map((t) => t.tail) ?? [])]; powers.cars = () => all; }
    // (the skater may carry over from the last square: back to plain jumps and an open glider)
    session.player.canGlide = true; session.player.jumpScale = null;
    // your GPS track: always on when you start skating
    route = carry?.route ?? new RouteRecorder(md.proj, terrain.ok ? terrain.base : 0, here.name, p.lat, p.lon);
    // other skaters: none on bare land, a pair in quiet streets, a few crews downtown
    gangs = new Gangs(md, c.world, c.el, dens, seedFor(p.lat, p.lon) ^ CREW_DICE, c.spawn, settings.quality ? 1 : 0.6,
      (crew) => say(crew.name.toUpperCase(), crew.css, '', 'chat'));
    await gangs.populate(breathe); if (signal.aborted) return;
    prof.mark('gangs');
    // and people out with a boom box, each with a tune of their own
    boomboxes = new Boomboxes(c.world, gangs.streets, crowd, audio, region.id, Boomboxes.howMany(dens.urban, gangs.streets.total, settings.quality ? 1 : 0.6), seedFor(p.lat, p.lon) ^ 0xb00b,
      (b) => say(`♪ ${b.track.title}`, '#' + b.kind.glow.toString(16).padStart(6, '0'), '', 'chat'));
    if (!settings.quality) boomboxes.maxVisible = 2;
    boomboxes.mine = () => (walkman?.playing ? walkman.track.id : null);
    boomboxes.hush = () => !!graffiti?.painting;
    // drivers look out for all of them (not indoors, or up on something: the traffic checks the height)
    {
      const gg = gangs, bb = boomboxes, cr = crowd;
      traffic.folk = (x, z, r, out) => {
        const near = (q: { x: number; z: number }) => Math.abs(q.x - x) < r && Math.abs(q.z - z) < r;
        for (const g of gg.gangs) for (const q of g.riders) if (near(q)) out.push({ x: q.x, y: q.y, z: q.z, yaw: q.yaw, v: g.v });
        for (const q of recruits?.mates.list ?? []) if (q.seen && near(q)) out.push({ x: q.x, y: q.y, z: q.z, yaw: q.yaw, v: q.v });
        { const q = recruits?.posing; if (q && near(q)) out.push({ x: q.x, y: q.y, z: q.z, yaw: q.yaw, v: 0 }); }
        for (const b of bb.list) if (b.on && near(b)) out.push(b);
        for (const p of cr.peds) if (p.active && near(p)) out.push({ x: p.x, y: p.y, z: p.z, yaw: p.yaw, v: p.speed * (1 - p.still) });
      };
    }
    await boomboxes.populate(c.spawn, breathe); if (signal.aborted) return;
    prof.mark('boom boxes');
    await breathe(); if (signal.aborted) return;
    // named gaps and lines over the roofs (lines.ts builds them with the skate kit)
    const gapScorer = new GapScorer(c.kit.lines, c.world, (name, col, n, of) => say(name, col, `gap ${n}/${of}`));
    // (right after the traffic, which starts the list of moving surfaces afresh each frame)
    { const pw = powers; secrets = new Secrets(c.world, md.proj, (r, n, of, pts) => { say('SECRET FOUND', '#ffd23a', `${NAMES[r.secret!]} · ${n}/${of}`, 'win'); pw?.earn(pts); }); }
    // the field guide
    {
      const ss = session, pw = powers;
      guide = new Guide({ city: c, fauna, crowd, locals, gangs, boomboxes, boats, trains, flights }, here, (e, first, n, of, t) => {
        stamps.add(e.name.toUpperCase(), `${n}/${of}`, first);
        ss.sfx('blipHi'); ss.styleTotal += first ? 250 : 100;
        snapFor(t);
      }, (of) => {
        if (pw && !pw.free) pw.earn(GUIDE_POINTS);
        ss.styleTotal += 5000; ss.sfx('secret');
        say('FIELD GUIDE COMPLETE', '#ffd400', `all ${of} things to see${here.name ? ` in ${here.name}` : ''}${pw && !pw.free ? ` · +${GUIDE_POINTS} pts` : ''}`, 'win');
      });
      session.actors.push(guide);
    }
    // photo hunts
    {
      const ss = session, pw = powers; let had = false;
      photos = new PhotoQuests(c, hud.root, seedFor(p.lat, p.lon) ^ 0xca3e4a, {
        take: shotFrom,
        area: (x, z) => districts.nearest(x, z),
        prompt: (html) => { asks.photo = html; hud.ask = asks.crew || html; },
        speak: (by, mood) => { chatter?.say(by, mood, 20); },
        key: () => (input.lastDevice === 'touch' ? 'TRICK' : input.lastDevice === 'gamepad' ? input.pad.name(PAD.left) : keysFor(input.layout, 'trick')[0] ?? 'Q'),
        onCard: (open) => { app.classList.toggle('at-counter', open); if (open) { had = input.pointerLocked; input.exitPointerLock(); } else if (had && !paused) input.requestPointerLock(); },
        others: () => huntsHere,
        canPost: cloud.available,
        post: (h) => { void postHunt(h); },
        send: (h) => { draft = h; setPaused(true); openPage('share'); },
        say: (t) => say(t, '#ff9ac8', '', 'chat'),
        found: (name, shot, hinted, by) => {
          if (by?.id) void cloud.act((f) => f.foundIt(by));
          const pts = hinted ? 4 : 6;
          if (pw && !pw.free) pw.earn(pts);
          ss.styleTotal += hinted ? 2000 : 3000; ss.sfx('secret');
          say(name.toUpperCase(), '#5cff6a', `found it · in your album${pw && !pw.free ? ` · +${pts} pts` : ''}`, 'win');
          keepShot(shot, name);
        },
      });
      photos.populate(c.spawn, dens.urban);
      // (ahead of whatever else TRICK does here)
      session.actors.unshift(photos);
    }
    // getting the crews to ride with you
    {
      const ss = session, gr = graffiti, had = { lock: false }; asks.crew = asks.photo = '';
      recruits = new Recruits(c, gangs, gr, photos, hud.root, { lat: p.lat, lon: p.lon, seed: seedFor(p.lat, p.lon) }, free, carry?.cross ? { crew: [...carry.crew ?? [], ...(kept?.had?.crew ?? []).filter((m) => !carry.crew?.some((o) => o.id === m.id)).map((m) => ({ ...m, on: false }))], favour: kept?.had?.favour } : carry ? { crew: carry.crew, favour: carry.favour } : kept?.had ?? null, kept?.had ?? null, {
        met: (m, before) => { if (guide?.befriend(m, before)) stamps.add(m.name, `${guide.friends.length}`, true); },
        take: shotFrom,
        prompt: (html) => { asks.crew = html; hud.ask = html || asks.photo; },
        key: (w) => (input.lastDevice === 'touch' ? w.toUpperCase() : input.lastDevice === 'gamepad' ? input.pad.name(w === 'trick' ? PAD.left : PAD.right) : keysFor(input.layout, w)[0] ?? (w === 'trick' ? 'Q' : 'F')),
        onCard: (open) => { app.classList.toggle('at-counter', open); if (open) { had.lock = input.pointerLocked; input.exitPointerLock(); } else if (had.lock && !paused) input.requestPointerLock(); },
        say, speak: (by, mood) => { chatter?.say(by, mood, 20); }, keep: keepShot,
        changed: () => { ss.mates = recruits?.mates.count ?? 0; saveProgress(); },
      });
      ss.mates = recruits.mates.count;
      session.actors.unshift(recruits);
      prof.mark('recruits');
    }
    // the street map, uncovered as you go
    uncover = null;
    if (powers && kept && !free) {
      const pw = powers, ss = session;
      uncover = new Uncover(md, c.world, md.proj, kept.had?.map, (at, n, of) => {
        const all = n >= of, near = districts.nearest(at.x, at.z);
        pw.earn(BLOCK_POINTS + (all ? ALL_POINTS : 0)); ss.styleTotal += all ? 5000 : 500;
        ss.sfx(all ? 'secret' : 'coins');
        say(all ? 'WHOLE MAP UNCOVERED' : 'BLOCK UNCOVERED', '#7ee0c8', all ? `+${BLOCK_POINTS + ALL_POINTS} pts` : `${near ? `${near} · ` : ''}${n}/${of} · +${BLOCK_POINTS} pts`, all ? 'win' : 'news');
      });
      // (a square played before the map had to be uncovered: at least what's round the walls you've painted)
      if (kept.had && !kept.had.map) for (const sp of graffiti.spots) if (sp.tagged) uncover.see(sp.c.x, sp.c.z, 70);
      session.actors.push(uncover);
    }
    session.actors.push(secrets, traffic, trains, boats, flights, c.venues.fleet, c.high.hoists, c.lifts, crowd, fauna, flocks, steam, flies, weather, graffiti, clutter, locals, districts, new GlassRoofs(c.world), ...(powers ? [powers] : []), ...(stores ? [stores] : []), mag, ladder, route, gangs, boomboxes, sights, gapScorer);
    // how high your arms will take you on foot
    { const line = new ReachLine(), ss = session; scene.add(line.mesh); session.actors.push(line); ss.player.onSpent = () => { input.rumble(0.4, 160); hud.hint('<b>AS HIGH AS YOUR ARMS GO</b> along, down or jump off', 3); }; }
    // the ways out, into the squares round about
    gateways = new Gateways(c.world.gates, hud.root, seedFor(p.lat, p.lon), {
      ahead: lookAhead, stay: () => { if (ahead?.state !== 'ready') forgetAhead(); }, go: (g) => setTimeout(() => crossOver(g), 0),
      hint: (h) => hud.hint(h, 5), sfx: (n, v, r) => audio?.fx(n as Parameters<AudioEngine['fx']>[0], v, r),
    });
    scene.add(gateways.group); session.actors.push(gateways);
    logNames = { gateways, secrets, trains, boats, flocks, steam, flies, gapScorer, districts };
    if (painters) { session.actors.push(painters); scene.add(painters.group); }
    if (babble) {
      const ch = chatter = new Chatter(babble, crowd);
      ch.hush = () => !!graffiti?.painting;
      gangs.onWave = (r) => ch.hey(r);
      if (stores) stores.onSpeak = (by, mood) => { ch.say(by, mood); };
      session.actors.push(ch);
      session.witnesses.push((at) => ch.witness(at));
      // (nobody waits for these: people just start talking once they're here)
      if (settings.voices && settings.sound) void babble.load();
    }
    { const cr = crowd, gg = gangs, ss = session; ss.witnesses.unshift((at, k) => { cr.witness(at, k, ss); gg.witness(at, k); recruits?.mates.cheer(at); }); }
    scene.add(session.group, traffic.group, trains.group, boats.group, flights.group, crowd.group, fauna.group, flocks.group, steam.group, flies.group, weather.group, graffiti.group, clutter.group, locals.group, mag.group, ladder.group, gangs.group, boomboxes.group, photos.group, recruits.group);
    if (stores) scene.add(stores.group);
    await fontReady(design); await graffiti.setDesign(design);
    prof.mark('tag design');
    applyTime();
    applyCull();
    settle(scene);
    // (the sharp ground where you'll be: under way while the rest is got ready)
    { const s = kept?.had?.spot, at = carry ? (carry.cross ? null : carry.pos) : s && !arrive?.pos ? { x: md.proj.x(s.lo), z: md.proj.z(s.la) } : c.spawn; if (at) c.near.ahead(at.x, at.z); }
    // MEMORY SAVER: everything to the GPU now, so the city's vertex arrays are let go at once
    // (its shaders first: each is finished the first time it's drawn with, a few per frame here)
    if (settings.lean) {
      await readyShaders(session.camera.cam, signal); if (signal.aborted) return;
      if (squeezer) { await sendTextures(scene); if (signal.aborted) return; prof.mark('pack textures'); }
      await uploadAll(renderer, scene, session.camera.cam, c.group, pause, signal); if (signal.aborted) return;
      prof.mark('upload city');
    }
    // (rebuilt on the full map: back to where you were, with what you had)
    if (carry) {
      // (in from next door: out of the tunnel, if there's one there, or just inside the edge)
      const X = carry.cross, way = X && gateways?.gates.find((g) => g.entry), rx = X ? md.proj.x(X.lon) - X.nx * -9 : 0, rz = X ? md.proj.z(X.lat) - X.nz * -9 : 0, lim = HALF - 9;
      if (way) { gateways!.came = way; carry.pos.set(way.x + way.nx * 20, way.y, way.z + way.nz * 20); session.player.spawn(carry.pos.clone(), carry.facing); }
      else {
        if (X) { const x = Math.max(-lim, Math.min(lim, rx)), z = Math.max(-lim, Math.min(lim, rz)); carry.pos.set(x, c.world.groundAt(x, z), z); }
        session.player.spawn(session.standNear(carry.pos), carry.facing);
      }
      session.camera.snapBehind(session.player);
      if (carry.foot) session.player.startOnFoot();
      session.styleTotal = X ? Math.max(carry.style, kept?.had?.style ?? 0) : carry.style; session.bestCombo = X ? Math.max(carry.best, kept?.had?.best ?? 0) : carry.best;
      graffiti.held = carry.cans;
    } else if (kept?.had) {
      session.styleTotal = kept.had.style; session.bestCombo = kept.had.best;
      graffiti.held = Math.max(0, Math.min(CAN_MAX, kept.had.cans));
      // (and where you left off, unless you were sent here to see something)
      const s = kept.had.spot, x = s ? md.proj.x(s.lo) : NaN, z = s ? md.proj.z(s.la) : NaN;
      if (s && !arrive?.pos && !arrive?.shot && Math.abs(x) < md.half - 4 && Math.abs(z) < md.half - 4) {
        session.player.spawn(session.standNear(new THREE.Vector3(x, c.world.terrainAt(x, z) + s.h, z)), s.yaw);
        session.camera.snapBehind(session.player);
        if (s.foot) session.player.startOnFoot();
        lastSpot = s; back = `back where you left off${back.startsWith('welcome') ? back.slice(12) : ''}`;
      }
    }
    // (a link can say where to start)
    if (!carry && arrive?.pos) {
      const a = arrive.pos, x = md.proj.x(a.lon), z = md.proj.z(a.lat);
      if (Math.abs(x) < md.half - 5 && Math.abs(z) < md.half - 5) {
        session.player.spawn(session.standNear(new THREE.Vector3(x, c.world.terrainAt(x, z) + a.h, z)), (a.yaw * Math.PI) / 180);
        session.camera.snapBehind(session.player);
      }
    }
    progress = kept;
    session.player.spareBoots();
    // warm up shaders and the first few frames of street life
    for (let i = 0; i < 20; i++) session.update(1 / 60, null);
    prof.mark('warm-up sim');
    await breathe(); if (signal.aborted) return;
    // paint the sharp ground around the start before the curtain goes up
    await c.near.fillAsync(renderer, session.player.pos.x, session.player.pos.z, breathe);
    if (signal.aborted) return;
    cullNear(session.player.pos.x, session.player.pos.z, 0, true, session.camera.cam);
    prof.mark('near ground');
    await breathe(); if (signal.aborted) return;
    await readyShaders(session.camera.cam, signal); if (signal.aborted) return;
    prof.mark('ready shaders');
    await sendTextures(scene); if (signal.aborted) return;
    squeezer?.rest();
    prof.mark('upload textures');
    if (!GPU.safe) {
      sunlight = new Sunlight(renderer, settings.quality ? { far: 3072, near: 2048, reach: 95, me: 512, soft: true } : { far: 2048, near: 1024, reach: 60, me: 256, soft: false });
      sunlight.city([c.group], c.world.half, new Set(c.group.children.filter((o) => ['terrain', 'edge', 'interiors'].includes(o.name))));
      casting = new CastShadows(); scene.add(casting.group);
      applyTime();
      while (!sunlight.step(20)) { await breathe(); if (signal.aborted) return; }
      prof.mark('sunlight');
    }
    await breathe(); if (signal.aborted) return;
    await sendRest(renderer, scene, session.camera.cam, c.group, breathe, signal); if (signal.aborted) return;
    untree(c.group);
    prof.mark('send the rest');
    post.warm(scene, session.camera.cam);
    // (some graphics drivers only finish a shader when it's first drawn with: wait that out here too)
    await drawn(renderer, signal); if (signal.aborted) return;
    prof.mark('first draw');
    if (q.has('bot')) {
      // test fingerprint: the generated city and the street life it starts with
      let h = 0;
      const mix = (v: number) => { h = Math.imul(h ^ Math.round(v * 100), 2654435761) >>> 0; };
      for (const r of c.world.allRails) { mix(r.ax); mix(r.ay); mix(r.bz); }
      for (const pad of c.kit.pads) { mix(pad.x); mix(pad.z); mix(pad.vy); }
      for (const car of (traffic as unknown as { cars: { active: boolean; x: number; z: number; colour: THREE.Color }[] }).cars) if (car.active) { mix(car.x); mix(car.z); mix(car.colour.r); }
      hud.mapEvery = touchy() ? 1 / 30 : 1 / 70; // (once a frame at 60 Hz, every other at 120)
      if (!settings.quality) crowd.drawDist = 90;
      dyn.hold(3);
      (window as unknown as Record<string, unknown>).fp = { hash: h.toString(16), view: view?.target, spawn: c.spawn.toArray().map((v) => +v.toFixed(2)), stats: c.stats, cars: traffic.activeCount, peds: crowd.activeCount, region: region.id, regionSub: region.sub, regionLabel: region.label, animals: fauna.species, walls: graffiti.spots.length, cans: graffiti.cans.length, clutter: clutter.items.length + clutter.fixed.length, signals: traffic.signals.count, gatherings: crowd.gatherings.map((g) => g.g.kind), locals: locals.ids, skaters: gangs.count, ladders: ladder.count, lines: c.kit.lines.lines.map((l) => [l.name, l.gaps.length]), urban: +dens.urban.toFixed(2), get pr() { return renderer.getPixelRatio(); } };
    }
    document.querySelectorAll('.lgpark').forEach((e) => e.classList.toggle('hidden', !md.coasters.length && !md.rides.length && !md.slides.length));
    const tr = c.world.terrain; hud.setMap(md, (x, z) => c.world.groundAt(x, z), { grid: c.world.sea, n: tr.n, x0: tr.x0, z0: tr.z0, step: tr.step }, c.world.falls); hud.setFog(uncover);
    { const w = carry ? null : kept?.had?.way, x = w ? md.proj.x(w.lo) : NaN, z = w ? md.proj.z(w.la) : NaN; setWaypoint(carry ? carry.waypoint : w && Math.abs(x) < md.half && Math.abs(z) < md.half ? { x, z } : null); }
    prof.mark('minimap');
    if (q.has('prof')) console.log(prof.report());
    hud.setPlace(here.name, p.lat, p.lon);
    mode = 'play'; crossing = null; if (settings.log) logOn(true);
    let shotSent: Hunt | null = null;
    setLink(p.lat, p.lon, here.name);
    if (carry?.cross && !carry.foot) { const v = session.player.vel; v.x = Math.sin(carry.facing) * 8; v.z = Math.cos(carry.facing) * 8; }
    if (!carry || carry.cross) {
      const a = arrive, md1 = c.md; arrive = null; shotSent = a?.shot ?? null;
      if (a?.way) setWaypoint({ x: md1.proj.x(a.way.lon), z: md1.proj.z(a.way.lat) });
      huntsHere = [];
      // (what other players have hidden here; and the one that was picked, or came in the link)
      if (a?.shot && photos?.play([a.shot])) setTimeout(() => photos?.show(), 900);
      else if (a?.shot) say('THAT PHOTO ISN’T FROM HERE', '#ff9ac8', '', 'chat');
      if (cloud.available) void huntsIn(p.lat, p.lon, HALF).then((l) => { if (here.lat === p.lat && here.lon === p.lon) huntsHere = l.filter((h) => !cloud.uid || !h.id.startsWith(`${cloud.uid}_`)); });
    }
    if (landing) holdForLanding(landing, c, shotSent);
    gscreen.classList.add('hidden');
    viz.stop();
    globe.show(false);
    hud.show(true);
    touchSide();
    walkman?.show(true);
    if (walkman) { const was = walkman.playing; if (!carry) walkman.shuffleFor(region.id); if (!was) walkman.play(); }
    if (carry && !carry.cross && !carry.back && !osm.fromTiles) say('FULL MAP', '#b4ff3a', '', 'chat');
    else say(here.name.split(',')[0].toUpperCase(), '#ffd400', back, 'win');
    // on the quick map: say so, and keep trying for the full one (?src=tiles asked for it: don't)
    if (osm.fromTiles) fullMap = new FullMapWatch(p.lat, p.lon, hud.voice.el, q.get('src') !== 'tiles' && !quickFirst(), !settings.quick, () => input.lastDevice, switchToFullMap, () => { if (paused && menuPage === 'main') { buildMenu('main'); drawMenu(); } });
  } catch (e) {
    if (signal.aborted) return;
    console.error(e);
    viz.stop();
    busy.stop();
    mode = 'globe';
    loadCancel.classList.add('hidden');
    loadMsg.textContent = e instanceof MapError ? e.title : 'COULD NOT BUILD THIS SQUARE';
    landing?.failed(e instanceof MapError ? e.title.toLowerCase() : 'it couldn’t be drawn');
    loadFill.style.transform = 'scaleX(0)';
    loadErr.innerHTML = `${(e as Error).message || 'Something went wrong loading this square.'}<br/><button class="chip retry">TRY AGAIN</button><button class="chip back">BACK TO THE GLOBE</button>`;
    loadErr.querySelector('.back')!.addEventListener('click', backToGlobe);
    // (half way between two squares: there's the one you came from, too)
    if (crossing) { const b = document.createElement('button'); b.className = 'chip'; b.textContent = 'GO BACK WHERE I WAS'; b.addEventListener('click', quitLoad); loadErr.querySelector('.back')!.before(b); }
    loadErr.querySelector('.retry')!.addEventListener('click', () => void startSkate(p, bare, carry));
    if (e instanceof BareLand) {
      loadMsg.textContent = 'NO STREETS HERE';
      const go = document.createElement('button');
      go.className = 'chip'; go.textContent = 'SKATE THE BARE HILLS';
      go.addEventListener('click', () => void startSkate(p, true));
      loadErr.querySelector('.retry')!.replaceWith(go);
    }
    teardown();
  } finally {
    musicLoading(false);
  }
}

/**
 * The globe's confirm (skate the picked square) waits for the key to come up first: the same
 * press that chose NEW SQUARE MILE in the pause menu would otherwise land straight back here.
 */
let globeArmed = true;
// stop a load half way and go back to the select screen (the half-built square is dropped)
loadCancel.addEventListener('click', () => { if (mode === 'loading') quitLoad(); });
function backToGlobe() {
  globeArmed = false; crossing = null; forgetAhead();
  input.consumeEdges();
  globe.locked = false;
  speedFx.speed = 0; speedFx.update(0);
  teardown();
  setLink(null);
  setPaused(false);
  mode = 'globe';
  cloud.playing(false); cloud.nudge(10);
  draft = null; void renderHunts();
  topUp();
  hud.show(false);
  touch.show(false);
  walkman?.show(false);
  gscreen.classList.remove('hidden');
  viz.stop();
  loadBox.classList.add('hidden');
  gscreen.querySelector('.gside')!.classList.remove('hidden');
  if (globe.pick) showPick(true);
  renderWalls();
  renderRoutes();
  badgeFavs();
  globe.show(true);
  globe.zoomTo(1.6);
  input.exitPointerLock();
}

// ---------------------------------------------------------------------------
// pause menu
// ---------------------------------------------------------------------------
interface Item { label: string; value?: () => string; act?: () => void; change?: (d: number) => void; head?: boolean; note?: string; /** the size of a setting, not of a way on */ small?: boolean }
let items: Item[] = [];
let sel = 0;
let menuPage: 'main' | 'settings' | 'flair' | 'powers' | 'cloud' | 'share' | 'hunts' | 'crew' = 'main';
/** a word on the crew page */
let crewMsg = '';
/** the settings page is up over the select screen */
let setup = false;

// ---------------------------------------------------------------------------
// costume flair: each piece sprayed in a square earns an item (that square's own order), kept for
// the square across visits; worn one per slot, picked in the pause menu
// ---------------------------------------------------------------------------
let flair: FlairState = { have: [], wear: [] }, flairSeed = 0;
const SLOT_NAMES: Record<FlairSlot, string> = { head: 'HEAD', face: 'FACE', neck: 'NECK', back: 'BACK', arms: 'ARMS', feet: 'FEET' };
/** the chosen crew member, wearing this square's flair */
function crewDef() { const c = CREW[settings.who]; return { ...c, look: { ...c.look, flair: flair.wear.slice() } }; }
/** hand out the next item; worn at once (replacing that slot) when it's earned in play */
function earnFlair(live: boolean) {
  const f = nextFlair(flairSeed, flair);
  if (!f) return false;
  flair.have.push(f.id);
  if (live) {
    flair.wear = [...flair.wear.filter((id) => FLAIR_BY_ID.get(id)?.slot !== f.slot), f.id];
    saveFlair(flairSeed, flair);
    session?.player.setLook(crewDef().look);
    hud.announce(`NEW FLAIR: ${f.name}`, '#ffd400', `${flair.have.length}/${FLAIR.length}`, 'win');
    audio?.fx('blipHi', 0.5, 1.2);
  } else flair.wear = [...flair.wear.filter((id) => FLAIR_BY_ID.get(id)?.slot !== f.slot), f.id];
  return true;
}
function wearSlot(slot: FlairSlot, d: number) {
  const owned = FLAIR.filter((f) => f.slot === slot && flair.have.includes(f.id)).map((f) => f.id);
  if (!owned.length) return;
  const cur = flair.wear.find((id) => FLAIR_BY_ID.get(id)?.slot === slot);
  const opts = [null, ...owned];
  const next = opts[cycle(opts.length, Math.max(0, opts.indexOf(cur ?? null)), d)];
  flair.wear = [...flair.wear.filter((id) => FLAIR_BY_ID.get(id)?.slot !== slot), ...(next ? [next] : [])];
  saveFlair(flairSeed, flair);
  session?.player.setLook(crewDef().look);
}
/** while the flair page is up the camera looks the skater in the face */
let flairCam: { pos: THREE.Vector3; quat: THREE.Quaternion } | null = null;
function flairView(on: boolean) {
  const cam = session?.camera.cam;
  if (!cam || !session) return;
  if (on && !flairCam) {
    flairCam = { pos: cam.position.clone(), quat: cam.quaternion.clone() };
    const p = session.player.pos, f = session.player.facing;
    // in front and a little to one side, so the menu doesn't cover the skater
    const fx = Math.sin(f), fz = Math.cos(f), sx = fz, sz = -fx;
    // (the skater stands right of centre: the menu takes the left and middle)
    if (innerWidth > innerHeight) {
      cam.position.set(p.x + fx * 3.3 - sx * 0.6, p.y + 1.45, p.z + fz * 3.3 - sz * 0.6);
      cam.lookAt(p.x - sx * 1.35, p.y + 1.0, p.z - sz * 1.35);
    } else {
      // portrait: the list fills the top; the skater stands in the space under it
      cam.position.set(p.x + fx * 7.5, p.y + 1.2, p.z + fz * 7.5);
      cam.lookAt(p.x, p.y + 4.4, p.z);
    }
  } else if (!on && flairCam) {
    cam.position.copy(flairCam.pos); cam.quaternion.copy(flairCam.quat); flairCam = null;
  }
}
const selectable = (i: number) => !!items[i] && !items[i].head;
/** move the selection by d, skipping section headings */
function stepSel(d: number) {
  for (let k = 0; k < items.length; k++) { sel = (sel + d + items.length) % items.length; if (selectable(sel)) return; }
}
function drawMenu() {
  const list = menu.querySelector<HTMLElement>('.mlist')!;
  list.innerHTML = '';
  if (!selectable(sel)) stepSel(1);
  items.forEach((it, i) => {
    if (it.head) { list.appendChild(h(`<div class="mhead">${it.label}</div>`)); return; }
    const d = h(`<div class="mitem${i === sel ? ' sel' : ''}${it.change || it.small ? ' opt' : ''}"><span>${it.label}${it.note ? `<small>${it.note}</small>` : ''}</span>${it.value ? `<span class="mv">${it.change ? '<b class="marr" data-d="-1">◀</b>' : ''}${it.value()}${it.change ? '<b class="marr" data-d="1">▶</b>' : ''}</span>` : ''}</div>`);
    d.addEventListener('click', (e) => {
      sel = i;
      if (it.act) it.act();
      // the arrows step down / up; anywhere else on the row steps forward
      else if (it.change) it.change(Number((e.target as HTMLElement).closest<HTMLElement>('.marr')?.dataset.d ?? 1));
      if (paused || setup) { drawMenu(); if (it.change) stillFrame(); }
    });
    list.appendChild(d);
  });
  menu.querySelector<HTMLElement>('.mtitle')!.textContent = menuPage === 'settings' ? 'SETTINGS' : menuPage === 'flair' ? 'FLAIR' : menuPage === 'crew' ? 'YOUR CREW' : menuPage === 'powers' ? 'POWER-UPS' : menuPage === 'cloud' ? 'SYNC DEVICES' : menuPage === 'share' ? 'SHARE' : menuPage === 'hunts' ? 'PHOTO HUNTS' : 'PAUSED';
  menu.classList.toggle('settings', menuPage !== 'main');
  menu.classList.toggle('flairpage', menuPage === 'flair');
  menu.querySelector<HTMLElement>('.msub')!.textContent = setup ? 'before you skate' : here.name;
  const s = session;
  menu.querySelector<HTMLElement>('.mfoot')!.innerHTML = menuPage === 'settings' || menuPage === 'cloud' || menuPage === 'share' || menuPage === 'hunts' || menuPage === 'crew'
    ? ''
    : `${s ? `STYLE <b>${s.styleTotal.toLocaleString()}</b> · BEST COMBO <b>${s.bestCombo.toLocaleString()}</b>${graffiti ? ` · WALLS <b>${graffiti.done}/${graffiti.spots.length}</b>` : ''}${powers ? ` · PTS EARNED <b>${powers.earned}</b>` : ''}` : ''}`;
}
/** the sun's shadows, for where everyone is now */
function lightUp() {
  if (!sunlight || !sun || !session) return;
  const P = session.player;
  sunlight.update(P.pos, 1 - lampLight, P.model.root); P.sunK = 1 - lampLight;
  sun.intensity = sunFull + (Math.min(1.8, sunFull) - sunFull) * lampLight;
  casting?.update(lampLight < 0.9);
}
/** while parked, draw a single frame so a settings change (time of day, quality, resize) shows */
function stillFrame() {
  if (!paused || !scene || !session) return;
  if (sky) sky.position.copy(session.camera.cam.position);
  city?.cull.update(session.camera.cam.position);
  cullNear(session.player.pos.x, session.player.pos.z, session.time, true, session.camera.cam);
  post.keepColour(session.player.pos);
  while (sunlight && !sunlight.step(50));
  lightUp();
  post.render(scene, session.camera.cam, session.time);
}
function cycle(n: number, i: number, d: number) { return (i + d + n) % n; }
/** a word on the power-ups page after a trade that didn't go through */
let powerMsg = '';
function buildMenu(page: typeof menuPage) {
  // (a new page from its top, wherever the last one had got to)
  if (page !== menuPage) { const p = menu.querySelector('.mpanel'); if (p) p.scrollTop = 0; }
  if (page === 'settings' && menuPage !== page) setTimeout(() => void countLog(), 50);
  menuPage = page;
  const vol = (k: 'music' | 'sfx') => (d: number) => { settings[k] = Math.max(0, Math.min(10, settings[k] + d)); save(); applyVolumes(); };
  const bar = (v: number) => '█'.repeat(v) + '░'.repeat(10 - v);
  if (page === 'main') {
    items = [
      { label: 'RESUME', act: () => { autoFull(); setPaused(false); } },
      { label: 'STREET MAP', act: () => showMap(true) },
      ...(guide ? [{ label: 'FIELD GUIDE', value: () => (guide ? `${guide.found}/${guide.total}` : ''), act: () => openGuide() }] : []),
      ...(photos ? [{ label: 'PHOTO HUNTS ▸', value: () => (photos?.quests.length ? `ON ${photos.quests.length} OF ${HUNTS}` : ''), act: () => openPage('hunts') }] : []),
      ...(recruits && (recruits.crew.length || recruits.favour || gangs?.count) ? [{ label: 'CREW ▸', value: () => (recruits?.favour ? 'A FAVOUR TO DO' : `${recruits?.mates.count ?? 0} WITH YOU`), act: () => { crewMsg = ''; openPage('crew'); } }] : []),
      { label: "WHAT'S THIS?", act: () => startViewPick() },
      ...(powers ? [{ label: 'POWER-UPS ▸', value: () => powers?.free ? 'FREE SKATE' : `${powers?.points ?? 0} PTS`, act: () => { powerMsg = ''; buildMenu('powers'); sel = 0; drawMenu(); } }] : []),
      { label: 'YOU', head: true },
      { label: 'TAG MAKER', value: () => design.text, act: () => openMaker() },
      { label: 'FLAIR ▸', value: () => `${flair.have.length}/${FLAIR.length}`, act: () => { buildMenu('flair'); sel = 0; drawMenu(); flairView(true); stillFrame(); } },
      { label: 'THIS SQUARE', head: true },
      ...(fullMap ? [{ label: fullMap.label, value: () => fullMap?.value ?? '', act: () => fullMap?.act() }] : []),
      { label: 'BACK TO START', act: () => { if (session && city) { session.player.spawn(city.spawn, startFacing ?? session.player.facing); session.camera.snapBehind(session.player); } setPaused(false); } },
      { label: 'FAVORITE', value: () => (favorites.has(here.lat, here.lon) ? '★ YES' : '☆ NO'), change: () => { const redo = () => { if (menuPage === 'main') buildMenu('main'); drawMenu(); }; void toggleFavorite(here.lat, here.lon, here.name, (t) => hud.announce(t, '#ffd400')).then(redo); redo(); } },
      ...(favorites.has(here.lat, here.lon) ? [{ label: 'RENAME FAVORITE', act: () => { void renameFavorite(here.lat, here.lon).then(() => drawMenu()); } }] : []),
      { label: 'SHARE ▸', act: () => { draft = null; openPage('share'); } },
      { label: 'NEW SQUARE MILE', act: backToGlobe },
      { label: ' ', head: true },
      { label: 'SETTINGS ▸', act: () => { buildMenu('settings'); sel = 0; drawMenu(); } },
    ];
  } else if (page === 'powers') {
    const pw = powers;
    items = [
      { label: !pw ? 'OFF' : pw.free ? 'FREE SKATE · EVERYTHING UNLOCKED · SWITCH THEM ON AND OFF' : `${powerMsg || `${pw.points} PTS TO SPEND`} · TAG 1 · PIECE 3 · TRADE AT THE SHOPS`, head: true },
      ...POWERS.map((p) => ({
        label: p.name,
        // what it does, or (not had yet) where it's sold: choosing it then flags the nearest one
        note: pw?.owned.has(p.id) ? p.blurb : `${p.blurb} · ${stores?.soldAt(p.id).join(', ') || 'not sold here'}`,
        value: () => pw?.menuValue(p) ?? '—',
        act: () => {
          if (!pw) return;
          if (pw.owned.has(p.id)) { pw.toggle(p.id); powerMsg = ''; }
          else {
            const n = session && stores?.nearest(p.id, session.player.pos.x, session.player.pos.z);
            if (n) { setWaypoint({ x: n.shop.x, z: n.shop.z }); powerMsg = `WAYPOINT: ${esc(n.shop.name)} ${Math.round(n.d)} M`; }
          }
          buildMenu('powers'); drawMenu();
        },
      })),
      { label: '◂ BACK', act: () => menuBack() },
    ];
  } else if (page === 'crew') {
    const R = recruits, go = R && session ? R.goal(session.player.pos) : null;
    items = [
      ...(R?.favour ? [
        { label: 'DOING A FAVOUR', head: true },
        { label: esc(R.task), note: go ? 'choose it to put your waypoint there' : '', act: () => { if (go) { setWaypoint({ x: go.x, z: go.z }); setPaused(false); } } },
        { label: 'DROP IT', small: true, act: () => { R.drop(); buildMenu('crew'); } },
      ] : []),
      { label: esc(crewMsg) || (R?.crew.length ? 'WHO’S WITH YOU · THREE AT A TIME' : R?.free ? 'SKATE UP TO ONE OF THE CREWS AND ASK THEM ALONG' : 'DO A FAVOUR FOR ONE OF THE CREWS OUT SKATING'), head: true },
      ...(R?.crew ?? []).map((m) => ({ label: esc(m.name), note: `${m.crew}${CREWS.find((c) => c.name === m.crew) ? ` · ${CREWS.find((c) => c.name === m.crew)!.motto}` : ''}`, value: () => (m.on ? 'RIDING WITH YOU' : 'AT HOME'), change: () => { crewMsg = R!.toggle(m.id); buildMenu('crew'); } })),
      { label: '◂ BACK', act: () => menuBack() },
    ];
  } else if (page === 'flair') {
    items = [
      { label: `${flair.have.length}/${FLAIR.length}`, head: true },
      ...FLAIR_SLOTS.map((slot) => {
        const owned = FLAIR.filter((f) => f.slot === slot && flair.have.includes(f.id)).length, all = FLAIR.filter((f) => f.slot === slot).length;
        return {
          label: SLOT_NAMES[slot], note: `${owned}/${all}`,
          value: () => { const id = flair.wear.find((w) => FLAIR_BY_ID.get(w)?.slot === slot); return id ? FLAIR_BY_ID.get(id)!.name : owned ? 'NONE' : '—'; },
          change: (d: number) => wearSlot(slot, d),
        };
      }),
      { label: 'TAKE IT ALL OFF', act: () => { flair.wear = []; saveFlair(flairSeed, flair); session?.player.setLook(crewDef().look); drawMenu(); stillFrame(); } },
      { label: '◂ BACK', act: () => menuBack() },
    ];
  } else if (page === 'share') {
    const to = shareUrl(), what = draft || photos?.quest ? 'a photo to find' : 'this square mile', title = 'Cel Planet', text = draft ? `Can you find where I took this photo? It’s somewhere in ${here.name.split(',')[0]}, in Cel Planet:` : `Skate ${here.name.split(',')[0]} with me in Cel Planet:`;
    const S = shareOpts, turn = <K extends keyof typeof S>(k: K, l: readonly (typeof S)[K][]) => (d: number) => { S[k] = l[cycle(l.length, l.indexOf(S[k]), d)]; buildMenu('share'); };
    const out = (did: string) => { shareMsg = did; if (menuPage === 'share') { buildMenu('share'); drawMenu(); } };
    items = [
      { label: esc(shareMsg || `A LINK TO ${what.toUpperCase()}, WITH:`), head: true },
      { label: 'MODE', note: S.mode === 'theirs' ? 'whichever they usually play' : '', value: () => ({ theirs: 'THEIR CHOICE', game: 'GAME', free: 'FREE SKATE' })[S.mode], change: turn('mode', ['theirs', 'game', 'free']) },
      { label: 'STARTING', note: draft && S.start === 'here' ? 'that gives the photo away: it’s where you’re standing' : '', value: () => (S.start === 'here' ? 'RIGHT WHERE I AM' : 'THE USUAL PLACE'), change: turn('start', ['here', 'usual']) },
      { label: 'TIME OF DAY', value: () => ({ theirs: 'THEIR SETTING', day: 'DAY', sunset: 'SUNSET', night: 'NIGHT' })[S.time], change: turn('time', ['theirs', 'day', 'sunset', 'night']) },
      ...(hud.waypoint ? [{ label: 'MY WAYPOINT', value: () => (S.way ? 'ON' : 'OFF'), change: turn('way', [true, false]) }] : []),
      ...(!draft && photos?.quest ? [{ label: 'THE PHOTO I’M LOOKING FOR', value: () => (S.hunt ? 'ON' : 'OFF'), change: turn('hunt', [true, false]) }] : []),
      { label: ' ', head: true },
      ...('share' in navigator ? [{ label: 'SEND…', note: 'messages, mail, whatever’s on this device', act: () => { void sendOut(title, text, to).then((r) => { if (r === 'no') void copyText(to).then((ok) => out(ok ? 'COPIED THE LINK INSTEAD' : 'COULDN’T SEND IT')); else if (r === 'sent') out('SENT'); }); } }] : []),
      { label: 'EMAIL IT', act: () => { mailOut(draft ? 'Find this photo in Cel Planet' : `Skate ${here.name.split(',')[0]} in Cel Planet`, `${text}\n\n${to}\n`); out('IN YOUR EMAIL'); } },
      { label: 'COPY LINK', act: () => { void copyText(to).then((ok) => { if (ok) out('LINK COPIED'); else if (input.lastDevice === 'gamepad') out('THE BROWSER WANTS A KEY OR A CLICK TO COPY'); else prompt('Copy this link:', to); }); } },
      { label: '◂ BACK', act: () => menuBack() },
    ];
  } else if (page === 'hunts') {
    const n = photos?.waiting().length ?? 0, last = draft;
    items = [
      { label: esc(huntMsg) || (n ? `${n} HIDDEN HERE BY OTHER PLAYERS` : 'NOBODY’S HIDDEN ONE HERE THAT YOU HAVEN’T FOUND'), head: true },
      ...(photos?.quest ? [{ label: photos.quests.length > 1 ? 'SEE YOUR PHOTOS' : 'SEE THE PHOTO', note: photos.full ? 'three’s as many as you can look for at once' : 'what you’re looking for: you can be after three at once', value: () => `${photos?.quests.length} OF ${HUNTS}`, act: () => { setPaused(false); photos?.show(); } }] : []),
      ...(n && !photos?.full ? [{ label: photos?.quest ? 'FIND ANOTHER' : 'FIND ONE', note: 'or ask anybody with a camera: some of theirs are players’ too', act: () => { const l = photos?.waiting().sort(() => Math.random() - 0.5) ?? []; setPaused(false); if (photos?.play(l)) photos.show(); } }] : []),
      ...(photos?.composing ? [{ label: 'PUT THE CAMERA AWAY', act: () => { photos?.compose(false); setPaused(false); } }] : []),
      ...(!photos?.composing ? [{ label: 'HIDE ONE', note: 'take a photo from anywhere you can stand, for others to find the spot', act: () => { draft = null; setPaused(false); photos?.compose(); } }] : []),
      ...(last ? [
        ...(cloud.available ? [{ label: cloud.signedIn ? 'POST YOUR LAST PHOTO' : 'SIGN IN TO POST YOUR PHOTO', act: () => { if (cloud.signedIn) void postHunt(last); else openCloud(false); } }] : []),
        { label: 'SEND YOUR LAST PHOTO ▸', act: () => openPage('share') },
      ] : []),
      { label: 'YOUR NAME APPEARS AS', note: 'a made-up one: it’s all other players ever see of you. Change it for another', value: () => nameOf(myName()), change: () => { newName(); if (draft) draft.who = myName(); } },
      ...(cloud.signedIn ? [{ label: `YOURS, ANYWHERE · ${myHunts?.length ?? '…'}/10`, head: true }, ...(myHunts ?? []).map((h) => ({
        label: esc(placeOf(h)), small: true, note: huntSure === h.id ? 'PRESS AGAIN TO TAKE IT DOWN' : 'choose it to take it down', value: () => `FOUND ${h.found}×`,
        act: () => {
          if (huntSure !== h.id) { huntSure = h.id; buildMenu('hunts'); return; }
          huntSure = '';
          void cloud.act((f) => f.drop(h.id)).then((bad) => { huntMsg = bad ?? 'TAKEN DOWN'; if (!bad) { myHunts = myHunts?.filter((o) => o !== h) ?? null; forgetHunts(); } redraw('hunts'); });
        },
      }))] : []),
      { label: '◂ BACK', act: () => menuBack() },
    ];
  } else if (page === 'cloud') {
    const on = cloud.signedIn, word = cloud.word || (cloud.state === 'busy' ? 'SYNCING…' : '');
    items = [
      { label: on ? esc(cloud.email) : 'OPTIONAL · THE GAME PLAYS THE SAME WITHOUT', head: true },
      ...(on ? [
        { label: 'SYNC NOW', note: esc(word), value: () => (cloud.state === 'busy' ? '…' : cloud.at ? ago(cloud.at) : ''), act: () => { void cloud.sync(); } },
        { label: 'SIGN OUT', note: 'your progress stays on this device', act: () => { void cloud.signOut(); } },
        { label: sure ? 'SURE? PRESS AGAIN TO DELETE' : 'DELETE CLOUD SAVE', note: 'the save online and your account here; your progress stays on this device', act: () => { if (sure) { sure = false; void cloud.remove(); } else { sure = true; buildMenu('cloud'); } } },
      ] : [
        { label: 'SIGN IN WITH GOOGLE', note: esc(word || 'the same points, power-ups, tags, map, field guide, flair, favorites and routes on every device you sign in on'), act: () => { void cloud.signIn(); } },
      ]),
      { label: 'PRIVACY ↗', small: true, note: 'what’s kept: your save, and the email, name and picture Google signs you in with. No other player can see them', act: () => { window.open('privacy.html', '_blank', 'noopener'); } },
      { label: '◂ BACK', act: () => menuBack() },
    ];
  } else {
    items = [
      { label: 'GAMEPLAY', head: true },
      { label: 'BOOST', value: () => (TUNE.boost === 1 ? 'CLASSIC' : `${TUNE.boost}× LONGER`), change: (d) => { settings.boost = cycle(BOOST_LEVELS.length, settings.boost, d); TUNE.boost = BOOST_LEVELS[settings.boost]; save(); } },
      { label: 'MODE', note: 'GAME: earn power-ups by tagging and trade at the shops; FREE SKATE: all of them from the start (from the next square)', value: () => (settings.free ? 'FREE SKATE' : 'GAME'), change: () => { settings.free = !settings.free; save(); drawModes(); } },
      { label: 'MAPS', note: 'FULL: wait for all the detail (you can still skip the wait); QUICK: always skip it, for a square in seconds with some walls, parks, rides and monuments missing', value: () => (settings.quick ? 'QUICK' : 'FULL'), change: () => { settings.quick = !settings.quick; save(); } },
      { label: 'ROOMS INSIDE', note: 'arcades, stations, malls, bowling alleys, libraries, skate halls, picture houses, garages, a secret or two and more to skate into, cut into real buildings (from the next square)', value: () => (settings.rooms ? 'ON' : 'OFF'), change: () => { settings.rooms = !settings.rooms; save(); } },
      { label: 'HELP TIPS', value: () => HELP_NAMES[settings.helpers] ?? 'ON', change: (d) => { settings.helpers = cycle(HELP_NAMES.length, settings.helpers, d); hud.helpers = settings.helpers; save(); } },
      ...(touchy() && !input.pad.seen ? [] : [{ label: 'KEY HINTS', value: () => (settings.keyHints ? 'ON' : 'OFF'), change: () => { settings.keyHints = !settings.keyHints; save(); drawKeyHints(); } }]),
      { label: 'NAME TAGS', value: () => (settings.sights ? 'ON' : 'OFF'), change: () => { settings.sights = !settings.sights; if (sights) sights.enabled = settings.sights; save(); } },
      { label: 'CONTROLS', head: true },
      { label: 'LAYOUT', value: () => input.layout.name, change: (d) => { settings.keys = cycle(LAYOUTS.length, settings.keys, d); input.layout = LAYOUTS[settings.keys]; save(); } },
      { label: 'CAMERA', value: () => ['CLOSE', 'NORMAL', 'WIDE'][settings.cam], change: (d) => { settings.cam = cycle(3, settings.cam, d); save(); if (session) session.camera.zoom = [0.8, 1, 1.3][settings.cam]; } },
      { label: 'INVERT CAMERA Y', value: () => (settings.invertY ? 'ON' : 'OFF'), change: () => { settings.invertY = !settings.invertY; input.invertY = settings.invertY; save(); } },
      ...(input.pad.seen ? [
        { label: 'STICK CAMERA', value: () => ['SLOW', 'NORMAL', 'FAST'][settings.stick] ?? 'NORMAL', change: (d: number) => { settings.stick = cycle(3, settings.stick, d); input.stickSpeed = STICKS[settings.stick]; save(); } },
        { label: 'RUMBLE', value: () => (settings.shake ? 'ON' : 'OFF'), change: () => { settings.shake = input.shake = !settings.shake; save(); input.rumble(0.6, 160); } },
      ] : []),
      ...(canFull() ? [{ label: 'FULLSCREEN', value: () => (isFull() ? 'ON' : 'OFF'), change: () => {
        const on = !isFull(); settings.full = on; save();
        if (on) enterFull(); else exitFull();
        setTimeout(drawMenu, 300);
      } }] : []),
      { label: 'GRAPHICS', head: true },
      { label: 'QUALITY', value: () => (settings.quality ? 'HIGH' : 'LOW'), change: () => { settings.quality = settings.quality ? 0 : 1; save(); resetPR(); postFor(); post.setSize(); fauna?.setQuality(settings.quality); } },
      { label: 'RAIN SHOWERS', value: () => (settings.rain ? 'NOW AND THEN' : 'OFF'), change: () => { settings.rain = !settings.rain; save(); if (weather) { weather.on = rainOn(); weather.update(0, session!); overcast.put(); } } },
      { label: 'VIEW DISTANCE', value: () => VIEW_NAMES[settings.view] ?? 'FAR', change: (d) => { settings.view = cycle(VIEW_NAMES.length, settings.view, d); save(); applyTime(); applyCull(); } },
      { label: 'DETAIL DISTANCE', value: () => DETAIL_NAMES[settings.detailDist] ?? 'ALL', change: (d) => { settings.detailDist = cycle(DETAIL_NAMES.length, settings.detailDist, d); save(); applyCull(); } },
      { label: 'MEMORY SAVER', note: 'next square', value: () => (settings.lean ? 'ON' : 'OFF'), change: () => { settings.lean = !settings.lean; save(); } },
      { label: 'ROOMS IN WINDOWS', note: 'somebody’s home behind every pane, to look in on as you pass (from the next square)', value: () => (settings.windows ? 'ON' : 'OFF'), change: () => { settings.windows = !settings.windows; save(); } },
      { label: 'LIGHT GRAPHICS', note: 'for phones short of memory: smaller textures, no cast shadows (from the next square)', value: () => (settings.safe ? 'ON' : 'OFF'), change: () => { settings.safe = settings.safe ? 0 : 1; save(); } },
      { label: 'FPS MONITOR', value: () => (settings.fps ? 'ON' : 'OFF'), change: () => { fps.on = settings.fps = !settings.fps; save(); } },
      { label: 'PERFORMANCE LOG', note: plog.can ? 'writes down the frame rate and what’s being drawn, once a second, into a file you choose, as you skate. It goes nowhere else' : 'writes down the frame rate and what’s being drawn, once a second, on this device only. Switch it on, skate about, then save it', value: () => (settings.log ? 'ON' : 'OFF'), change: () => { void logSwitch(); } },
      ...(settings.log && plog.can ? [{ label: 'LOG FILE', small: true, note: plog.state === 'ok' ? `${plog.called}: added to twice a minute, and whenever you pause` : plog.state === 'ask' ? `${plog.called}: the browser wants to know it’s all right to go on with it` : plog.state === 'bad' ? `${plog.called} can’t be written to. Nothing’s lost: choose another, and what it hasn’t got goes into that` : 'choose one, and it’s kept up to date by itself',
        value: () => ({ ok: 'UP TO DATE', ask: 'ALLOW', bad: 'CHOOSE ANOTHER', none: 'CHOOSE' })[plog.state], act: () => { void (plog.state === 'ask' ? plog.allow() : plog.state === 'ok' ? plog.flush() : plog.choose()); } }] : []),
      ...(logged && plog.state !== 'ok' ? [
        { label: 'SAVE THE LOG', small: true, note: 'a text file, to send to whoever’s asked for it. It says what sort of device this is and where in the game you skated, and nothing about you', value: () => (logged < 90 ? `${logged} SECONDS` : `${Math.round(logged / 60)} MINUTES`), act: () => { void plog.file().then(handOver); } },
        { label: 'EMPTY THE LOG', small: true, act: () => { void plog.clear().then(countLog); } },
      ] : []),
      { label: 'TIME OF DAY', value: () => (settings.time === 'live' ? 'LOCAL' : settings.time.toUpperCase()), change: (d) => { settings.time = TIMES[cycle(TIMES.length, TIMES.indexOf(settings.time), d)]; save(); applyTime(); drawTimes(); if (session) setLink(here.lat, here.lon, here.name); } },
      { label: 'AUDIO', head: true },
      { label: 'SOUND', value: () => (settings.sound ? 'ON' : 'OFF'), change: () => { settings.sound = !settings.sound; save(); applyVolumes(); } },
      { label: 'MUSIC', value: () => bar(settings.music), change: vol('music') },
      { label: 'SFX', value: () => bar(settings.sfx), change: vol('sfx') },
      { label: 'VOICES', note: 'passers-by, shopkeepers and the rest, chattering in a language of their own', value: () => (settings.voices ? 'ON' : 'OFF'), change: () => { settings.voices = !settings.voices; save(); applyVolumes(); } },
      { label: 'TUNE', value: () => walkman?.track.title ?? '—', change: (d) => { if (d < 0) walkman?.prev(); else walkman?.next(); if (paused) { walkman?.seq?.hold(true); audio?.suspend(); } } },
      { label: ' ', head: true },
      ...(cloud.available ? [{ label: 'SYNC DEVICES ▸', small: true, value: () => (cloud.signedIn || cloud.wanted ? (cloud.state === 'error' ? 'WAITING' : cloud.state === 'off' ? 'OFF' : 'ON') : 'OFF'), act: () => openCloud(false) }] : []),
      { label: '◂ BACK', act: () => menuBack() },
    ];
    // before a square is loaded it's the graphics that matter: those first
    if (setup) {
      const a = items.findIndex((i) => i.label === 'GRAPHICS'), b = items.findIndex((i) => i.label === 'AUDIO');
      items.unshift(...items.splice(a, b - a));
    }
  }
}
/** the settings page from the select screen */
function showSetup(on: boolean) {
  setup = on;
  menu.classList.toggle('hidden', !on);
  menu.classList.toggle('setup', on);
  if (on) { (document.activeElement as HTMLElement | null)?.blur(); buildMenu('settings'); sel = 0; drawMenu(); menu.querySelector('.mpanel')!.scrollTop = 0; }
  // (the key that picked BACK mustn't also start the skate)
  else globeArmed = false;
}
gscreen.querySelectorAll('.gset').forEach((b) => b.addEventListener('click', () => showSetup(true)));
/** the menu by keys or pad: up / down, left / right on a setting, confirm */
function menuKeys(f: typeof input.frame) {
  const P = input.pad, pad = input.lastDevice === 'gamepad', up = f.listY;
  // (let go between one press and the next: the next counts at once. Held, it runs on)
  if (Math.abs(f.moveX) < 0.3 && Math.abs(up) < 0.3) { menuCd = 0; menuRun = false; }
  const wait = () => { const t = menuRun ? 0.11 : 0.32; menuRun = true; return t; }, show = () => { drawMenu(); menu.querySelector('.mitem.sel')?.scrollIntoView({ block: 'nearest' }); };
  if (menuCd <= 0 && Math.abs(up) > 0.5) { stepSel(up > 0 ? -1 : 1); menuCd = wait(); show(); }
  else if (menuCd <= 0 && Math.abs(f.moveX) > 0.5 && items[sel].change) { items[sel].change!(f.moveX > 0 ? 1 : -1); menuCd = wait(); drawMenu(); stillFrame(); }
  // the shoulder buttons go a section at a time
  const hop = !pad ? 0 : P.pressed[PAD.r1] ? 1 : P.pressed[PAD.l1] ? -1 : 0;
  if (hop) {
    const tops = items.flatMap((it, i) => (i === 0 || it.head) && items.findIndex((q, k) => k >= i && !q.head) >= 0 ? [items.findIndex((q, k) => k >= i && !q.head)] : []);
    const to = hop > 0 ? tops.find((i) => i > sel) : tops.filter((i) => i < sel).pop();
    if (to !== undefined) { sel = to; show(); }
  }
  if (f.pressed.confirm || (f.pressed.jump && !pad)) { const it = items[sel]; if (it.act) it.act(); else it.change?.(1); if (paused || setup) drawMenu(); }
}
const selInView = () => menu.querySelector('.mitem.sel')?.scrollIntoView({ block: 'nearest' });
/** back out of a sub-page, or resume from the main page */
function menuBack() {
  if (menuPage === 'cloud' && setup && cloudFromGlobe) { showSetup(false); return; }
  if (menuPage === 'cloud') { buildMenu('settings'); sel = items.findIndex((it) => it.label.startsWith('SYNC DEVICES')); drawMenu(); menu.querySelector('.mitem.sel')?.scrollIntoView({ block: 'nearest' }); return; }
  if (setup) { showSetup(false); return; }
  if (menuPage === 'share' || menuPage === 'hunts' || menuPage === 'crew') { const was = menuPage === 'share' ? 'SHARE' : menuPage === 'crew' ? 'CREW' : 'PHOTO HUNTS'; buildMenu('main'); sel = Math.max(0, items.findIndex((it) => it.label.startsWith(was))); drawMenu(); selInView(); return; }
  if (menuPage === 'settings' || menuPage === 'flair' || menuPage === 'powers') {
    const was = menuPage;
    if (was === 'flair') { flairView(false); stillFrame(); }
    buildMenu('main'); sel = items.findIndex((it) => it.label.startsWith(was === 'flair' ? 'FLAIR' : was === 'powers' ? 'POWER-UPS' : 'SETTINGS')); drawMenu(); selInView();
  }
  else setPaused(false);
}
function setPaused(on: boolean) {
  if (on) showPeek(false);
  if (!on && menuPage === 'flair') { flairView(false); buildMenu('main'); }
  if (!on && mapOpen) showMap(false);
  if (!on) guideView.close();
  if (mode !== 'play') { paused = false; menu.classList.add('hidden'); app.classList.remove('app-paused'); return; }
  paused = on;
  if (!on) dyn.hold(1);
  if (session) session.paused = on;
  if (on) { route?.save(); saveProgress(true); cloud.nudge(60); if (settings.log) void plog.flush(); }
  menu.classList.toggle('hidden', !on);
  app.classList.toggle('app-paused', on);
  if (on) {
    // a true pause: the audio clock stops and the frame loop parks (see frame())
    input.exitPointerLock();
    walkman?.seq?.hold(true);
    audio?.suspend();
    sel = 0;
    buildMenu('main');
    if (fullMap?.offering && input.lastDevice === 'gamepad') sel = Math.max(0, items.findIndex((i) => i.label === fullMap?.label));
    drawMenu();
  } else {
    audio?.resume();
    walkman?.seq?.hold(false);
    audio?.muffle(0);
    wake();
  }
}
function applyVolumes() { audio?.setMuted(!settings.sound); audio?.setMusicVolume(settings.music / 10); audio?.setSfxVolume(settings.sfx / 10); if (babble) { babble.on = settings.voices; if (!settings.voices) babble.quiet(); else if (settings.sound && session) void babble.load(); } }

// ---------------------------------------------------------------------------
// boot: unlock audio on the first gesture, render the sample bank, then the globe
// ---------------------------------------------------------------------------
let booted = false;
async function startBoot() {
  if (booted) return;
  booted = true;
  try {
    audio = new AudioEngine(); babble = new Babble(audio);
    applyVolumes();
    audio.resume();
    await audio.init((p) => { (boot.querySelector('.fill') as HTMLElement).style.transform = `scaleX(${p})`; });
  } catch (e) { console.warn('audio unavailable', e); audio = null; }
  // the offline copy needs to know whether this browser plays the Opus samples or the WAVs
  saveOffline();
  walkman = new Walkman(app, audio);
  // (the deck itself shows the title where there's room for one)
  walkman.onTune = (title) => { if (touchy()) say(`♪ ${title}`, '#ffd400', '', 'chat'); };
  walkman.shuffle();
  walkman.show(false);
  // the select screen's music deck plays the same tape, so the tune carries on into the skate
  deck = new MenuDeck(gscreen, walkman, audio);
  walkman.onChange = () => deck?.refresh();
  deck.onToggle = (on) => { settings.menuMusic = on; save(); };
  boot.classList.add('gone');
  setTimeout(() => boot.remove(), 600);
  mode = 'globe';
  topUp();
  gscreen.classList.remove('hidden');
  globe.show(true);
  if (q.get('at')) {
    const [lat, lon] = q.get('at')!.split(',').map(Number);
    if (isFinite(lat) && isFinite(lon) && Math.abs(lat) <= 85 && Math.abs(lon) <= 180) {
      pickName = q.get('name') ?? '';
      huntPick = { lat: round5(lat), lon: round5(lon) };
      globe.select(lat, lon, pickName, true);
      // a shared link drops you straight into the square (?go=0 just shows it on the globe)
      if (q.get('go') !== '0') void startSkate(globe.pick!, q.has('bare'));
    }
  }
  // background music on the select screen (unless it was switched off there last time); a shared
  // link that drops straight into a square starts its own region-picked tune instead
  if (mode === 'globe' && settings.menuMusic && !q.has('bot') && walkman && !walkman.playing) walkman.play();
}
// the square's on its way behind it (anyone who's been here before goes straight in)
if (toLanding) {
  const s = arrive?.shot;
  try { localStorage.setItem('celplanet.new', '1'); } catch { /* private browsing: they'll see it again */ }
  landing = new Landing(app, GAME_TITLE, { name: q.get('name')?.slice(0, 80) ?? '', photo: s ? { by: nameOf(s.who), clue: CLUES[s.clue] ?? '' } : null }, () => {
    landing = null; viz.asleep = false;
    try { localStorage.setItem('celplanet.been', '1'); localStorage.removeItem('celplanet.new'); } catch { /* the same */ }
    // (this press is what lets there be sound)
    audio?.resume();
    if (mode === 'play') setPaused(false);
  });
  viz.asleep = true;
  void startBoot();
}
boot.classList.add('ready');
boot.querySelector<HTMLElement>('.bmsg')!.textContent = mobile ? 'TAP TO START' : 'CLICK OR PRESS ANY KEY';
boot.addEventListener('pointerdown', () => void startBoot());
addEventListener('keydown', () => { if (mode === 'boot') void startBoot(); });
if (q.has('bot')) void startBoot();

// ---------------------------------------------------------------------------
// main loop
// ---------------------------------------------------------------------------
renderer.domElement.addEventListener('click', () => { if (mode === 'play' && !paused && input.layout.mouse) input.requestPointerLock(); });
addEventListener('resize', () => {
  resetPR();
  renderer.setSize(innerWidth, innerHeight, false);
  post.setSize();
  if (session) { session.camera.cam.aspect = innerWidth / innerHeight; session.camera.cam.updateProjectionMatrix(); }
  stillFrame();
});
// a test pilot for headless runs: skate forward, weave, jump and trick
let botT = 0;
let glideTipped = false;
let hitchTipAt = 0;
let glideTips = Number(localStorage.getItem('cel.glideTips') ?? 0) || 0;
function bot(dt: number) {
  // tests can park the pilot and drive the keys themselves
  if ((window as unknown as { botManual?: boolean }).botManual) return;
  if ((window as unknown as { botIdle?: boolean }).botIdle) { input.setTouchMove(0, 0); for (const b of ['boost', 'jump', 'trick'] as const) input.setTouchButton(b, false); return; }
  botT += dt;
  input.setTouchMove(Math.sin(botT * 0.6) * 0.5, 1);
  input.setTouchButton('boost', botT % 6 > 2);
  input.setTouchButton('jump', botT % 1.7 < 0.1);
  input.setTouchButton('trick', botT % 1.7 > 0.35 && botT % 1.7 < 0.45);
}

// ---------------------------------------------------------------------------
// the gamepad, everywhere but the skating itself (ui/padnav.ts): which screen's in front, and what its buttons do there
// ---------------------------------------------------------------------------
const padToast = (t: string) => { const e = h('<div class="toast"></div>'); e.textContent = t; app.appendChild(e); setTimeout(() => e.remove(), 3200); };
const nav = new PadNav(app, {
  type: (el) => typeInto(el),
  // (a page opened by a button on a pad can be stopped by the browser: say so)
  link: (a) => {
    if (!navigator.onLine) { padToast('OFFLINE · LINK NOT OPENED'); return; }
    const w = window.open(a.href, '_blank');
    if (w) w.opener = null; else padToast('YOUR BROWSER STOPPED THE LINK: CLICK IT INSTEAD');
  },
  drag: (x, y) => dmap.slide(x, y),
  tick: () => audio?.fx('tick', 0.12),
});
const padBar = new PadBar(app), padKeys = new PadKeys(app);
/** type into a text box; the last key sends off whatever form it's on */
function typeInto(el: HTMLInputElement) { padKeys.open(el, (ok) => { if (ok) { if (el.form === form) nav.want = '.gres'; el.form?.requestSubmit(); } }); }
/** the name box the keyboard has already come up for */
let askedFor: Element | null = null;
/** the pointers: on the street map (fractions of it), and on the view for WHAT'S THIS? (pixels) */
const mapCur = h('<div class="padcur hidden"></div>'), viewCur = h('<div class="padcur hidden"></div>'), midCur = h('<div class="padcur mid hidden"></div>');
bigMap.querySelector('.bmframe')!.appendChild(mapCur); app.append(viewCur, midCur);
const mapAt = { x: 0.5, y: 0.5, on: false, legend: false }, viewAt = { x: 0, y: 0, on: false };
let midT = 0, soundSaid = false;
let padIdle = false;
const padOff = () => { if (padIdle) return; padIdle = true; nav.hide(); padBar.show([]); for (const c of [mapCur, viewCur, midCur]) c.classList.add('hidden'); mapAt.on = viewAt.on = false; };
/** true: this screen's been seen to, and the keys' way of doing it isn't wanted */
function padUi(dt: number): boolean {
  const P = input.pad, n = (i: number) => P.name(i), ok = n(P.ok), no = n(P.no);
  if (input.lastDevice !== 'gamepad') {
    // (gone back to the keys with the keyboard up: carry on in the box itself)
    if (padKeys.isOpen) padKeys.close(false);
    padOff();
    return false;
  }
  padIdle = false;
  if (P.pressed.some(Boolean)) {
    wakeSound();
    // (some browsers won't let a pad be the first thing to make a sound)
    if (!soundSaid && audio && settings.sound && mode === 'globe') { soundSaid = true; setTimeout(() => { if (audio?.ctx.state === 'suspended' && mode === 'globe') padToast('CLICK OR PRESS ANY KEY ONCE FOR SOUND'); }, 900); }
  }
  const go = (sc: NavScope, bar: [string, string][]) => { const r = nav.update(sc, P, dt); padBar.show(nav.held ? [['STICK', 'MOVE IT'], [ok, 'DONE']] : bar, sc.id === 'globe'); return r; };
  const edge = P.pressed[P.no] || P.pressed[PAD.start];
  viewCur.classList.toggle('hidden', !viewPick || whatsThis.isOpen || !paused); midT -= dt; midCur.classList.toggle('hidden', midT <= 0 || mode !== 'globe');
  mapCur.classList.toggle('hidden', !mapOpen || mapAt.legend);
  if (!mapOpen) mapAt.on = mapAt.legend = false; if (!viewPick) viewAt.on = false;
  if (!asking()) askedFor = null;
  if (padKeys.isOpen) {
    nav.hide(); padKeys.update(P, dt);
    padBar.show([[ok, 'TYPE'], [n(PAD.left), 'RUB OUT'], [n(PAD.up), 'SPACE'], [n(PAD.l1), 'CAPITALS'], [n(PAD.start), 'DONE'], [no, 'CANCEL']]);
    return true;
  }
  if (asking()) {
    const box = app.querySelector<HTMLInputElement>('.askname input');
    if (box && askedFor !== box) { askedFor = box; typeInto(box); return true; }
    if (edge) cancelAsk(); else go({ id: 'ask', roots: [app.querySelector('.askname')], start: '.yes' }, [[ok, 'CHOOSE'], [no, 'NEVER MIND']]);
    return true;
  }
  if (landing) { go({ id: 'landing', roots: [landing.root], start: '.ldgo' }, [[ok, 'SKATE IT']]); return true; }
  if (whatsThis.isOpen) {
    if (edge) whatsThis.close(); else go({ id: 'what', roots: [whatsThis.el] }, [[ok, 'OPEN'], ['R-STICK', 'SCROLL'], [no, 'CLOSE']]);
    return true;
  }
  if (maker.isOpen) {
    if (P.pressed[P.no] || P.pressed[PAD.start]) { nav.held ? nav.update({ id: 'maker', roots: [maker.root] }, P, dt) : maker.close(true); return true; }
    if (P.pressed[PAD.up]) maker.root.querySelector<HTMLElement>('.tm-rand')!.click();
    go({ id: 'maker', roots: [maker.root], start: '.tm-pre' }, [[ok, 'CHOOSE'], ['LEFT RIGHT', 'SLIDE'], [n(PAD.up), 'SURPRISE ME'], [no, 'SPRAY IT']]);
    return true;
  }
  if (guideView.isOpen) { nav.hide(); padBar.show([[`${n(PAD.l1)} ${n(PAD.r1)}`, 'PAGES'], ['STICK', 'SCROLL'], [no, 'CLOSE']]); return false; }
  // (it stays up, saying why, when a square couldn't be built)
  if (mode === 'loading' || (mode === 'globe' && !setup && !loadBox.classList.contains('hidden'))) {
    const bad = !!loadErr.textContent, sc: NavScope = { id: bad ? 'loaderr' : 'load', roots: [loadBox], start: bad ? '.chip:not(.cancel)' : '.cancel' };
    nav.enter(sc);
    if (P.pressed[P.no]) { if (bad) { backToGlobe(); return true; } nav.to('.cancel'); }
    go(sc, bad ? [[ok, 'CHOOSE'], [no, 'BACK TO THE GLOBE']] : []);
    return true;
  }
  if (mode === 'globe' && !setup) { padGlobe(dt, go); return true; }
  if (mode === 'play' && mapOpen) { padMap(dt, go); return true; }
  if (mode === 'play' && viewPick && paused) {
    nav.hide();
    if (edge) { endViewPick(); return true; }
    if (!viewAt.on) { viewAt.on = true; viewAt.x = innerWidth / 2; viewAt.y = innerHeight / 2; }
    const [x, y] = padStick(), k = Math.min(innerWidth, innerHeight) * 0.9 * dt;
    viewAt.x = Math.min(innerWidth - 4, Math.max(4, viewAt.x + x * k)); viewAt.y = Math.min(innerHeight - 4, Math.max(4, viewAt.y + y * k));
    viewCur.style.left = `${viewAt.x}px`; viewCur.style.top = `${viewAt.y}px`;
    padBar.show([['STICK', 'POINT'], [ok, 'LOOK IT UP'], [no, 'BACK']]);
    if (P.pressed[P.ok]) pickAt(viewAt.x, viewAt.y);
    return true;
  }
  nav.hide();
  padBar.show(paused || (mode === 'globe' && setup) ? [[ok, 'CHOOSE'], ...(items[sel]?.change ? [['LEFT RIGHT', 'CHANGE'] as [string, string]] : []), ...(items.filter((i) => i.head).length > 2 ? [[`${n(PAD.l1)} ${n(PAD.r1)}`, 'SECTIONS'] as [string, string]] : []), [no, 'BACK']] : []);
  return false;
}
/** the left stick, or the d-pad for small steps */
function padStick(): [number, number] {
  const P = input.pad;
  return [P.lx + (P.down[PAD.dRight] ? 0.3 : 0) - (P.down[PAD.dLeft] ? 0.3 : 0), P.ly + (P.down[PAD.dDown] ? 0.3 : 0) - (P.down[PAD.dUp] ? 0.3 : 0)];
}
type PadGo = (sc: NavScope, bar: [string, string][]) => boolean;
/** the select screen: the left stick for the panels, the right one for the globe */
function padGlobe(dt: number, go: PadGo) {
  const P = input.pad, n = (i: number) => P.name(i), side = gsideEl, tape = deck?.root ?? null, picked = !pickBox.classList.contains('hidden');
  const sc: NavScope = { id: 'globe', roots: [side, pickBox, tape], start: '.chip.rand' };
  nav.enter(sc);
  if (!nav.held) {
    globe.steer(P.rx, -P.ry, P.rt - P.lt, dt);
    if (Math.abs(P.rx) + Math.abs(P.ry) + P.lt + P.rt > 0.1) midT = 2.5;
    if (P.pressed[PAD.left]) { midT = 2.5; globe.pickMiddle(); }
    if (P.pressed[PAD.up]) { showResults(false); typeInto(form.querySelector('input')!); return; }
    if (P.pressed[PAD.view]) { showSetup(true); return; }
    if (P.pressed[PAD.start] && globe.pick && picked) { autoFull(); void startSkate(globe.pick); return; }
    if (P.pressed[PAD.r1]) { walkman?.next(); settings.menuMusic = true; save(); }
    if (P.pressed[PAD.l1]) {
      // round the parts of the screen: places, the one you've picked, the tape
      const parts = [side, picked ? pickBox : null, tape].filter((e): e is HTMLElement => !!e && e.getClientRects().length > 0), i = parts.findIndex((e) => nav.cur && e.contains(nav.cur));
      if (i >= 0) nav.leave(parts[i]);
      for (let k = 1; k <= parts.length; k++) if (nav.into(parts[(i + k) % parts.length])) break;
    }
    if (P.pressed[P.no]) {
      if (tape?.classList.contains('listing')) { deck!.showList(false); nav.to('[data-a=list]'); }
      else if (!results.classList.contains('hidden')) showResults(false);
      else if (picked) { showPick(false); nav.want = '.chip.place, .chip.rand'; }
    }
  }
  const was = tape?.classList.contains('listing');
  go(sc, [[n(P.ok), 'CHOOSE'], ...(picked ? [[n(PAD.start), 'SKATE IT'] as [string, string], [n(P.no), 'CLOSE'] as [string, string]] : []), ['R-STICK', 'GLOBE'], [`${n(PAD.l2)} ${n(PAD.r2)}`, 'ZOOM'], [n(PAD.left), 'DROP PIN'], [n(PAD.up), 'SEARCH'], [n(PAD.l1), 'NEXT PANEL']]);
  if (!was && tape?.classList.contains('listing')) nav.want = '.gb-track.cur, .gb-track';
}
/** the street map: a pointer on it, or going down its legend */
function padMap(dt: number, go: PadGo) {
  const P = input.pad, n = (i: number) => P.name(i);
  if (P.pressed[PAD.l1] || P.pressed[PAD.r1]) { mapAt.legend = !mapAt.legend; soloRow(null); }
  if (P.pressed[PAD.view] || P.pressed[PAD.start] || (P.pressed[P.no] && !mapAt.legend)) { soloRow(null); showMap(false); return; }
  if (P.pressed[P.no]) { mapAt.legend = false; soloRow(null); }
  if (mapAt.legend) {
    const was = nav.cur;
    go({ id: 'legend', roots: [bigMap.querySelector('.bmlegend')], start: '[data-layer]' }, [[n(P.ok), 'SHOW / HIDE'], [n(P.no), 'BACK TO THE MAP']]);
    if (nav.cur !== was) soloRow(nav.cur?.matches('[data-layer]') ? nav.cur : null);
    return;
  }
  nav.hide();
  const span = hud.mapHalf * 2, me = session!.player.pos, toMe = () => { mapAt.x = 0.5 + ((me.x - mapView.cx) * mapView.zoom) / span; mapAt.y = 0.5 + ((me.z - mapView.cz) * mapView.zoom) / span; };
  if (!mapAt.on) { mapAt.on = true; toMe(); }
  const [x, y] = padStick(), pan = (dx: number, dy: number) => { mapView.cx += (dx * span) / mapView.zoom; mapView.cz += (dy * span) / mapView.zoom; clampView(); };
  mapAt.x += x * 0.55 * dt; mapAt.y += y * 0.55 * dt;
  // (pushed against the edge, the map moves under it)
  const e = 0.06, ox = Math.min(0, mapAt.x - e) + Math.max(0, mapAt.x - 1 + e), oy = Math.min(0, mapAt.y - e) + Math.max(0, mapAt.y - 1 + e);
  if (ox || oy) { const cx = mapView.cx, cz = mapView.cz; pan(ox, oy); mapAt.x -= ((mapView.cx - cx) * mapView.zoom) / span; mapAt.y -= ((mapView.cz - cz) * mapView.zoom) / span; }
  if (P.rx || P.ry) pan(P.rx * 0.9 * dt, P.ry * 0.9 * dt);
  mapAt.x = Math.min(1, Math.max(0, mapAt.x)); mapAt.y = Math.min(1, Math.max(0, mapAt.y));
  if (P.rt > 0.1 || P.lt > 0.1) zoomMap(Math.exp((P.rt - P.lt) * 1.8 * dt), mapAt.x, mapAt.y);
  if (P.pressed[PAD.up]) { if (mapView.zoom < 3) mapView.zoom = 3; centreMapOnMe(); toMe(); }
  const w = bmCanvas.getBoundingClientRect().width;
  if (P.pressed[P.ok] || P.pressed[PAD.left]) tapMap(mapAt.x, mapAt.y, w, P.pressed[PAD.left]);
  mapCur.style.left = `${bmCanvas.offsetLeft + mapAt.x * bmCanvas.offsetWidth}px`; mapCur.style.top = `${bmCanvas.offsetTop + mapAt.y * bmCanvas.offsetHeight}px`;
  if (mapDirty) redrawMap();
  padBar.show([[n(P.ok), 'WAYPOINT'], [n(PAD.left), 'WHAT’S HERE?'], [`${n(PAD.l2)} ${n(PAD.r2)}`, 'ZOOM'], [n(PAD.up), 'FIND ME'], [n(PAD.l1), 'LEGEND'], [n(P.no), 'CLOSE']]);
}
// unplugged, or its battery's gone: wait for you
addEventListener('gamepaddisconnected', () => { if (mode === 'play' && !paused && input.lastDevice === 'gamepad' && ![...(navigator.getGamepads?.() ?? [])].some((p) => p?.connected)) setPaused(true); });
/** what you'd feel of what happens to you: how hard, how long (ms) */
const FEEL: Record<string, [number, number]> = { bail: [0.9, 260], bigLand: [0.7, 190], land: [0.3, 80], bonk: [0.6, 120], hit: [0.8, 200], pad: [0.5, 140], grindStart: [0.35, 90], boost: [0.3, 120], clunk: [0.3, 80] };
const feel = (name: string, vol: number) => { const f = FEEL[name.split(':')[0]]; if (f) input.rumble(f[0] * Math.min(1, 0.4 + vol * 0.6), f[1]); };

let last = performance.now();
let menuCd = 0, menuRun = false;
// While the pause menu is up the loop parks: no requestAnimationFrame, nothing rendered (the last
// frame stays on screen). Menu input wakes it for as long as something is held, then it parks again.
let parked = false;
let padPoll = 0;
function wake() {
  if (!parked) return;
  parked = false;
  clearTimeout(padPoll);
  last = performance.now();
  requestAnimationFrame(frame);
}
for (const ev of ['keydown', 'keyup', 'pointerdown', 'pointerup', 'touchstart', 'touchend', 'wheel']) addEventListener(ev, wake, { passive: true, capture: true });
addEventListener('gamepadconnected', wake);
function park() {
  parked = true;
  // pads can't send events: look at them a few times a second while one is plugged in
  const pads = navigator.getGamepads ? [...navigator.getGamepads()].filter(Boolean) : [];
  // (one that's never been touched may not be there at all: no hurry)
  if (pads.length) padPoll = window.setTimeout(wake, input.pad.seen ? 40 : 250);
}

const globeDrawn = { at: -1e9, cam: new THREE.Vector3(), w: 0, h: 0 };
/** how long the last frame kept this thread, ms */
let worked = 0;
function frame(now: number) {
  // (holding an even rate the screen's a multiple of: not this refresh)
  const pacing = dynOn && mode === 'play' && !!session && !paused;
  if (pacing && !lostGpu && dyn.early(now, now - last)) { requestAnimationFrame(frame); return; }
  const raw = (now - last) / 1000, dt = Math.min(0.1, pacing ? dyn.even(raw) : raw), began = performance.now();
  last = now;
  ROOMS.uRoomTime.value = (now / 1000) % 3600;
  if (lostGpu) return;
  const logging = plog.on && mode === 'play' && !paused && !!session;
  if (logging) { plog.begin(began); renderer.info.reset(); DRAWN.tris = DRAWN.pieces = 0; } else if (plog.on) { plog.gap(); renderer.info.reset(); }
  if (mode === 'boot') { requestAnimationFrame(frame); input.poll(); if (input.pad.pressed.some(Boolean)) void startBoot(); input.consumeEdges(); return; }
  if (mode === 'globe' || mode === 'loading' || !scene || !session) {
    requestAnimationFrame(frame);
    fps.gap();
    // (with the landing page in front, the globe's map needn't even go to the GPU)
    if (landing) { input.poll(); padUi(dt); input.consumeEdges(); return; }
    globe.update(dt, innerWidth, innerHeight);
    dmap.draw();
    // (behind the loading screen it's drawn again only when it has moved, or twice a second in case
    // something else changed: loading needs the time)
    if (mode !== 'loading' || now - globeDrawn.at > 500 || !globeDrawn.cam.equals(globe.cam.position) || globeDrawn.w !== innerWidth || globeDrawn.h !== innerHeight) {
      renderer.setRenderTarget(null);
      renderer.render(globe.scene, globe.cam);
      globeDrawn.at = now; globeDrawn.cam.copy(globe.cam.position); globeDrawn.w = innerWidth; globeDrawn.h = innerHeight;
    }
    // the crew preview draws only while the pick panel is showing
    if (mode === 'globe' && !pickBox.classList.contains('hidden')) crewView.update(dt);
    if (mode === 'loading') { input.poll(); padUi(dt); input.consumeEdges(); }
    if (mode === 'globe') {
      input.poll();
      const f = input.frame;
      if (padUi(dt)) { globeArmed = false; input.consumeEdges(); walkman?.update(); deck?.update(); return; }
      if (setup) { menuCd -= dt; if (f.pressed.pause || f.pressed.back) menuBack(); else menuKeys(f); input.consumeEdges(); walkman?.update(); deck?.update(); return; }
      if (guideView.isOpen) { menuCd -= dt; guideKeys(f, dt); globeArmed = false; input.consumeEdges(); walkman?.update(); deck?.update(); return; }
      if (Math.abs(f.moveX) + Math.abs(f.moveY) > 0.1) globe.rotate(f.moveX * dt * 40, f.moveY * dt * 30);
      if (!f.down.confirm) globeArmed = true;
      if (asking()) { if (f.pressed.pause || f.pressed.back) cancelAsk(); globeArmed = false; }
      if (globeArmed && f.pressed.confirm && globe.pick && !maker.isOpen) void startSkate(globe.pick);
      // T / RB skips the tune here too (not while typing a search)
      if (f.pressed.track && !(document.activeElement instanceof HTMLInputElement)) walkman?.next();
      input.consumeEdges();
    }
    if (mode !== 'play') { walkman?.update(); deck?.update(); }
    return;
  }
  fps.tick(now);
  if (landing) { fps.gap(); input.poll(); padUi(dt); input.consumeEdges(); if (landing) park(); else requestAnimationFrame(frame); return; }
  if (q.has('bot')) bot(dt);
  input.poll();
  const f = input.frame;
  menuCd -= dt;
  const wasMap = mapOpen || maker.isOpen || asking() || guideView.isOpen, padded = padUi(dt);
  if (padded) {
    // (the pad's had its turn)
  } else if (asking()) {
    if (f.pressed.pause || f.pressed.back) cancelAsk();
  } else if (maker.isOpen) {
    if (f.pressed.pause) maker.close(true);
  } else if (guideView.isOpen) {
    guideKeys(f, dt);
  } else if (whatsThis.isOpen) {
    if (f.pressed.pause || f.pressed.back) whatsThis.close();
  } else if (mapOpen) {
    if (f.pressed.pause || f.pressed.back) showMap(false);
    else {
      // stick / keys pan, trick and boost zoom, camera reset centres on you
      const pan = (hud.mapHalf / mapView.zoom) * 1.2 * dt;
      if (Math.abs(f.moveX) > 0.15 || Math.abs(f.moveY) > 0.15) { mapView.cx += f.moveX * pan; mapView.cz -= f.moveY * pan; clampView(); }
      if (f.down.trick || f.down.confirm) zoomMap(Math.exp(1.6 * dt));
      if (f.down.boost) zoomMap(Math.exp(-1.6 * dt));
      if (f.pressed.camReset) { if (mapView.zoom < 3) mapView.zoom = 3; centreMapOnMe(); }
      if (mapDirty) redrawMap();
    }
  } else if (viewPick) {
    if (f.pressed.pause || f.pressed.back) endViewPick();
  } else if (stores?.open && !paused) {
    // the shop counter is up: its own BACK (Esc) leaves it
  } else if (f.pressed.pause) { if (paused && menuPage !== 'main') menuBack(); else setPaused(!paused); }
  if (paused && (padded || wasMap || viewPick || whatsThis.isOpen)) { /* the map is up (or just closed): nothing else moves */ } else if (paused) {
    // keyboard / pad menu navigation
    menuKeys(f);
    if (f.pressed.back && !f.pressed.pause) menuBack();
  }
  if (paused) {
    fps.gap();
    // nothing moves and nothing is drawn; keep ticking only while menu input is held
    input.consumeEdges();
    const held = Math.abs(f.moveX) + Math.abs(f.moveY) > 0.3 || Object.values(f.down).some(Boolean) || input.pad.busy;
    if (held || (mapOpen && mapDirty)) requestAnimationFrame(frame); else park();
    return;
  }
  // a menu action (NEW SQUARE MILE) may just have left the session: stop here, inputs spent
  if (mode !== 'play' || !session) { input.consumeEdges(); requestAnimationFrame(frame); return; }
  requestAnimationFrame(frame);
  {
    if (f.pressed.track) walkman?.next();
    // the skater's idle groove and dances follow the Walkman's beat, or a steady 112 bpm when it's off
    const tb = tapeBeats();
    if (tb !== null) beatClock.beats = tb;
    else beatClock.beats += dt * 112 / 60;
    // (or whoever's boom box is drowning it out)
    if (boomboxes?.playing && boomboxes.near > 0.6) beatClock.beats = boomboxes.beats;
    // when the frame was long the skater goes in two half steps, so fast ones don't tunnel; the rest of the
    // world only when it was very long (doing it all twice makes the next one long too)
    const steps = dt > 1 / 20 ? 2 : 1;
    if (city?.falls.list.length) { const [loud, deep] = city.falls.roar(session.player.pos); audio?.loop('falls', loud * 0.55, 1.15 - deep * 0.45, 900 + loud * 9000); }
    if (city) { windOn(dt); city.drift.update(dt, session.player.pos, session.player.vel); if (sky) sky.children[0].rotation.y += dt * 0.0011; overcast.put(); }
    // waves on a beach: a hush that rises as each runs up the sand
    if (city?.venues.surf.mesh) { const [loud, up] = city.venues.surf.hear(session.player.pos); audio?.loop('surf', loud * (0.05 + 0.17 * up * up), 0.8 + 0.3 * up, 500 + 2600 * up); }
    if (flights && audio) for (const [k, g, rate, cut] of flights.hear(session.camera.cam)) audio.loop(k, g, rate, cut);
    // under the lamps of a room at night, whoever's in it is lit up too
    if (city && hemi && city.world.rooms.length) {
      const p = session.player.pos, r = city.world.roomAt(p.x, p.y + 0.3, p.z);
      const deep = r ? Math.min(1, Math.min(...r.doors.map((d) => Math.hypot(p.x - d.x, p.z - d.z))) / 9) : 0;
      audio?.setRoom(r ? (r.kind === 'arcade' ? 0.6 : 1) * Math.min(1, 0.4 + deep) : 0);
      lampLight += (deep - lampLight) * Math.min(1, dt * 5);
      if (lampLight > 0.002) { hemi.intensity = skyLight + Math.max(0, 2.3 - skyLight) * lampLight; hemi.color.copy(skyCol).lerp(r?.kind === 'club' ? CLUB_LAMP : LAMP, lampLight * 0.85); hemi.groundColor.copy(skyGround).lerp(LAMP_FLOOR, lampLight * 0.85); }
    }
    for (let i = 0; i < steps; i++) {
      session.update(dt / steps, f, dt / steps > 1 / 40 ? 2 : 1);
      if (i === 0) input.consumeEdges();
    }
  }
  if (logging) plog.lap('step');
  input.consumeEdges();
  showPeek(!!f.down.map && !paused);
  drawPeek(dt);
  walkman?.update();
  // first few flights high enough for it: say the glider's there
  if (session?.player.grounded) glideTipped = false;
  if (session && !glideTipped && hud.helpers < 2 && glideTips < 3 && session.player.canGlide && session.player.state === 'air' && !session.player.gliding && session.player.vel.y < 0 && session.player.heightAbove(session) > 5) {
    glideTips++; glideTipped = true; localStorage.setItem('cel.glideTips', String(glideTips));
    hud.hint(`<kbd>${hud.jumpKey}</kbd> in the air: hang glider`, 3);
  }
  if (session?.player.gliding && glideTips < 99) { glideTips = 99; localStorage.setItem('cel.glideTips', '99'); }
  hud.jumpKey = input.lastDevice === 'touch' ? 'JUMP' : input.lastDevice === 'gamepad' ? input.pad.name(PAD.down) : (keysFor(input.layout, 'jump')[0] ?? 'SPACE');
  hud.sprayKey = input.lastDevice === 'touch' ? 'SPRAY' : input.lastDevice === 'gamepad' ? input.pad.name(PAD.right) : (keysFor(input.layout, 'spray')[0] ?? 'F');
  if (mag) {
    mag.keyLabel = input.lastDevice === 'touch' ? 'MAG' : input.lastDevice === 'gamepad' ? input.pad.name(PAD.up) : (keysFor(input.layout, 'power')[0] ?? 'E');
    document.body.classList.toggle('has-mag', mag.held);
    document.body.classList.toggle('on-foot', !!session?.player.foot); touch.setFeet(!!session?.player.foot);
  }
  if (stores) stores.keys = input.lastDevice === 'touch' ? 'TAP TO TRADE · ✕ TO LEAVE' : input.lastDevice === 'gamepad' ? `${input.pad.name(input.pad.ok)}: TRADE · ${input.pad.name(input.pad.no)}: LEAVE` : 'ENTER / SPACE: TRADE · ESC: LEAVE';
  // HITCH: say so when there's a car to grab
  if (powers && session && !powers.hitched && hud.helpers > 0 && powers.grabbable(session) && performance.now() > hitchTipAt) {
    hitchTipAt = performance.now() + 4000;
    hud.hint(`<kbd>${input.lastDevice === 'touch' ? 'TRICK' : input.lastDevice === 'gamepad' ? input.pad.name(PAD.left) : (keysFor(input.layout, 'trick')[0] ?? 'Q')}</kbd> grab the car`, 1.5);
  }
  if (powers) document.body.classList.toggle('has-rocket', powers.on('rocket'));
  if (ladder) {
    ladder.keyLabel = input.lastDevice === 'touch' ? 'LADDER' : input.lastDevice === 'gamepad' ? input.pad.name(PAD.l3) : (keysFor(input.layout, 'ladder')[0] ?? 'G');
    document.body.classList.toggle('has-ladder', ladder.held);
  }
  { const on = !!graffiti?.painting; document.body.classList.toggle('painting', on); touch.setPainting(on); }
  touch.setIdle(!!session?.player.foot && !hud.ask); // (nothing to do with TRICK on foot, but answer somebody)
  touch.setSpray(!!recruits?.atWall || (!hud.ask && !!graffiti && (!!graffiti.near || !!graffiti.rhythm)));
  drawKeyHints();
  hud.update(dt, session); stamps.update(dt);
  // made it to the waypoint
  const wp = hud.waypoint;
  if (wp && Math.hypot(wp.x - session.player.pos.x, wp.z - session.player.pos.z) < 10) {
    setWaypoint(null);
    hud.announce('WAYPOINT', MARK.flag);
  }
  {
    const pl = session.player, hs = Math.hypot(pl.vel.x, pl.vel.z);
    const want = paused ? 0 : pl.boosting ? 0.55 + Math.min(0.45, (hs - 12) / 12) : Math.max(0, (hs - 13.5) / 10);
    speedFx.speed += (Math.max(0, want) - speedFx.speed) * Math.min(1, dt * 6);
    speedFx.update(dt);
  }
  if (logging) plog.lap('hud');
  if (sky) sky.position.copy(session.camera.cam.position);
  if (dynOn && dyn.update(raw, worked)) { renderer.setPixelRatio(dyn.pr); if (ORDER.walls) picture(innerHeight * dyn.pr); }
  const painting = !!city?.near.busy;
  city?.near.update(renderer, session.player.pos.x, session.player.pos.z);
  if (logging) plog.lap('ground');
  cullNear(session.player.pos.x, session.player.pos.z, session.time, false, session.camera.cam);
  city?.cull.update(session.camera.cam.position);
  { const e = session.camera.cam.position, p = session.player.pos; SKY.line?.look(e.x, e.y, e.z, p.x, p.z); }
  if (logging) { plog.lap('cull'); plog.drawing(true); }
  lightUp();
  post.keepColour(session.player.pos);
  if (shots.length) takeShots();
  post.render(scene, session.camera.cam, session.time);
  if (logging) { plog.drawing(false); plog.lap('draw'); const r = renderer.info; plog.end(raw * 1000, painting, { programs: r.programs?.length ?? 0, textures: r.memory.textures, geometries: r.memory.geometries }, logLook); }
  worked = performance.now() - began;
  if (q.has('bot')) {
    const w = window as unknown as Record<string, unknown>;
    w.botState = { t: session.time, state: session.player.state, pos: session.player.pos.toArray().map((v) => +v.toFixed(1)), cars: traffic?.activeCount, peds: crowd?.activeCount, style: session.styleTotal };
  }
}
requestAnimationFrame(frame);
// (once the page has settled; and when it's put away, or taken out again)
setTimeout(() => void cloud.start(), 1200);
document.addEventListener('visibilitychange', () => cloud.nudge(document.hidden ? 45 : 120));
addEventListener('online', () => cloud.nudge(5));
(window as unknown as Record<string, unknown>).cel = { plog, takeShot, roomy, pickAt, squeezer, get skyline() { return SKY.line; }, get recruits() { return recruits; }, get street() { return street; }, get painters() { return painters; }, fps, cloud, get sunlight() { return sunlight; }, get babble() { return babble; }, get chatter() { return chatter; }, get flights() { return flights; }, get fullMap() { return fullMap; }, busy, cullNear, nearestFirst, get session() { return session; }, get city() { return city; }, get fauna() { return fauna; }, get flocks() { return flocks; }, get weather() { return weather; }, get steam() { return steam; }, get flies() { return flies; }, get graffiti() { return graffiti; }, get mag() { return mag; }, get ladder() { return ladder; }, get powers() { return powers; }, get stores() { return stores; }, get sights() { return sights; }, get scene() { return scene; }, renderer, get post() { return post; }, ROOMS, maker, get traffic() { return traffic; }, get trains() { return trains; }, get boats() { return boats; }, get audio() { return audio; }, get walkman() { return walkman; }, get clutter() { return clutter; }, get crowd() { return crowd; }, get locals() { return locals; }, get gangs() { return gangs; }, get boomboxes() { return boomboxes; }, get uncover() { return uncover; }, get guide() { return guide; }, get photos() { return photos; }, readPhotos, guideView, shots, stamps, readGuide, ENTRIES, hud, input, globe, startSkate, backToGlobe, get flair() { return flair; }, earnFlair, wearFlair: (ids: string[]) => { flair.wear = ids; session?.player.setLook(crewDef().look); }, openMenu: (p: 'main' | 'settings' | 'flair' | 'powers') => { buildMenu(p); drawMenu(); if (p === 'flair') { flairView(true); stillFrame(); } } };
