import * as THREE from 'three';
import { toon } from '../render/toon';
import { disposeTree } from '../render/dispose';
import { animalModel } from '../sim/fauna';
import { makeBoat, type BoatKind } from '../sim/boatkit';
import { LIVERIES, planeStock, type PlaneKind } from '../sim/planekit';
import { trainModel } from '../sim/trains';
import { CHARACTERS, Local } from '../sim/locals';
import { personParts } from '../sim/meshes';
import { CREWS, crewLook } from '../sim/gangs';
import { KINDS, withBox } from '../sim/boomboxes';
import { CharacterModel, type Look } from '../game/character';
import type { AnimInput } from '../game/anim';
import type { World } from '../world/collision';
import type { Entry } from '../game/guide';

// The field guide's pictures of animals, boats, people and so on: the game's own models, stood in
// front of a camera one at a time, cut out like stickers and kept as small canvases.

export const TW = 200, TH = 140;
const done = new Map<string, HTMLCanvasElement>();
const GLASS = 0x33406e;

const STILL: AnimInput = {
  state: 'skate', speed: 0, push: 0, boost: false, brake: false, lean: 0, velY: 0, grounded: true, shootCharge: -1, hasBall: false,
  spinning: false, vert: false, grab: 'mute', grindStyle: 'frontside', grindSide: 1, dunkName: '', dunkU: 1, hangT: 0, lookYaw: 0, spin: 0, flip: 0,
} as AnimInput;

/** something painted by instance (boats, planes, trains), on its own */
function painted(geo: THREE.BufferGeometry, colour: number, mat = toon(0xffffff, { vertexColors: true, detail: false, paintMask: true, bands: 3 })) {
  const m = new THREE.InstancedMesh(geo, mat, 1);
  m.setMatrixAt(0, new THREE.Matrix4()); m.setColorAt(0, new THREE.Color(colour));
  return m;
}

/** people by name, rather than kinds of thing: how they look, by id */
const people = new Map<string, Look>();
/** somebody's picture, as an entry to ask `thumb` for */
export const sitter = (id: string, look: Look): Entry => { people.set(id, look); return { id: `mate:${id}`, cat: 'crew', key: `@${id}`, name: '', clue: '' }; };

/** the thing itself, and which way round it looks best (radians) */
function build(e: Entry): [THREE.Object3D, number] | null {
  const g = new THREE.Group(), glass = () => toon(GLASS, { detail: false });
  switch (e.cat) {
    case 'animal': return [animalModel(e.key), 0.95];
    case 'boat': {
      const s = makeBoat(e.key as BoatKind);
      g.add(painted(s.body, s.liveries[0]));
      if (s.glass) g.add(new THREE.Mesh(s.glass, glass()));
      if (s.work) { const w = painted(s.work.geo, s.liveries[0]); w.position.set(...s.work.at); g.add(w); }
      return [g, 0.85];
    }
    case 'plane': {
      const s = planeStock(e.key as PlaneKind), c = LIVERIES[e.name.length % LIVERIES.length];
      g.add(painted(s.body.clone(), c), new THREE.Mesh(s.glass.clone(), glass()), painted(s.gear.clone(), c));
      for (const at of s.prop?.at ?? []) { const p = painted(s.prop!.geo.clone(), c); p.position.set(...at); g.add(p); }
      return [g, 0.8];
    }
    case 'train': {
      const s = trainModel(e.key);
      g.add(painted(s.body, s.colour));
      if (s.glass) g.add(new THREE.Mesh(s.glass, glass()));
      return [g, 0.75];
    }
    case 'folk': {
      const def = CHARACTERS.find((c) => c.id === e.key);
      if (!def) return null;
      // (anywhere flat will do)
      const flat = { groundAt: () => 0, terrainAt: () => 0, waterAt: () => NaN, terrain: { at: () => 0 }, half: 800, inside: () => true, allRails: [], rooms: [] } as unknown as World;
      let r = 0.37; const l = new Local(def, { kind: def.where[0], x: 0, y: 0, z: 0, yaw: 0, route: [-4, 0, 4, 0], top: 14, sport: 'soccer', kit: [0xff3d2e, 0xfffbe8] }, personParts(), flat, () => (r = (r * 7.31 + 0.17) % 1));
      l.g.updateMatrixWorld(true);
      return [l.g, 0.35 - l.yaw];
    }
    case 'crew': {
      const c = CREWS.find((q) => q.name === e.key), who = e.key[0] === '@' ? people.get(e.key.slice(1)) : undefined;
      if (!c && !who) return null;
      const m = new CharacterModel(who ?? crewLook(c!));
      for (let i = 0; i < 30; i++) m.update(1 / 30, STILL);
      return [m.root, 0.45];
    }
    case 'radio': {
      const k = KINDS.find((q) => q.id === e.key);
      if (!k) return null;
      const { model } = withBox(k, { skin: 0xd9a273, hair: 0x3a2414, jacket: 0xffffff, jacketAlt: 0, pants: 0, skate: 0, wheel: 0, hairStyle: 'buzz', headphones: false, goggles: false, number: 7, eyes: 0x3a2414, brow: 0, mouth: 'grin', build: 1, onFoot: !k.skates, ...k.look } as Look);
      for (let i = 0; i < 30; i++) model.update(1 / 30, STILL);
      return [model.root, 0.45];
    }
    default: return null;
  }
}

/** the parts of it that count for how it's framed: not the shadows, nor a balloon seller's whole sky */
function box(o: THREE.Object3D) {
  const b = new THREE.Box3(), q = new THREE.Box3();
  o.traverseVisible((m) => {
    const mesh = m as THREE.Mesh;
    if (!mesh.isMesh || (mesh.material as THREE.Material).transparent) return;
    const inst = mesh as unknown as THREE.InstancedMesh;
    if (inst.isInstancedMesh) { inst.computeBoundingBox(); q.copy(inst.boundingBox!); } else { mesh.geometry.computeBoundingBox(); q.copy(mesh.geometry.boundingBox!); }
    b.union(q.applyMatrix4(mesh.matrixWorld));
  });
  return b;
}

let rt: THREE.WebGLRenderTarget | null = null, px: Uint8Array | null = null;
const SS = 2;
/** linear light to the screen's */
const TO = new Uint8Array(256).map((_, i) => { const c = i / 255; return Math.round(255 * (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055)); });

/** its picture (made now if there isn't one yet), or null if it isn't the sort that poses */
export function thumb(renderer: THREE.WebGLRenderer, e: Entry): HTMLCanvasElement | null {
  const had = done.get(e.id);
  if (had) return had;
  let made: [THREE.Object3D, number] | null = null;
  try { made = build(e); } catch (err) { console.warn('no picture of', e.id, err); }
  if (!made) return null;
  const [obj, yaw] = made, scene = new THREE.Scene(), turn = new THREE.Group(), W = TW * SS, H = TH * SS;
  turn.rotation.y = yaw; turn.add(obj); scene.add(turn);
  scene.add(new THREE.HemisphereLight(0xe4e8ff, 0x8a78c0, 1.9));
  const sun = new THREE.DirectionalLight(0xfff4e2, 2); sun.position.set(3, 6, 5); scene.add(sun);
  scene.updateMatrixWorld(true);
  const b = box(turn), c = b.getCenter(new THREE.Vector3()), s = b.getSize(new THREE.Vector3());
  const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.01, 1000), R = Math.max(s.length(), 0.1), tilt = 0.24;
  cam.position.set(c.x, c.y + Math.sin(tilt) * R * 2, c.z + Math.cos(tilt) * R * 2); cam.lookAt(c);
  // (as big as fits)
  const hh = Math.max(s.y * Math.cos(tilt) + s.z * Math.sin(tilt), (s.x * TH) / TW) * 0.56;
  cam.top = hh; cam.bottom = -hh; cam.right = (hh * TW) / TH; cam.left = -cam.right; cam.far = R * 5; cam.updateProjectionMatrix();
  rt ??= new THREE.WebGLRenderTarget(W, H, { samples: 0 }); px ??= new Uint8Array(W * H * 4);
  const was = renderer.getRenderTarget(), col = renderer.getClearColor(new THREE.Color()), al = renderer.getClearAlpha();
  renderer.setRenderTarget(rt); renderer.setClearColor(0, 0); renderer.clear(); renderer.render(scene, cam);
  renderer.readRenderTargetPixels(rt, 0, 0, W, H, px);
  renderer.setRenderTarget(was); renderer.setClearColor(col, al);
  if (e.cat === 'folk' || e.cat === 'crew' || e.cat === 'radio' || e.cat === 'boat' || e.cat === 'plane' || e.cat === 'train' || e.cat === 'animal') disposeTree(turn);
  const raw = document.createElement('canvas'); raw.width = W; raw.height = H;
  const g = raw.getContext('2d')!, im = g.createImageData(W, H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = (y * W + x) * 4, j = ((H - 1 - y) * W + x) * 4; for (let k = 0; k < 3; k++) im.data[i + k] = TO[px[j + k]]; im.data[i + 3] = px[j + 3] > 100 ? 255 : 0; }
  g.putImageData(im, 0, 0);
  // an ink line all round
  const ink = document.createElement('canvas'); ink.width = W; ink.height = H;
  const q = ink.getContext('2d')!; q.drawImage(raw, 0, 0); q.globalCompositeOperation = 'source-in'; q.fillStyle = '#14082b'; q.fillRect(0, 0, W, H);
  const out = document.createElement('canvas'); out.width = TW; out.height = TH;
  const o = out.getContext('2d')!; o.imageSmoothingQuality = 'high';
  for (let a = 0; a < 12; a++) o.drawImage(ink, Math.cos(a / 12 * 6.283) * 1.7, Math.sin(a / 12 * 6.283) * 1.7, TW, TH);
  o.drawImage(raw, 0, 0, TW, TH);
  done.set(e.id, out);
  return out;
}
/** (the next time it's wanted it's made again: a page that's closed needn't keep the GPU's part) */
export function restThumbs() { rt?.dispose(); rt = null; px = null; }
