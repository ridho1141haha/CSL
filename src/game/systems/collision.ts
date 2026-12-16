// ============================================================================
// collision.ts — character-vs-character personal space (v0.16.0)
//
// User: "kasih batas/collision setiap karakter supaya tidak bisa
// gabung/menumpuk". Every figure except the player is a kinematic visual
// body (no physics collider), so the player used to walk straight through
// NPCs, ambient students and the combat enemy. This module keeps characters
// out of each other's personal space:
//
//   - resolveOverlaps()  — push a mover out of overlapping circles (XZ plane)
//   - stripIntoVelocity()— slide along a body instead of ploughing into it
//
// Pure math, no three/rapier imports — unit-testable in node.
// ============================================================================

export type XZ = { x: number; z: number };

/**
 * Personal-space radius per figure. Figures are slim (~0.3 m shoulder), so
 * two bodies stop at 2 × 0.42 = 0.84 m apart — close enough to look natural
 * in conversations, far enough that bodies never visually merge.
 */
export const CHAR_RADIUS = 0.42;

/**
 * Push `mover` out of every circle in `others` (XZ plane). Two relaxation
 * passes handle corner cases (moving between two bodies) without pumping.
 * Returns the corrected position and whether any overlap was resolved.
 */
export function resolveOverlaps(
  mover: XZ,
  others: XZ[],
  minDist = CHAR_RADIUS * 2,
  passes = 2,
): { x: number; z: number; hit: boolean } {
  let { x, z } = mover;
  let hit = false;
  for (let p = 0; p < passes; p++) {
    let moved = false;
    for (const o of others) {
      const dx = x - o.x;
      const dz = z - o.z;
      const d = Math.hypot(dx, dz);
      if (d >= minDist || d < 1e-5) continue;
      const push = (minDist - d) / d;
      x += dx * push;
      z += dz * push;
      moved = true;
    }
    hit = hit || moved;
    if (!moved) break;
  }
  return { x, z, hit };
}

/**
 * Remove the component of velocity (vx, vz) that points from the mover at
 * (mx, mz) toward a body at (ox, oz). The mover slides tangentially around
 * the body instead of pressing into it — same feel as sliding along a wall.
 */
export function stripIntoVelocity(
  vx: number,
  vz: number,
  mx: number,
  mz: number,
  ox: number,
  oz: number,
): { vx: number; vz: number } {
  const dx = ox - mx;
  const dz = oz - mz;
  const d = Math.hypot(dx, dz);
  if (d < 1e-5) return { vx: 0, vz: 0 }; // dead centre: stop, don't pick a side
  const nx = dx / d;
  const nz = dz / d;
  const into = vx * nx + vz * nz;
  if (into <= 0) return { vx, vz }; // already moving away / tangentially
  return { vx: vx - nx * into, vz: vz - nz * into };
}

/**
 * Collect bodies from position registries within a square shortlist radius
 * of (x, z). Collision only ever sees a handful of neighbours, so the per-
 * frame cost stays flat even with the full crowd registered.
 */
export function nearbyBodies(
  registries: Record<string, XZ>[],
  x: number,
  z: number,
  r = 1.4,
): XZ[] {
  const out: XZ[] = [];
  for (const reg of registries) {
    for (const k in reg) {
      const o = reg[k];
      if (Math.abs(o.x - x) <= r && Math.abs(o.z - z) <= r) out.push(o);
    }
  }
  return out;
}

// ============================================================================
// 2D Campus Wall Collision & Door-Aware Steering for Kinematic NPCs
// ============================================================================
export type WallBox = { x: number; z: number; w: number; d: number };

/** Ground-floor campus walls & solid obstacles (XZ AABBs matching CampusWorld). */
export const CAMPUS_WALL_BOXES: WallBox[] = [
  // Main building shell (with doorway gaps at z=28 x=-1.6..1.6, z=4 x=-1..1, z=14 x=-9.5..-8 & x=7.5..10)
  { x: -8.8, z: 28, w: 14.4, d: 0.3 },
  { x: 8.8, z: 28, w: 14.4, d: 0.3 },
  { x: -8.5, z: 4, w: 15, d: 0.3 },
  { x: 8.5, z: 4, w: 15, d: 0.3 },
  { x: -16, z: 16, w: 0.3, d: 24.3 },
  { x: 16, z: 16, w: 0.3, d: 24.3 },
  { x: -9.25, z: 21, w: 13.5, d: 0.25 },
  { x: 9.25, z: 21, w: 13.5, d: 0.25 },
  { x: -2, z: 18.5, w: 0.25, d: 5.25 },
  { x: 2, z: 18.5, w: 0.25, d: 5.25 },
  { x: -12.75, z: 14, w: 6.5, d: 0.25 },
  { x: -0.25, z: 14, w: 15.5, d: 0.25 },
  { x: 13, z: 14, w: 6, d: 0.25 },
  { x: -2, z: 9.7, w: 0.25, d: 8.6 },
  { x: 2, z: 9.7, w: 0.25, d: 8.6 },
  // Canteen walls (doorway x=22, z=7..9)
  { x: 22, z: 4.5, w: 0.3, d: 5 },
  { x: 22, z: 11.5, w: 0.3, d: 5 },
  { x: 28, z: 2, w: 12.3, d: 0.3 },
  { x: 28, z: 14, w: 12.3, d: 0.3 },
  { x: 34, z: 8, w: 0.3, d: 12.3 },
  // Warehouse walls
  { x: -26, z: -32.5, w: 0.4, d: 7 },
  { x: -26, z: -21.5, w: 0.4, d: 7 },
  { x: -36, z: -36, w: 20.4, d: 0.4 },
  { x: -36, z: -18, w: 20.4, d: 0.4 },
  { x: -46, z: -27, w: 0.4, d: 18.4 },
  { x: -27.3, z: -27, w: 1.8, d: 3.6 },
  // Library walls (doorway x=23, z=19.25..20.75)
  { x: 23, z: 17.5, w: 0.3, d: 3.5 },
  { x: 23, z: 22.5, w: 0.3, d: 3.5 },
  { x: 31, z: 16, w: 16.3, d: 0.3 },
  { x: 31, z: 24, w: 16.3, d: 0.3 },
  { x: 39, z: 20, w: 0.3, d: 8.3 },
  // Gedung B ground floor shell
  { x: 24, z: -7.8, w: 0.3, d: 11.6 },
  { x: 44, z: -9, w: 0.3, d: 14.3 },
  { x: 34, z: -2, w: 20.6, d: 0.3 },
  { x: 26.5, z: -13.6, w: 5, d: 0.25 },
  { x: 33.2, z: -13.6, w: 5.6, d: 0.25 },
  { x: 36.3, z: -13.6, w: 0.6, d: 0.25 },
  { x: 41, z: -13.6, w: 6, d: 0.25 },
  { x: 36, z: -7.8, w: 0.25, d: 11.6 },
  // Perimeter walls (gate opening x=4..10 at z=46)
  { x: -23, z: 46, w: 54, d: 0.6 },
  { x: 37, z: 46, w: 54, d: 0.6 },
  { x: 0, z: -37.8, w: 97, d: 0.8 },
  { x: -47.8, z: 8, w: 0.8, d: 92 },
  { x: 47.8, z: 8, w: 0.8, d: 92 },
  { x: 0, z: 53.8, w: 97, d: 0.8 },
  // Outdoor solid blockers (bleachers, parked vehicles, dumpsters, trees, flagpole, lockers)
  { x: -43.5, z: 15, w: 2.7, d: 10.5 },
  { x: 29, z: 31.5, w: 2.0, d: 4.0 },
  { x: 32, z: 31.5, w: 2.0, d: 4.0 },
  { x: 35, z: 31.5, w: 2.0, d: 4.0 },
  { x: 38, z: 31.5, w: 2.0, d: 4.0 },
  { x: 31, z: 37.5, w: 5.2, d: 1.6 },
  { x: 19.1, z: -2.6, w: 2.4, d: 1.8 },
  { x: 34, z: 28.5, w: 10.4, d: 2.6 },
  { x: -20.5, z: 15, w: 2.2, d: 14 },
  { x: -36, z: -27, w: 20.4, d: 18.4 },
  { x: -23, z: -22, w: 6.2, d: 2.6 },
  { x: 6, z: -25.8, w: 18, d: 1 },
  { x: -3.2, z: -21, w: 1.8, d: 3.6 },
  { x: 14.5, z: -18, w: 2.4, d: 2.4 },
  { x: 7, z: 36, w: 0.7, d: 0.7 }, // Flagpole
  // Hallway lockers
  { x: -12, z: 21.45, w: 2.5, d: 0.52 },
  { x: -7, z: 21.45, w: 2.5, d: 0.52 },
  { x: 7, z: 21.45, w: 2.5, d: 0.52 },
  { x: 12, z: 21.45, w: 2.5, d: 0.52 },
  // Tree trunks
  { x: -42, z: 27, w: 0.8, d: 0.8 },
  { x: -38, z: 36, w: 0.8, d: 0.8 },
  { x: -30, z: -10, w: 0.8, d: 0.8 },
  { x: -24, z: 4, w: 0.8, d: 0.8 },
  { x: -20, z: 40, w: 0.8, d: 0.8 },
  { x: -14, z: 33, w: 0.8, d: 0.8 },
  { x: -12, z: -14, w: 0.8, d: 0.8 },
  { x: -9, z: 41, w: 0.8, d: 0.8 },
  { x: 14, z: -10, w: 0.8, d: 0.8 },
  { x: 17, z: 30, w: 0.8, d: 0.8 },
  { x: 20, z: 27.5, w: 0.8, d: 0.8 },
  { x: 20.5, z: 13, w: 0.8, d: 0.8 },
  { x: 21, z: 40, w: 0.8, d: 0.8 },
  { x: 26, z: -20, w: 0.8, d: 0.8 },
  { x: 41, z: -21, w: 0.8, d: 0.8 },
  { x: 44, z: 1, w: 0.8, d: 0.8 },
];

/** Push a circle (pos, radius) out of all XZ wall AABBs. */
export function resolveWallCollisions(
  pos: XZ,
  radius = CHAR_RADIUS,
  walls: WallBox[] = CAMPUS_WALL_BOXES,
  passes = 2,
): { x: number; z: number; hit: boolean } {
  let { x, z } = pos;
  let hit = false;
  for (let p = 0; p < passes; p++) {
    let moved = false;
    for (let i = 0; i < walls.length; i++) {
      const b = walls[i];
      const hw = b.w * 0.5;
      const hd = b.d * 0.5;
      const minX = b.x - hw;
      const maxX = b.x + hw;
      const minZ = b.z - hd;
      const maxZ = b.z + hd;
      const cx = Math.max(minX, Math.min(x, maxX));
      const cz = Math.max(minZ, Math.min(z, maxZ));
      const dx = x - cx;
      const dz = z - cz;
      const d2 = dx * dx + dz * dz;
      if (d2 >= radius * radius) continue;
      if (d2 > 1e-8) {
        const d = Math.sqrt(d2);
        const push = radius - d;
        x += (dx / d) * push;
        z += (dz / d) * push;
      } else {
        // Center is inside the box: push along shallowest exit axis
        const penL = Math.abs(x - minX);
        const penR = Math.abs(maxX - x);
        const penT = Math.abs(z - minZ);
        const penB = Math.abs(maxZ - z);
        const m = Math.min(penL, penR, penT, penB);
        if (m === penL) x = minX - radius;
        else if (m === penR) x = maxX + radius;
        else if (m === penT) z = minZ - radius;
        else z = maxZ + radius;
      }
      moved = true;
    }
    hit = hit || moved;
    if (!moved) break;
  }
  return { x, z, hit };
}

/** True if segment A→B intersects any padded wall AABB (slab test). */
export function segmentHitsWall(
  ax: number,
  az: number,
  bx: number,
  bz: number,
  pad = CHAR_RADIUS * 0.85,
  walls: WallBox[] = CAMPUS_WALL_BOXES,
): boolean {
  const dx = bx - ax;
  const dz = bz - az;
  for (let i = 0; i < walls.length; i++) {
    const b = walls[i];
    const minX = b.x - b.w * 0.5 - pad;
    const maxX = b.x + b.w * 0.5 + pad;
    const minZ = b.z - b.d * 0.5 - pad;
    const maxZ = b.z + b.d * 0.5 + pad;
    let tmin = 0;
    let tmax = 1;
    if (Math.abs(dx) < 1e-8) {
      if (ax < minX || ax > maxX) continue;
    } else {
      let t1 = (minX - ax) / dx;
      let t2 = (maxX - ax) / dx;
      if (t1 > t2) [t1, t2] = [t2, t1];
      tmin = Math.max(tmin, t1);
      tmax = Math.min(tmax, t2);
      if (tmin > tmax) continue;
    }
    if (Math.abs(dz) < 1e-8) {
      if (az < minZ || az > maxZ) continue;
    } else {
      let t1 = (minZ - az) / dz;
      let t2 = (maxZ - az) / dz;
      if (t1 > t2) [t1, t2] = [t2, t1];
      tmin = Math.max(tmin, t1);
      tmax = Math.min(tmax, t2);
      if (tmin > tmax) continue;
    }
    return true;
  }
  return false;
}

/**
 * Advance `pos` toward `dest` by `step` while sliding cleanly along walls.
 * Never penetrates any wall AABB; reports `blocked` if net progress stalled.
 */
export function steerAroundWalls(
  pos: XZ,
  dest: XZ,
  step: number,
  radius = CHAR_RADIUS,
  walls: WallBox[] = CAMPUS_WALL_BOXES,
): { x: number; z: number; blocked: boolean } {
  const dx = dest.x - pos.x;
  const dz = dest.z - pos.z;
  const d = Math.hypot(dx, dz);
  if (d < 1e-5 || step <= 0) return { x: pos.x, z: pos.z, blocked: false };
  const s = Math.min(step, d);
  const nx = dx / d;
  const nz = dz / d;
  const direct = resolveWallCollisions({ x: pos.x + nx * s, z: pos.z + nz * s }, radius, walls);
  const directCrosses = segmentHitsWall(pos.x, pos.z, direct.x, direct.z, radius * 0.65, walls);
  const moved = Math.hypot(direct.x - pos.x, direct.z - pos.z);
  if (!direct.hit && !directCrosses) {
    return { x: direct.x, z: direct.z, blocked: false };
  }
  if (!directCrosses && moved >= s * 0.45) {
    return { x: direct.x, z: direct.z, blocked: direct.hit && moved < s * 0.2 };
  }
  // Try axis-aligned slide along X or Z without crossing any wall
  const tryX = resolveWallCollisions({ x: pos.x + Math.sign(dx) * s, z: pos.z }, radius, walls);
  const tryZ = resolveWallCollisions({ x: pos.x, z: pos.z + Math.sign(dz) * s }, radius, walls);
  const okX = !segmentHitsWall(pos.x, pos.z, tryX.x, tryX.z, radius * 0.65, walls);
  const okZ = !segmentHitsWall(pos.x, pos.z, tryZ.x, tryZ.z, radius * 0.65, walls);
  const mx = okX ? Math.hypot(tryX.x - pos.x, tryX.z - pos.z) : 0;
  const mz = okZ ? Math.hypot(tryZ.x - pos.x, tryZ.z - pos.z) : 0;
  if (mx >= mz && mx > s * 0.25) return { x: tryX.x, z: tryX.z, blocked: false };
  if (mz > s * 0.25) return { x: tryZ.x, z: tryZ.z, blocked: false };
  return { x: pos.x, z: pos.z, blocked: true };
}
