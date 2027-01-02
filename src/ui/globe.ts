import { globeWidth } from '../core/gpu';
import { still } from '../render/squeeze';
import * as THREE from 'three';
import { COLORS } from '../config';
import { PLACES, type Place } from './places';

// The start screen: a cel-shaded Earth to spin and click. Land and borders come from Natural Earth
// (public domain); search uses OpenStreetMap's Nominatim; a zoomed OSM tile map lets you slide
// the exact square mile into place before you drop in.

export interface Pick { lat: number; lon: number; name: string }

const DEG = Math.PI / 180;
export function llToVec(lat: number, lon: number, r = 1, out = new THREE.Vector3()) {
  return out.set(Math.cos(lat * DEG) * Math.cos(lon * DEG) * r, Math.sin(lat * DEG) * r, -Math.cos(lat * DEG) * Math.sin(lon * DEG) * r);
}
export function vecToLl(v: THREE.Vector3) {
  const l = v.length();
  return { lat: Math.asin(v.y / l) / DEG, lon: Math.atan2(-v.z, v.x) / DEG };
}

interface EarthData { land: number[][]; borders: number[][]; countries: [string, number, number, number][] }

/** the globe's paint: flat bands from pole to pole, each starting at [how far down, its colour] along a wavering edge */
function bands(g: CanvasRenderingContext2D, W: number, H: number, list: [number, string][], waver: number) {
  list.forEach(([at, colour], n) => {
    g.fillStyle = colour; g.beginPath(); g.moveTo(0, H);
    // (whole waves round the world, so the two ends meet)
    for (let i = 0; i <= 240; i++) {
      const a = (i / 240) * Math.PI * 2;
      g.lineTo((i / 240) * W, n ? H * (at + waver * (0.007 * Math.sin(a * 5 + n * 2.1) + 0.005 * Math.sin(a * 13 + n * 4.7) + 0.003 * Math.sin(a * 29 + n))) : 0);
    }
    g.lineTo(W, H); g.fill();
  });
}

async function earthTexture(maxTex: number): Promise<{ tex: THREE.CanvasTexture; data: EarthData | null }> {
  const W = globeWidth(maxTex), H = W / 2, k = W / 4096;
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const g = c.getContext('2d')!;
  // ocean: blue, deeper toward the poles, in flat bands
  bands(g, W, H, [[0, '#2a3f9a'], [0.14, '#2650c4'], [0.26, '#2a6cf0'], [0.4, '#2586f0'], [0.6, '#2a6cf0'], [0.74, '#2650c4'], [0.86, '#2a3f9a']], 0.3);
  // halftone waves
  g.fillStyle = 'rgba(255,255,255,0.07)';
  const st = 16 * k;
  for (let y = 0; y < H; y += st) for (let x = Math.round(y / st) % 2 ? st / 2 : 0; x < W; x += st) { g.beginPath(); g.arc(x, y, 2.2 * k, 0, Math.PI * 2); g.fill(); }
  // graticule
  g.strokeStyle = 'rgba(255,255,255,0.13)'; g.lineWidth = 2 * k;
  for (let lon = -180; lon <= 180; lon += 15) { const x = ((lon + 180) / 360) * W; g.beginPath(); g.moveTo(x, 0); g.lineTo(x, H); g.stroke(); }
  for (let lat = -75; lat <= 75; lat += 15) { const y = ((90 - lat) / 180) * H; g.beginPath(); g.moveTo(0, y); g.lineTo(W, y); g.stroke(); }
  let data: EarthData | null = null;
  try {
    data = await (await fetch('globe/earth.json')).json();
  } catch { /* offline: a blue marble it is */ }
  if (data) {
    /** land rings are closed; borders are open lines (closing one would draw a chord from its last point back to its first) */
    const path = (ring: number[], closed = true) => {
      g.beginPath();
      for (let i = 0; i < ring.length; i += 2) {
        const x = ((ring[i] + 180) / 360) * W, y = ((90 - ring[i + 1]) / 180) * H;
        if (i === 0) g.moveTo(x, y); else g.lineTo(x, y);
      }
      if (closed) g.closePath();
    };
    // shallow-water halo
    g.strokeStyle = 'rgba(120,230,255,0.55)'; g.lineWidth = 14 * k; g.lineJoin = 'round';
    for (const r of data.land) { path(r); g.stroke(); }
    // land: green, drier toward the subtropics, white at the poles
    const land = new Path2D();
    for (const r of data.land) for (let i = 0; i < r.length; i += 2) { const x = ((r[i] + 180) / 360) * W, y = ((90 - r[i + 1]) / 180) * H; if (i) land.lineTo(x, y); else land.moveTo(x, y); }
    g.save(); g.clip(land);
    bands(g, W, H, [[0, '#f4f7ff'], [0.13, '#c4ea9c'], [0.17, '#96dc74'], [0.25, '#7fd46a'], [0.315, '#c2d67a'], [0.34, '#ffd98a'], [0.395, '#c2d67a'], [0.42, '#6fd07a'], [0.48, '#5cc86e'], [0.585, '#c2d67a'], [0.61, '#ffd98a'], [0.665, '#c2d67a'], [0.69, '#8fd870'], [0.8, '#c4ea9c'], [0.88, '#f4f7ff']], 1);
    g.restore();
    g.strokeStyle = 'rgba(20,8,43,0.35)'; g.lineWidth = 1.5 * k;
    for (const r of data.borders) { path(r, false); g.stroke(); }
    g.strokeStyle = '#14082b'; g.lineWidth = 3 * k;
    for (const r of data.land) { path(r); g.stroke(); }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  tex.generateMipmaps = true;
  return { tex, data };
}

function atmosphere() {
  const m = new THREE.ShaderMaterial({
    uniforms: { uColor: { value: new THREE.Color(0x6fe8ff) } },
    vertexShader: `varying vec3 vN; varying vec3 vV;
      void main() { vN = normalize(normalMatrix * normal); vec4 mv = modelViewMatrix * vec4(position, 1.0); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `uniform vec3 uColor; varying vec3 vN; varying vec3 vV;
      void main() { float f = 1.0 - abs(dot(vN, vV)); float a = smoothstep(0.35, 1.0, f); a = floor(a * 4.0) / 4.0; gl_FragColor = vec4(uColor, a * 0.32); }`,
    transparent: true, side: THREE.BackSide, depthWrite: false, blending: THREE.AdditiveBlending,
  });
  return new THREE.Mesh(new THREE.SphereGeometry(1.12, 64, 32), m);
}

function stars() {
  const n = 1500, p = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const v = new THREE.Vector3().randomDirection().multiplyScalar(40 + Math.random() * 20);
    p.set([v.x, v.y, v.z], i * 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(p, 3));
  return new THREE.Points(g, new THREE.PointsMaterial({ color: 0xfffbe0, size: 0.12, sizeAttenuation: true }));
}

export class GlobeView {
  readonly scene = new THREE.Scene();
  readonly cam = new THREE.PerspectiveCamera(40, 1, 0.01, 200);
  private earth: THREE.Mesh; private paint: THREE.MeshToonMaterial; private packed = false;
  /** a phone's off to build a city: the globe's picture goes down to a quarter of the size on the GPU, and what it was painted on isn't kept */
  pack(by: { squeeze(t: THREE.Texture): boolean; on: boolean }, renderer: THREE.WebGLRenderer) {
    const t = this.paint.map, c = t?.image as HTMLCanvasElement | undefined; if (this.packed || !t || !c) return;
    renderer.initTexture(still(t)); if (by.squeeze(t)) { this.packed = true; c.width = c.height = 1; }
  }
  private pin: THREE.Group;
  private camLat = 25;
  private camLon = 20;
  private dist = 3.4;
  private target: { lat: number; lon: number; dist: number } | null = null;
  private drag: { x: number; y: number; moved: number; id: number } | null = null;
  private pinch: number | null = null;
  private pointers = new Map<number, { x: number; y: number }>();
  data: EarthData | null = null;
  pick: Pick | null = null;
  onPick: (p: Pick) => void = () => {};
  /** once a square is loading, clicks on the globe and its place labels no longer move the pin */
  locked = false;
  active = false;
  private ray = new THREE.Raycaster();
  private spinT = 0;
  private labels: { el: HTMLElement; v: THREE.Vector3; place: Place; /** how wide its name is, about; where it is on the screen; and whether there's been room for it */ wide: number; x: number; y: number; named: boolean; turn: boolean; was: string }[] = [];
  /** the names there's been room for so far, this frame: left, top, right (they're all as tall) */
  private taken: number[] = [];

  constructor(private dom: HTMLElement, private labelLayer: HTMLElement, maxTex = 4096) {
    this.scene.background = new THREE.Color(0x120a2e);
    const mat = new THREE.MeshToonMaterial({ color: 0xffffff });
    this.earth = new THREE.Mesh(new THREE.SphereGeometry(1, 128, 64), mat); this.paint = mat;
    this.scene.add(this.earth, atmosphere(), stars());
    earthTexture(maxTex).then(({ tex, data }) => { mat.map = tex; mat.needsUpdate = true; this.data = data; });
    this.scene.add(new THREE.AmbientLight(0xb8b0ff, 1.25));
    const sun = new THREE.DirectionalLight(0xffffff, 2.0);
    sun.position.set(-2, 1.5, 3);
    this.cam.add(sun);
    this.scene.add(this.cam);
    // pin: a stubby marker + ring
    this.pin = new THREE.Group();
    const stem = new THREE.Mesh(new THREE.ConeGeometry(0.012, 0.06, 10).rotateX(Math.PI), new THREE.MeshBasicMaterial({ color: 0xff2e88 }));
    stem.position.y = 0.03;
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.014, 12, 8), new THREE.MeshBasicMaterial({ color: 0xffd400 }));
    head.position.y = 0.066;
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.016, 0.022, 24).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xffd400, side: THREE.DoubleSide }));
    ring.position.y = 0.001;
    this.pin.add(stem, head, ring);
    this.pin.visible = false;
    this.scene.add(this.pin);
    for (const p of PLACES) {
      const el = document.createElement('div');
      el.className = 'glabel';
      el.textContent = p.name;
      el.addEventListener('click', (e) => { e.stopPropagation(); if (this.locked) return; this.select(p.lat, p.lon, `${p.name}, ${p.sub}`, true); });
      labelLayer.appendChild(el);
      this.labels.push({ el, v: llToVec(p.lat, p.lon, 1.0), place: p, wide: 20 + p.name.length * 7.4, x: 0, y: 0, named: true, turn: true, was: '-' });
    }
    this.bind();
  }

  private bind() {
    const el = this.dom;
    el.addEventListener('pointerdown', (e) => {
      if (!this.active) return;
      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (this.pointers.size === 1) this.drag = { x: e.clientX, y: e.clientY, moved: 0, id: e.pointerId };
      else { this.drag = null; this.pinch = this.pinchDist(); }
      el.setPointerCapture(e.pointerId);
    });
    el.addEventListener('pointermove', (e) => {
      if (!this.active || !this.pointers.has(e.pointerId)) return;
      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (this.pointers.size >= 2 && this.pinch) {
        const d = this.pinchDist();
        this.zoom(this.pinch / d);
        this.pinch = d;
        return;
      }
      const d = this.drag;
      if (!d || d.id !== e.pointerId) return;
      const dx = e.clientX - d.x, dy = e.clientY - d.y;
      d.moved += Math.abs(dx) + Math.abs(dy);
      d.x = e.clientX; d.y = e.clientY;
      const k = ((this.dist - 1) * 0.9) / Math.max(300, innerHeight) * 60;
      this.camLon -= dx * k;
      this.camLat = Math.max(-85, Math.min(85, this.camLat + dy * k));
      this.target = null;
      this.spinT = 0;
    });
    const up = (e: PointerEvent) => {
      if (!this.pointers.has(e.pointerId)) return;
      this.pointers.delete(e.pointerId);
      const d = this.drag;
      if (d && d.id === e.pointerId && d.moved < 6) this.clickAt(e.clientX, e.clientY);
      this.drag = null;
      if (this.pointers.size < 2) this.pinch = null;
    };
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
    el.addEventListener('wheel', (e) => { if (!this.active) return; e.preventDefault(); this.zoom(Math.exp(e.deltaY * 0.0012)); }, { passive: false });
  }
  private pinchDist() { const p = [...this.pointers.values()]; return Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y) || 1; }
  zoom(f: number) { this.dist = Math.max(1.08, Math.min(4.5, 1 + (this.dist - 1) * f)); this.target = null; }

  private clickAt(x: number, y: number) {
    if (this.locked) return;
    const r = this.dom.parentElement!.getBoundingClientRect();
    const v = new THREE.Vector2(((x - r.left) / r.width) * 2 - 1, -((y - r.top) / r.height) * 2 + 1);
    this.ray.setFromCamera(v, this.cam);
    const hit = this.ray.intersectObject(this.earth)[0];
    if (!hit) return;
    const ll = vecToLl(hit.point);
    this.select(ll.lat, ll.lon, '', false);
  }

  /** drop the pin (and optionally fly there) */
  select(lat: number, lon: number, name: string, fly: boolean) {
    this.pick = { lat, lon, name };
    const p = llToVec(lat, lon, 1);
    this.pin.position.copy(p);
    this.pin.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), p.clone().normalize());
    this.pin.visible = true;
    if (fly) this.target = { lat, lon, dist: Math.min(this.dist, 1.6) };
    this.onPick(this.pick);
  }

  /** nudge the current pick (from the detail map) without moving the globe much */
  movePick(lat: number, lon: number) {
    if (!this.pick) return;
    // a moved pin is somewhere else: it no longer carries the name it was dropped with
    this.pick.lat = lat; this.pick.lon = lon; this.pick.name = '';
    const p = llToVec(lat, lon, 1);
    this.pin.position.copy(p);
    this.pin.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), p.clone().normalize());
  }

  /** fly to the current pin (or stay put) at this distance */
  zoomTo(dist: number) {
    const p = this.pick;
    this.target = { lat: p ? p.lat : this.camLat, lon: p ? p.lon : this.camLon, dist };
  }

  /** with a stick: turn it (slower the closer you are) and zoom */
  steer(x: number, y: number, zoom: number, dt: number) {
    const k = Math.min(60, (this.dist - 1) * 32) * dt;
    if (x || y) { this.rotate((x * k) / Math.max(0.3, Math.cos(this.camLat * DEG)), y * k); this.spinT = 0; }
    if (zoom) this.zoom(Math.exp(-zoom * 1.6 * dt));
  }
  /** drop the pin in the middle of the view */
  pickMiddle() { const r = this.dom.parentElement!.getBoundingClientRect(); this.clickAt(r.left + r.width / 2, r.top + r.height / 2); }

  rotate(dLon: number, dLat: number) { this.camLon += dLon; this.camLat = Math.max(-85, Math.min(85, this.camLat + dLat)); this.target = null; }

  update(dt: number, w: number, h: number) {
    this.spinT += dt;
    if (this.target) {
      const t = this.target, k = 1 - Math.exp(-dt * 3);
      let dl = t.lon - this.camLon;
      while (dl > 180) dl -= 360;
      while (dl < -180) dl += 360;
      this.camLon += dl * k; this.camLat += (t.lat - this.camLat) * k; this.dist += (t.dist - this.dist) * k;
      if (Math.abs(dl) < 0.05 && Math.abs(t.lat - this.camLat) < 0.05) this.target = null;
    } else if (!this.drag && !this.pick && this.spinT > 3) this.camLon += dt * 4; // idle drift
    this.cam.aspect = w / h;
    this.cam.updateProjectionMatrix();
    llToVec(this.camLat, this.camLon, this.dist, this.cam.position);
    this.cam.lookAt(0, 0, 0);
    this.pin.scale.setScalar(Math.max(0.15, (this.dist - 1) * 0.9));
    // labels for the preset places on the near side
    const camDir = this.cam.position.clone().normalize();
    const v = new THREE.Vector3();
    const put = (L: (typeof this.labels)[number], key: string, f: () => void) => { if (L.was !== key) { L.was = key; f(); } };
    for (const L of this.labels) {
      const facing = L.v.dot(camDir);
      if (facing < 0.25 || this.dist > 4) { L.x = -1e4; put(L, '', () => { L.el.style.display = 'none'; }); continue; }
      v.copy(L.v).project(this.cam);
      L.x = ((v.x + 1) / 2) * w; L.y = ((1 - v.y) / 2) * h;
      const at = `translate(${L.x.toFixed(1)}px, ${L.y.toFixed(1)}px)`, o = Math.min(1, (facing - 0.25) * 4).toFixed(2);
      put(L, at + o, () => { L.el.style.display = ''; L.el.style.transform = at; L.el.style.opacity = o; });
    }
    // where they crowd together only some get their names, the rest a dot (and the name when it's
    // pointed at). Those that had theirs go first, so they don't swap about as it turns
    const T = this.taken; T.length = 0;
    for (const had of [true, false]) for (const L of this.labels) {
      if (L.named !== had || L.x < -9e3) continue;
      let room = true;
      for (let i = 0; i < T.length; i += 3) if (L.x < T[i + 2] && L.x + L.wide > T[i] && Math.abs(L.y - T[i + 1]) < 14) { room = false; break; }
      if (room) T.push(L.x, L.y, L.x + L.wide);
      if (room !== had) L.el.classList.toggle('mute', !room);
      L.turn = room;
    }
    for (const L of this.labels) if (L.x > -9e3) L.named = L.turn;
  }

  show(on: boolean) {
    this.active = on;
    // out of sight, its big texture comes off the GPU (it goes back up when the globe is next drawn). Packed, it's small, and there's nothing left to make it again from
    if (!on && !this.packed) (this.earth.material as THREE.MeshToonMaterial).map?.dispose();
    this.labelLayer.style.display = on ? '' : 'none';
  }
}

// ---- detail map: OSM raster tiles with the one-mile square on top ---------------------

const TILE = 256;
function lonToX(lon: number, z: number) { return ((lon + 180) / 360) * TILE * 2 ** z; }
function latToY(lat: number, z: number) { const s = Math.sin(lat * DEG); return (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * TILE * 2 ** z; }
function xToLon(x: number, z: number) { return (x / (TILE * 2 ** z)) * 360 - 180; }
function yToLat(y: number, z: number) { const n = Math.PI - (2 * Math.PI * y) / (TILE * 2 ** z); return (180 / Math.PI) * Math.atan(Math.sinh(n)); }

export class DetailMap {
  readonly canvas = document.createElement('canvas');
  private tiles = new Map<string, HTMLImageElement>();
  lat = 0; lon = 0;
  private zoom = 14;
  onMove: (lat: number, lon: number) => void = () => {};
  private drag: { x: number; y: number } | null = null;
  private dirty = true;

  constructor(private size = 300, private mile = 1609.344) {
    const c = this.canvas;
    c.width = c.height = size * Math.min(2, devicePixelRatio || 1);
    c.style.width = c.style.height = `${size}px`;
    c.className = 'dmap';
    c.addEventListener('pointerdown', (e) => { this.drag = { x: e.clientX, y: e.clientY }; c.setPointerCapture(e.pointerId); e.stopPropagation(); });
    c.addEventListener('pointermove', (e) => {
      if (!this.drag) return;
      const dx = e.clientX - this.drag.x, dy = e.clientY - this.drag.y;
      this.drag = { x: e.clientX, y: e.clientY };
      this.slide(-dx, -dy);
    });
    c.addEventListener('pointerup', () => { this.drag = null; });
    c.dataset.nav = 'grab';
    c.addEventListener('wheel', (e) => e.stopPropagation());
  }
  private scale = 1;
  /** move the square over the map, in css pixels of it */
  slide(x: number, y: number) {
    const k = this.canvas.width / this.size / this.scale;
    this.lon = xToLon(lonToX(this.lon, this.zoom) + x * k, this.zoom); this.lat = yToLat(latToY(this.lat, this.zoom) + y * k, this.zoom);
    this.dirty = true;
    this.onMove(this.lat, this.lon);
  }

  set(lat: number, lon: number) {
    this.lat = lat; this.lon = lon;
    // fit the mile into ~55% of the map
    const mpp0 = 156543.03 * Math.cos(lat * DEG);
    const want = this.mile / (this.canvas.width * 0.55);
    this.zoom = Math.max(1, Math.min(17, Math.floor(Math.log2(mpp0 / want))));
    this.scale = (mpp0 / 2 ** this.zoom) / want;
    this.dirty = true;
  }

  private tile(x: number, y: number, z: number) {
    const n = 2 ** z;
    x = ((x % n) + n) % n;
    if (y < 0 || y >= n) return null;
    const key = `${z}/${x}/${y}`;
    let im = this.tiles.get(key);
    if (!im) {
      im = new Image();
      im.onload = () => { this.dirty = true; };
      im.src = `https://tile.openstreetmap.org/${key}.png`;
      this.tiles.set(key, im);
      if (this.tiles.size > 200) this.tiles.delete(this.tiles.keys().next().value!);
    }
    return im.complete && im.naturalWidth ? im : null;
  }

  draw() {
    if (!this.dirty) return;
    this.dirty = false;
    const c = this.canvas, g = c.getContext('2d')!, W = c.width, z = this.zoom, s = this.scale;
    g.fillStyle = '#d8d0e8'; g.fillRect(0, 0, W, W);
    const cx = lonToX(this.lon, z), cy = latToY(this.lat, z);
    const half = W / 2 / s;
    const tx0 = Math.floor((cx - half) / TILE), tx1 = Math.floor((cx + half) / TILE);
    const ty0 = Math.floor((cy - half) / TILE), ty1 = Math.floor((cy + half) / TILE);
    for (let ty = ty0; ty <= ty1; ty++) for (let tx = tx0; tx <= tx1; tx++) {
      const im = this.tile(tx, ty, z);
      if (!im) continue;
      g.drawImage(im, (tx * TILE - cx) * s + W / 2, (ty * TILE - cy) * s + W / 2, TILE * s + 0.5, TILE * s + 0.5);
    }
    // tint toward the game's palette, then the square
    g.fillStyle = 'rgba(122,44,255,0.12)'; g.fillRect(0, 0, W, W);
    const mpp = (156543.03 * Math.cos(this.lat * DEG)) / 2 ** z / s;
    const side = this.mile / mpp;
    g.fillStyle = 'rgba(20,8,43,0.45)';
    g.fillRect(0, 0, W, (W - side) / 2); g.fillRect(0, (W + side) / 2, W, (W - side) / 2);
    g.fillRect(0, (W - side) / 2, (W - side) / 2, side); g.fillRect((W + side) / 2, (W - side) / 2, (W - side) / 2, side);
    g.strokeStyle = '#ffd400'; g.lineWidth = 4 * (W / this.size);
    g.setLineDash([14, 8]);
    g.strokeRect((W - side) / 2, (W - side) / 2, side, side);
    g.setLineDash([]);
    g.fillStyle = '#ff2e88';
    g.beginPath(); g.arc(W / 2, W / 2, 5 * (W / this.size), 0, Math.PI * 2); g.fill();
  }
}

export const INK = `#${COLORS.ink.toString(16).padStart(6, '0')}`;
