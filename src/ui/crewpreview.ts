import * as THREE from 'three';
import { CharacterModel, type Look } from '../game/character';
import { Booster } from '../game/booster';
import type { AnimInput } from '../game/anim';
import { DEFAULT_STYLE, type TrickStyle, type AirPose } from '../game/tricks';
import { toon } from '../render/toon';
import { blobShadowMaterial } from '../render/fx';
import { disposeTree } from '../render/dispose';

// The crew picker's live preview: the chosen skater rolling on a little turntable of street,
// pushing, carving, and popping a grab every few seconds. Its own small canvas and renderer, so
// it sits inside the HTML panel and only draws while the globe screen is up.

const GRABS: AirPose[] = ['mute', 'indy', 'stalefish', 'japan', 'tail', 'superman', 'spread'];

export class CrewPreview {
  readonly canvas: HTMLCanvasElement;
  private renderer: THREE.WebGLRenderer | null = null;
  private scene = new THREE.Scene();
  private cam = new THREE.PerspectiveCamera(32, 1, 0.1, 50);
  private model: CharacterModel | null = null;
  private booster = new Booster();
  private stage = new THREE.Group();
  private lane: THREE.CanvasTexture;
  private t = 0;
  private air = -1;
  private grab = 0;
  private anim: AnimInput = {
    state: 'skate', speed: 9, push: 0, boost: false, brake: false, lean: 0, velY: 0, grounded: true, shootCharge: -1, hasBall: false,
    spinning: false, vert: false, grab: 'mute', grindStyle: 'frontside', grindSide: 1, dunkName: '', dunkU: 1, hangT: 0, lookYaw: 0, spin: 0, flip: 0,
  } as AnimInput;

  constructor(private w = 220, private h = 230) {
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'crewview';
    this.canvas.width = w; this.canvas.height = h;
    this.cam.position.set(2.6, 1.9, 4.8);
    this.cam.lookAt(0, 1.18, 0);
    this.cam.aspect = w / h; this.cam.updateProjectionMatrix();
    this.scene.add(new THREE.HemisphereLight(0xdce2ff, 0x7a68b0, 1.7));
    const sun = new THREE.DirectionalLight(0xfff4e2, 1.9);
    sun.position.set(3, 6, 4);
    this.scene.add(sun);
    // a disc of street with a scrolling centre line, so the skater reads as rolling
    const c = document.createElement('canvas');
    c.width = 64; c.height = 256;
    const g = c.getContext('2d')!;
    g.fillStyle = '#4a3e78'; g.fillRect(0, 0, 64, 256);
    g.fillStyle = '#ffd400';
    for (let y = 0; y < 256; y += 64) g.fillRect(26, y, 12, 34);
    this.lane = new THREE.CanvasTexture(c);
    this.lane.wrapS = this.lane.wrapT = THREE.RepeatWrapping;
    this.lane.colorSpace = THREE.SRGBColorSpace;
    this.lane.repeat.set(1, 2);
    const disc = new THREE.Mesh(new THREE.CylinderGeometry(1.7, 1.7, 0.18, 40), toon(0xffffff, { map: this.lane, detail: false }));
    disc.position.y = -0.09;
    const rim = new THREE.Mesh(new THREE.TorusGeometry(1.7, 0.06, 6, 48), toon(0xff2e88, { emissive: 0xff2e88, emissiveIntensity: 0.4 }));
    rim.rotation.x = Math.PI / 2;
    const shadow = new THREE.Mesh(new THREE.CircleGeometry(0.42, 24), blobShadowMaterial(0.55));
    shadow.rotation.x = -Math.PI / 2; shadow.position.y = 0.005;
    this.stage.add(disc, rim, shadow);
    this.scene.add(this.stage);
  }

  /** show this crew member */
  set(look: Look, style?: TrickStyle) {
    this.booster.detach();
    if (this.model) { this.stage.remove(this.model.root); disposeTree(this.model.root); }
    this.model = new CharacterModel(look);
    this.model.animator.style = style ?? DEFAULT_STYLE;
    this.booster.attach(this.model);
    this.stage.add(this.model.root);
    this.air = -1; this.t = 0;
    // (the last one may have been in mid-air)
    this.anim.state = 'skate'; this.anim.grounded = true; this.anim.velY = 0;
  }

  private ensureRenderer() {
    if (this.renderer) return this.renderer;
    try {
      this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, alpha: true, antialias: true });
      this.renderer.setPixelRatio(Math.min(2, devicePixelRatio || 1));
      this.renderer.setSize(this.w, this.h, false);
      this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    } catch { this.renderer = null; }
    return this.renderer;
  }

  update(dt: number) {
    const m = this.model, r = this.ensureRenderer();
    if (!m || !r) return;
    dt = Math.min(dt, 0.05);
    this.t += dt;
    const a = this.anim;
    // a jump with a grab every few seconds, else push and carve
    if (this.air < 0 && this.t > 4) {
      this.air = 0; this.t = 0;
      this.grab = (this.grab + 1) % GRABS.length;
      a.grab = GRABS[this.grab];
      m.animator.trigger('jump');
    }
    if (this.air >= 0) {
      this.air += dt;
      const V = 3.4, T = (2 * V) / 9, y = Math.max(0, V * this.air - 0.5 * 9 * this.air * this.air);
      a.state = this.air > 0.08 ? 'air' : 'skate';
      a.grounded = this.air <= 0.08;
      a.velY = V - 9 * this.air;
      m.root.position.y = y;
      if (this.air >= T) { this.air = -1; m.root.position.y = 0; a.state = 'skate'; a.grounded = true; a.velY = 0; m.animator.trigger('land', 2); }
    } else {
      a.push = Math.max(0, Math.sin(this.t * 2.6)) > 0.55 ? 1 : 0.3;
      a.lean = Math.sin(this.t * 0.9) * 0.45;
    }
    a.speed = 9;
    // and a burst of the thrusters before each jump
    a.boost = this.air < 0 && this.t > 1.9 && this.t < 3.6;
    this.booster.update(dt, a.boost);
    if (this.booster.lit) m.animator.trigger('ignite');
    m.update(dt, a);
    // the street scrolls under the skater; the whole stage turns slowly
    this.lane.offset.y -= dt * (a.boost ? 3.2 : 1.6);
    this.stage.rotation.y = -0.6 + Math.sin(performance.now() / 4000) * 0.5;
    r.render(this.scene, this.cam);
  }
}
