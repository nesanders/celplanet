import * as THREE from 'three';
import type { Actor, Session } from '../game/session';
import type { Babble, Mood, Speaker, VoiceName } from '../audio/babble';
import type { Crowd, Ped } from './crowd';
import { clamp } from '../core/math';

// Who talks, and when. People near you at a table, in a queue or over a chessboard have a few words
// with each other, take turns, and leave it there a while; somebody on a soapbox goes on and on; the
// ones you nearly run over squeak, and grumble once they're up. One conversation at a time, only
// close by, and the longer you hang about the longer the gaps: it should never turn into a racket.

/** how near a conversation has to be for you to catch it (m) */
const EAR = 11, SOAPBOX = 28;
/** the ones with their mind on something else */
const QUIET = new Set(['taichi', 'yogi', 'swimmer', 'drummer', 'dancer', 'bboy', 'capo', 'clap', 'lounger']);
const OPENERS: Mood[] = ['tell', 'tell', 'ask', 'ask', 'hey'];
const ANSWERS: Record<string, Mood[]> = {
  tell: ['reply', 'reply', 'laugh', 'ask', 'hmm', 'tell'], ask: ['reply', 'tell', 'hmm', 'reply'], hey: ['hey', 'reply', 'tell'], reply: ['tell', 'laugh', 'ask', 'reply'],
  cheer: ['cheer'], laugh: ['laugh', 'tell', 'reply'], hmm: ['tell', 'grumble', 'ask'],
};
const _v = new THREE.Vector3();

type Kind = 'kid' | 'elder' | 'orator' | 'wired' | 'any';
/** somebody's voice: the same one every time for the same person */
export function voiceFor(who: number, kind: Kind = 'any'): VoiceName {
  const h = ((Math.imul(who + 1, 0x9e3779b1) ^ 0x5bd1e995) >>> 8 & 1023) / 1024;
  if (kind === 'kid') return 'sprout';
  if (kind === 'orator') return h < 0.6 ? 'boffin' : 'gravel';
  if (kind === 'elder') return h < 0.45 ? 'boffin' : h < 0.75 ? 'gravel' : 'mumble';
  if (kind === 'wired' && h < 0.7) return 'wired';
  return h < 0.4 ? 'chatty' : h < 0.62 ? 'mumble' : h < 0.8 ? 'gravel' : h < 0.94 ? 'boffin' : 'sprout';
}

/** a new somebody, voice and all */
export const voiced = (who: number, kind?: Kind) => ({ voice: voiceFor(who, kind), who });

export class Chatter implements Actor {
  private tick = 0; private t = 0;
  /** till the next conversation, and how much you've heard lately */
  private rest = 2; private heard = 0;
  private talk: { who: Ped[]; turn: number; left: number; last: Mood; wait: number } | null = null;
  private yelpT = 0; private cheerT = 0; private heyT = 0;
  private later: { p: Ped; mood: Mood; at: number }[] = [];
  private spoke = new WeakMap<object, number>();
  /** something else has the floor (a piece being painted to the beat, a boom box) */
  hush: () => boolean = () => false;

  constructor(private bab: Babble, private crowd: Crowd) {
    crowd.onStartle = (p, down) => this.startle(p, down);
  }

  dispose() { this.bab.quiet(); this.crowd.onStartle = null; this.later.length = 0; this.talk = null; }

  /** somebody speaks to you: a wave, a sale, a favour */
  say(by: Speaker, mood: Mood, reach = 16) {
    const d = this.bab.say(by, mood, { reach, push: true });
    if (d) { this.bab.listen(d); this.talk = null; this.rest = Math.max(this.rest, d + 2.5); }
    return d;
  }
  /** a hello in passing (not from everyone, or all at once) */
  hey(by: Speaker, chance = 0.7) {
    if (this.heyT > 0 || Math.random() > chance || this.hush()) return;
    if (this.say(by, Math.random() < 0.8 ? 'hey' : 'cheer')) this.heyT = 5;
  }

  /** out of your way, just in time; a word about it once they're on their feet */
  private startle(p: Ped, down: boolean) {
    if (this.yelpT <= 0 && this.bab.say(p, 'yelp', { reach: 20, push: true })) { this.yelpT = 2.5; this.talk = null; }
    if (this.later.length < 2 && Math.random() < 0.4) this.later.push({ p, mood: Math.random() < 0.85 ? 'grumble' : 'ask', at: this.t + (down ? 2.6 : 1.4) });
  }

  /** you pulled something off: somebody who saw it says so */
  witness(at: THREE.Vector3) {
    if (this.cheerT > 0) return;
    const c = this.crowd.peds.filter((p) => p.active && p.cheerT > 0 && Math.hypot(p.x - at.x, p.z - at.z) < 18);
    if (!c.length || Math.random() < 0.35) return;
    this.cheerT = 9;
    this.later.push({ p: c[Math.floor(Math.random() * c.length)], mood: 'cheer', at: this.t + 0.35 });
  }

  update(dt: number, ses: Session) {
    const cam = ses.camera.cam, P = ses.player.pos;
    this.t += dt; this.rest -= dt; this.yelpT -= dt; this.cheerT -= dt; this.heyT -= dt;
    this.heard = Math.max(0, this.heard - dt / 25);
    this.bab.update((s) => {
      _v.set(s.x, s.y + 1.5, s.z);
      const d = _v.distanceTo(P);
      _v.applyMatrix4(cam.matrixWorldInverse);
      // (somebody right in front of you is in the middle, however near)
      return { d, side: clamp(_v.x / Math.max(5, Math.abs(_v.z)), -1, 1) };
    });
    for (let i = this.later.length - 1; i >= 0; i--) {
      const q = this.later[i];
      if (this.t < q.at) continue;
      this.later.splice(i, 1);
      if (q.p.active && Math.hypot(q.p.x - P.x, q.p.z - P.z) < 18) this.bab.say(q.p, q.mood, { reach: 20 });
    }
    if (this.talk) { this.converse(dt, P); return; }
    this.tick -= dt;
    if (this.tick > 0) return;
    this.tick = 0.3;
    if (this.rest > 0 || this.bab.busy() || this.hush() || !this.bab.on) return;
    this.start(ses);
  }

  /** the next turn, once the last one's done and there's been a breath */
  private converse(dt: number, P: THREE.Vector3) {
    const k = this.talk!;
    k.wait -= dt;
    if (k.wait > 0) return;
    const by = k.who[k.turn % k.who.length];
    if (k.left <= 0 || k.who.some((p) => !this.able(p)) || Math.hypot(by.x - P.x, by.z - P.z) > EAR + 7 || this.hush()) { this.over(); return; }
    const mood = k.turn ? pick(ANSWERS[k.last] ?? ANSWERS.reply) : k.last;
    const d = this.bab.say(by, mood);
    if (!d) { this.over(); return; }
    this.spoke.set(by, this.t);
    k.turn++; k.left--; k.last = mood;
    // sometimes they don't wait for the other one to finish
    k.wait = d + (Math.random() < 0.2 ? -0.15 : 0.15 + Math.random() * 0.55);
  }
  private over() {
    this.talk = null;
    this.heard = Math.min(6, this.heard + 1);
    this.rest = (3.5 + Math.random() * 5) * (1 + this.heard * 0.35);
  }

  private able(p: Ped) { return p.active && p.duck <= 0 && (p.state === 'gather' || p.state === 'idle' || p.state === 'walk'); }

  /** somebody near enough to overhear */
  private start(ses: Session) {
    const P = ses.player.pos, room = ses.world.roomAt(P.x, P.y + 0.5, P.z);
    let near: Ped | null = null, best = 1e9;
    const by: Ped[] = [];
    for (const p of this.crowd.peds) {
      if (!this.able(p) || (p.role && QUIET.has(p.role))) continue;
      const d = Math.hypot(p.x - P.x, p.z - P.z);
      if (d > (p.role === 'speaker' ? SOAPBOX - 6 : EAR) || Math.abs(p.y - P.y) > 2.6) continue;
      // walls: you hear the room you're in, or the street
      if ((p.gs?.g.room ?? null) !== room) continue;
      by.push(p);
      const w = d + (this.t - (this.spoke.get(p) ?? -99) < 25 ? 12 : 0) + Math.random() * 5 + (p.role === 'speaker' ? -8 : p.state === 'walk' ? 5 : 0);
      if (w < best) { best = w; near = p; }
    }
    if (!near) return;
    const a = near;
    if (a.role === 'speaker') {
      const d = this.bab.say(a, 'speech', { reach: SOAPBOX });
      this.heard = Math.min(6, this.heard + 0.35);
      if (d) { this.spoke.set(a, this.t); this.rest = d + 1 + Math.random() * 1.5 + this.heard; }
      return;
    }
    if (a.role === 'marcher' || a.role === 'sign') {
      // one calls, the rest answer
      const rest = by.filter((p) => p !== a && p.gs === a.gs).slice(0, 2);
      if (rest.length) this.talk = { who: [a, ...rest], turn: 0, left: 3 + Math.floor(Math.random() * 4), last: 'cheer', wait: 0 }; else this.rest = 2;
      return;
    }
    // whoever they're with
    const mate = by.filter((p) => p !== a && p.gs === a.gs && Math.hypot(p.x - a.x, p.z - a.z) < (a.gs ? 3.4 : 2.2)).sort((p, q) => Math.hypot(p.x - a.x, p.z - a.z) - Math.hypot(q.x - a.x, q.z - a.z))[0];
    if (mate) { this.talk = { who: [a, mate], turn: 0, left: 2 + Math.floor(Math.random() * 4), last: pick(OPENERS), wait: 0 }; return; }
    // on their own: a word to you, if you're close and not tearing past
    const d = Math.hypot(a.x - P.x, a.z - P.z), v = Math.hypot(ses.player.vel.x, ses.player.vel.z), selling = a.role === 'vendor' || a.role === 'clerk';
    if (d < (selling ? 7 : 4.5) && v < (selling ? 9 : 6) && Math.random() < (selling ? 0.7 : 0.25)) {
      const len = this.bab.say(a, selling ? pick<Mood>(['hey', 'ask', 'tell']) : pick<Mood>(['hey', 'hey', 'hmm']));
      if (len) { this.spoke.set(a, this.t); this.heard = Math.min(6, this.heard + 0.5); this.rest = len + 5 + Math.random() * 5; }
    } else this.rest = 0.8;
  }
}
function pick<T>(a: T[]): T { return a[Math.floor(Math.random() * a.length)]; }
