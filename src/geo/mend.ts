import type { MapData, Road, Railway } from './mapdata';
import { lineLength } from './geom';

// OpenStreetMap splits a viaduct or a skywalk into many ways, and the tags don't always agree from
// one to the next: a bridge way, then a short connector tagged layer=1 but not bridge, then another
// bridge; or two pieces that simply don't meet (a few metres apart, or clipped differently). Taken
// literally every piece ramps down to the ground at its ends and the deck goes up and down like a
// rollercoaster, or stops in mid-air. This pass mends the network before heights are worked out:
//   - connectors between decks (layer >= 1, or short and bridged at both ends) become decks too;
//   - dangling deck ends that point at each other across a small gap get a deck between them;
//   - the same for railways (which carry no node ids, so ends meet by distance), and each railway
//     end learns whether it continues on a viaduct (stay up) or meets the ground (ramp down).

export interface MendStats { promoted: number; joined: number; railPromoted: number; railJoined: number }

interface End { x: number; z: number; dx: number; dz: number; at: 0 | 1 }

/** an end of a polyline and the direction pointing out of it */
function endOf(p: number[], at: 0 | 1): End {
  const n = p.length / 2;
  const i = at ? n - 1 : 0, j = at ? Math.max(0, n - 2) : Math.min(n - 1, 1);
  // look back a few metres for a steadier tangent
  let k = j, len = 0;
  while (len < 6 && k > 0 && k < n - 1) { len = Math.hypot(p[k * 2] - p[i * 2], p[k * 2 + 1] - p[i * 2 + 1]); if (len < 6) k += at ? -1 : 1; }
  const dx = p[i * 2] - p[k * 2], dz = p[i * 2 + 1] - p[k * 2 + 1], l = Math.hypot(dx, dz) || 1;
  return { x: p[i * 2], z: p[i * 2 + 1], dx: dx / l, dz: dz / l, at };
}

/** pair up dangling ends that face each other across a gap: greedy, nearest first */
function pairGaps<T>(ends: { e: End; o: T }[], maxGap: number, ok: (a: T, b: T) => boolean) {
  const cands: [number, number, number][] = [];
  for (let i = 0; i < ends.length; i++) for (let j = i + 1; j < ends.length; j++) {
    const a = ends[i], b = ends[j];
    if (a.o === b.o || !ok(a.o, b.o)) continue;
    const gx = b.e.x - a.e.x, gz = b.e.z - a.e.z, d = Math.hypot(gx, gz);
    if (d > maxGap || d < 0.05) continue;
    // both ends must point across the gap (roughly continuing their lines)
    if ((a.e.dx * gx + a.e.dz * gz) / d < 0.55 || -(b.e.dx * gx + b.e.dz * gz) / d < 0.55) continue;
    cands.push([d, i, j]);
  }
  cands.sort((a, b) => a[0] - b[0]);
  const used = new Set<number>(), out: [number, number][] = [];
  for (const [, i, j] of cands) { if (used.has(i) || used.has(j)) continue; used.add(i); used.add(j); out.push([i, j]); }
  return out;
}

export function mendNetwork(md: MapData): MendStats {
  const stats: MendStats = { promoted: 0, joined: 0, railPromoted: 0, railJoined: 0 };
  const edge = md.half - 1;
  const inside = (x: number, z: number) => Math.abs(x) < edge && Math.abs(z) < edge;

  // ---------------------------------------------------------------- roads (ends meet at node ids)
  const at = new Map<number, Road[]>();
  const link = (r: Road) => { for (const n of [r.nodes[0], r.nodes[r.nodes.length - 1]]) if (n) { let l = at.get(n); if (!l) at.set(n, l = []); if (!l.includes(r)) l.push(r); } };
  for (const r of md.roads) link(r);
  // mid-way nodes count too: a connector may join a deck part-way along it
  const mid = new Map<number, Road[]>();
  for (const r of md.roads) for (const n of r.nodes) if (n) { let l = mid.get(n); if (!l) mid.set(n, l = []); if (!l.includes(r)) l.push(r); }
  const bridgedAt = (r: Road, n: number) => !!n && (mid.get(n) ?? []).some((o) => o !== r && o.bridge);
  for (let pass = 0; pass < 4; pass++) {
    let changed = 0;
    for (const r of md.roads) {
      if (r.bridge || r.cls === 'steps') continue;
      const a = r.nodes[0], b = r.nodes[r.nodes.length - 1];
      const ba = bridgedAt(r, a), bb = bridgedAt(r, b);
      if (!ba && !bb) continue;
      const len = lineLength(r.pts);
      // up on the same level as the deck it leads off, or a short link between two decks
      if ((r.layer >= 1 && (ba || bb)) || (ba && bb && len < 45)) { r.bridge = true; changed++; }
    }
    stats.promoted += changed;
    if (!changed) break;
  }
  // dangling deck ends (nothing else at that node, and not cut off by the square's edge)
  const dangling: { e: End; o: { r: Road; node: number } }[] = [];
  for (const r of md.roads) {
    if (!r.bridge || r.pts.length < 4) continue;
    for (const end of [0, 1] as const) {
      const node = end ? r.nodes[r.nodes.length - 1] : r.nodes[0];
      if (!node || (at.get(node) ?? []).length > 1 || (mid.get(node) ?? []).length > 1) continue;
      const e = endOf(r.pts, end);
      if (inside(e.x, e.z)) dangling.push({ e, o: { r, node } });
    }
  }
  let nextId = -1;
  for (const [i, j] of pairGaps(dangling, 25, (a, b) => a.r.car === b.r.car && a.r !== b.r)) {
    const A = dangling[i], B = dangling[j], ra = A.o.r, rb = B.o.r;
    const road: Road = {
      id: nextId--, pts: [A.e.x, A.e.z, B.e.x, B.e.z], nodes: [A.o.node, B.o.node], cls: ra.cls, width: Math.min(ra.width, rb.width),
      lanes: Math.min(ra.lanes, rb.lanes), oneway: 0, bridge: true, layer: Math.max(ra.layer, rb.layer), car: ra.car, foot: ra.foot && rb.foot,
      name: ra.name ?? rb.name, sidewalk: ra.sidewalk && rb.sidewalk,
    };
    md.roads.push(road);
    link(road);
    stats.joined++;
  }

  // ---------------------------------------------------------------- railways (ends meet by distance)
  const rails = md.railways;
  // tracks tagged as on an upper floor are up there where they run through a station
  const stations = md.pois.filter((q) => q.kind === 'station' && (q.sub === 'station' || q.sub === 'halt'));
  for (const rw of rails) {
    if (rw.bridge || !rw.level || lineLength(rw.pts) > 350) continue;
    const p = rw.pts;
    let near = false;
    for (let i = 0; i < p.length && !near; i += 2) near = stations.some((q) => Math.hypot(q.x - p[i], q.z - p[i + 1]) < 200);
    if (near) { rw.bridge = true; rw.layer = Math.max(1, Math.min(2, rw.level - 1)); stats.railPromoted++; }
  }
  const ends: { e: End; o: Railway }[] = [];
  for (const rw of rails) if (rw.pts.length >= 4) for (const end of [0, 1] as const) ends.push({ e: endOf(rw.pts, end), o: rw });
  const touching = (e: End, self: Railway) => ends.filter((f) => f.o !== self && Math.hypot(f.e.x - e.x, f.e.z - e.z) < 1.2).map((f) => f.o);
  // rails also join part-way along another (a branch off a viaduct)
  const nearLine = (x: number, z: number, self: Railway) => rails.filter((o) => {
    if (o === self) return false;
    const p = o.pts;
    for (let i = 0; i < p.length; i += 2) if (Math.hypot(p[i] - x, p[i + 1] - z) < 1.2) return true;
    return false;
  });
  // a viaduct usually carries several tracks side by side: if parallel bridge track runs within a
  // few metres of a point, that point is up on the viaduct too, whatever its own tags say
  const alongside = (x: number, z: number, dx: number, dz: number, self: Railway) => rails.some((o) => {
    if (o === self || !o.bridge) return false;
    const p = o.pts;
    for (let i = 0; i + 3 < p.length; i += 2) {
      const ax = p[i], az = p[i + 1], sx = p[i + 2] - ax, sz = p[i + 3] - az, l2 = sx * sx + sz * sz;
      if (l2 < 1e-6) continue;
      // beside the segment proper, not off past its end
      const t = ((x - ax) * sx + (z - az) * sz) / l2;
      if (t < 0 || t > 1) continue;
      if (Math.hypot(ax + sx * t - x, az + sz * t - z) > 15) continue;
      if (Math.abs(sx * dx + sz * dz) / Math.sqrt(l2) > 0.9) return true;
    }
    return false;
  });
  const midOf = (p: number[]) => {
    const L = lineLength(p); let acc = 0;
    for (let i = 0; i + 3 < p.length; i += 2) {
      const l = Math.hypot(p[i + 2] - p[i], p[i + 3] - p[i + 1]);
      if (acc + l >= L / 2 && l > 0) { const t = (L / 2 - acc) / l; return { x: p[i] + (p[i + 2] - p[i]) * t, z: p[i + 1] + (p[i + 3] - p[i + 1]) * t, dx: (p[i + 2] - p[i]) / l, dz: (p[i + 3] - p[i + 1]) / l }; }
      acc += l;
    }
    return null;
  };
  for (let pass = 0; pass < 4; pass++) {
    let changed = 0;
    for (const rw of rails) {
      if (rw.bridge || rw.pts.length < 4 || rw.tunnel) continue;
      // a short piece between viaduct pieces, with viaduct track running beside it all the way
      const m = midOf(rw.pts), len = lineLength(rw.pts);
      if (m && len < 150) {
        const a = endOf(rw.pts, 0), b = endOf(rw.pts, 1);
        const touchA = [...touching(a, rw), ...nearLine(a.x, a.z, rw)].some((o) => o.bridge), touchB = [...touching(b, rw), ...nearLine(b.x, b.z, rw)].some((o) => o.bridge);
        if ((touchA || touchB) && alongside(m.x, m.z, m.dx, m.dz, rw) && alongside(a.x, a.z, a.dx, a.dz, rw) && alongside(b.x, b.z, b.dx, b.dz, rw)) {
          rw.bridge = true; rw.layer = Math.max(rw.layer, 1); changed++; continue;
        }
      }
      const a = endOf(rw.pts, 0), b = endOf(rw.pts, 1);
      const ba = [...touching(a, rw), ...nearLine(a.x, a.z, rw)].some((o) => o.bridge), bb = [...touching(b, rw), ...nearLine(b.x, b.z, rw)].some((o) => o.bridge);
      if (!ba && !bb) continue;
      // the same named line up on a viaduct at both ends is on that viaduct in between too
      const named = (e: End) => !!rw.name && [...touching(e, rw), ...nearLine(e.x, e.z, rw)].some((o) => o.bridge && o.name === rw.name);
      const span = lineLength(rw.pts);
      if ((rw.layer >= 1 && (ba || bb)) || (ba && bb && span < 80) || (ba && bb && span < 400 && named(a) && named(b))) { rw.bridge = true; rw.layer = Math.max(1, rw.layer); changed++; }
    }
    stats.railPromoted += changed;
    if (!changed) break;
  }
  const loose = ends.filter((f) => inside(f.e.x, f.e.z) && touching(f.e, f.o).length === 0 && nearLine(f.e.x, f.e.z, f.o).length === 0);
  for (const [i, j] of pairGaps(loose, 30, () => true)) {
    const A = loose[i], B = loose[j];
    const rw: Railway = { pts: [A.e.x, A.e.z, B.e.x, B.e.z], bridge: A.o.bridge && B.o.bridge, layer: Math.max(A.o.layer, B.o.layer), tunnel: false, kind: A.o.kind };
    rails.push(rw);
    ends.push({ e: endOf(rw.pts, 0), o: rw }, { e: endOf(rw.pts, 1), o: rw });
    stats.railJoined++;
  }
  // which bridge ends carry on up (another viaduct, or the square's edge) and which come down
  for (const rw of rails) {
    if (!rw.bridge) continue;
    const up = (end: 0 | 1) => {
      const e = endOf(rw.pts, end);
      if (!inside(e.x, e.z)) return true;
      const others = [...touching(e, rw), ...nearLine(e.x, e.z, rw)];
      if (others.some((o) => o.bridge)) return true;
      // the viaduct carries on just beyond this end, alongside
      if (alongside(e.x + e.dx * 6, e.z + e.dz * 6, e.dx, e.dz, rw)) return true;
      return false;
    };
    rw.upA = up(0); rw.upB = up(1);
  }
  return stats;
}
