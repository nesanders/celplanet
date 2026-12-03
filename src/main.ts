import * as THREE from 'three';
import { parseOsm } from './geo/mapdata';
import { fetchTerrain } from './geo/elevation';
import { buildCity } from './world/city';
import { makeSky, DAYSKY } from './render/sky';
import { Post } from './render/post';
import { HALF } from './config';

const q = new URLSearchParams(location.search);
const lat = parseFloat(q.get('lat') ?? '35.6595'), lon = parseFloat(q.get('lon') ?? '139.7005');
const renderer = new THREE.WebGLRenderer({ antialias: false });
renderer.setSize(innerWidth, innerHeight);
document.body.appendChild(renderer.domElement);
const scene = new THREE.Scene();
const cam = new THREE.PerspectiveCamera(60, innerWidth / innerHeight, 0.5, 3000);
(async () => {
  const t0 = performance.now();
  const osm = await (await fetch(q.get('osm')!)).json();
  const md = parseOsm(osm, lat, lon, HALF);
  console.log('parsed', md.buildings.length, md.roads.length, performance.now() - t0);
  const { Proj } = await import('./geo/project');
  const terrain = await fetchTerrain(new Proj(lat, lon), HALF + 40, 4, (m) => console.log(m));
  console.log('terrain', terrain.ok, terrain.base, performance.now() - t0);
  const city = await buildCity(md, terrain, { detail: 1, texSize: 4096, sunDir: DAYSKY.sunDir }, (p, m) => console.log(p, m));
  console.log('city', JSON.stringify(city.stats), performance.now() - t0);
  scene.add(city.group);
  scene.add(makeSky(DAYSKY));
  scene.add(new THREE.HemisphereLight(0xffffff, 0x8070a0, 1.6));
  const sun = new THREE.DirectionalLight(0xffffff, 1.8); sun.position.copy(DAYSKY.sunDir).multiplyScalar(100); scene.add(sun);
  scene.fog = new THREE.Fog(DAYSKY.fog, 200, 1400);
  const post = new Post(renderer); post.setSize();
  const view = q.get('view') ?? 'top';
  const s = city.spawn;
  if (view === 'top') { cam.position.set(0, 1300, 700); cam.lookAt(0, 0, 0); scene.fog = null; }
  else if (view === 'spawn') { cam.position.set(s.x - 12, s.y + 6, s.z + 12); cam.lookAt(s.x, s.y + 1, s.z); }
  else { const [x, y, z, lx, ly, lz] = view.split(',').map(Number); cam.position.set(x, y, z); cam.lookAt(lx, ly, lz); }
  for (const n of (q.get('hide') ?? '').split(',').filter(Boolean)) { const o = scene.getObjectByName(n); if (o) o.visible = false; else city.group.children.forEach((c, i) => { if (String(i) === n) c.visible = false; }); }
  console.log(city.group.children.map((c, i) => i + ':' + c.name + ':' + c.type).join(' '));
  if (q.get('play')) {
    const { Session } = await import('./game/session');
    const { CREW } = await import('./game/crew');
    const ses = new Session(city, CREW[+(q.get('who') ?? 0)], innerWidth / innerHeight, null);
    scene.add(ses.group);
    const { DensityMap } = await import('./sim/density');
    const { Traffic } = await import('./sim/traffic');
    const { Crowd } = await import('./sim/crowd');
    const dens = new DensityMap(city.md, city.buildings.infos);
    const tr = new Traffic(city.md, city.world, city.el, dens);
    const cr = new Crowd(city.md, city.world, city.el, dens);
    ses.actors.push(tr, cr); scene.add(tr.group, cr.group);
    console.log('lanes', tr.lanes.length, 'walks', cr.walks.length, 'urban', dens.urban.toFixed(2), 'left', tr.left);
    (window as any).ses = ses; (window as any).tr = tr; (window as any).cr = cr;
    const secs = +(q.get('play') ?? 3);
    if (q.get('px')) { ses.player.placeNear(ses, +q.get('px')!, +q.get('pz')!, city.world.terrainAt(+q.get('px')!, +q.get('pz')!) + 1); ses.camera.snapBehind(ses.player); }
    const blank = () => ({ jump: false, shoot: false, pass: false, boost: false, trick: false, pause: false, confirm: false, back: false, camReset: false, track: false });
    const log: string[] = [];
    for (let i = 0; i < secs * 60; i++) {
      const t = i / 60;
      const still = !!q.get('still'); const f = { moveX: still ? 0 : Math.sin(t * 0.7) * 0.4, moveY: still ? 0 : 1, camX: 0, camY: 0, down: blank(), pressed: blank(), released: blank() };
      f.down.boost = t > 1;
      if (i % 90 === 45) { f.pressed.jump = true; f.down.jump = true; }
      if (i % 90 === 60) f.pressed.trick = true;
      ses.update(1 / 60, f);
      if (i % 30 === 0) log.push(`${t.toFixed(1)} ${ses.player.state} ${ses.player.pos.toArray().map((v) => v.toFixed(1))} v${ses.player.vel.length().toFixed(1)}`);
    }
    console.log(log.join('\n'));
    console.log('cars', tr.activeCount, 'peds', cr.activeCount);
    ses.camera.cam.aspect = innerWidth / innerHeight; ses.camera.cam.updateProjectionMatrix();
    cam.copy(ses.camera.cam);
    if (q.get('car')) {
      const P = ses.player.pos;
      const cs = (tr as any).cars.filter((c: any) => c.active).sort((a: any, b: any) => Math.hypot(a.x - P.x, a.z - P.z) - Math.hypot(b.x - P.x, b.z - P.z));
      const c = cs[+q.get('car')! - 1];
      cam.position.set(c.vx + 7, c.vy + 4.5, c.vz + 7); cam.lookAt(c.vx, c.vy + 0.8, c.vz);
    }
    if (q.get('ov')) { const P = ses.player.pos, h = +q.get('ov')!; cam.position.set(P.x - h * 0.8, P.y + h, P.z + h * 0.8); cam.lookAt(P); }
  }
  if (q.get('nopost')) renderer.render(scene, cam); else post.render(scene, cam, 0);
  (window as unknown as { done: boolean }).done = true;
  (window as unknown as { city: unknown }).city = city;
})().catch((e) => { console.error(e); (window as unknown as { err: string }).err = String(e.stack); });
// debug: hide=name1,name2
(window as unknown as { hideNames: (s: string) => void }).hideNames = () => {};
