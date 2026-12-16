// ============================================================================
// CINEMATIC STORY CAMERA ENGINE
// Pure, deterministic camera choreography for story & dialogue scenes:
// - Never-static living frame (purposeful push-in, orbit drift, pull-back)
// - Dynamic lens FOV pull per shot & emotion (telephoto close-ups, filmic wide)
// - Organic multi-frequency handheld breathing + squared-trauma camera shake
// - Subtle Dutch tilt roll on high-tension beats
// ============================================================================

export type CinematicMood = 'calm' | 'warm' | 'tense' | 'dramatic';
export type CinematicMove = 'push_in' | 'orbit_drift' | 'pull_back' | 'handheld_tension';

export interface CinematicProfile {
  mood: CinematicMood;
  move: CinematicMove;
  targetFov: number;
  driftAmp: number;
  breathAmp: number;
  dutchRoll: number;
  dirSign: 1 | -1;
}

export interface CinematicOffset {
  posOffset: [number, number, number];
  lookOffset: [number, number, number];
  roll: number;
}

export const GAMEPLAY_FOV = 60;

const TENSE_EMOTIONS = new Set(['angry', 'tense', 'fear', 'shock', 'hostile', 'panic', 'alert', 'scared']);
const DRAMATIC_EMOTIONS = new Set(['sad', 'solemn', 'melancholy', 'serious', 'cold', 'determined']);
const WARM_EMOTIONS = new Set(['happy', 'warm', 'smile', 'friendly', 'relieved', 'proud']);

export function hashNodeSign(nodeId: string | null): 1 | -1 {
  if (!nodeId) return 1;
  let h = 2166136261;
  for (let i = 0; i < nodeId.length; i++) {
    h ^= nodeId.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h & 1) === 0 ? 1 : -1;
}

export function resolveCinematicProfile(opts: {
  nodeId: string | null;
  emotion?: string;
  speaker?: string;
  shotKind?: string;
  poseKey?: string | null;
  hasShakeFx?: boolean;
}): CinematicProfile {
  const emo = (opts.emotion ?? '').toLowerCase();
  const pose = (opts.poseKey ?? '').toLowerCase();
  const kind = opts.shotKind ?? '';
  const dirSign = hashNodeSign(opts.nodeId);

  const isTense =
    opts.hasShakeFx === true ||
    TENSE_EMOTIONS.has(emo) ||
    pose.includes('bully') ||
    pose.includes('stairs') ||
    pose.includes('alley') ||
    pose.includes('warehouse');

  if (isTense) {
    return {
      mood: 'tense',
      move: kind === 'close' ? 'push_in' : 'handheld_tension',
      targetFov: kind === 'close' ? 40 : kind === 'wide' ? 50 : 44,
      driftAmp: 0.28,
      breathAmp: 0.022,
      dutchRoll: dirSign * 0.024,
      dirSign,
    };
  }

  const isDramatic =
    DRAMATIC_EMOTIONS.has(emo) ||
    pose.includes('window') ||
    pose.includes('roof') ||
    pose.includes('gate') ||
    pose.includes('end');

  if (isDramatic) {
    return {
      mood: 'dramatic',
      move: kind === 'wide' ? 'pull_back' : 'push_in',
      targetFov: kind === 'close' ? 41 : kind === 'wide' ? 51 : 45,
      driftAmp: 0.34,
      breathAmp: 0.014,
      dutchRoll: 0,
      dirSign,
    };
  }

  if (WARM_EMOTIONS.has(emo)) {
    return {
      mood: 'warm',
      move: 'orbit_drift',
      targetFov: kind === 'close' ? 43 : 47,
      driftAmp: 0.3,
      breathAmp: 0.012,
      dutchRoll: 0,
      dirSign,
    };
  }

  const isWide = kind === 'wide' || opts.speaker === 'NARATOR';
  return {
    mood: 'calm',
    move: isWide ? 'pull_back' : kind === 'close' ? 'push_in' : 'orbit_drift',
    targetFov: kind === 'close' ? 43 : isWide ? 52 : 47,
    driftAmp: 0.26,
    breathAmp: 0.011,
    dutchRoll: 0,
    dirSign,
  };
}

export function computeCinematicOffset(
  profile: CinematicProfile,
  elapsedSec: number,
  basePos: [number, number, number],
  baseLook: [number, number, number],
  trauma: number,
  reducedMotion: boolean,
): CinematicOffset {
  if (reducedMotion) {
    return { posOffset: [0, 0, 0], lookOffset: [0, 0, 0], roll: 0 };
  }

  const t = Math.max(0, elapsedSec);
  // Smooth ease-out progress that stays alive without overshooting into walls
  const p = 1 - Math.exp(-t * 0.32);

  // Horizontal forward and right basis vectors from camera to look target
  const fx = baseLook[0] - basePos[0];
  const fz = baseLook[2] - basePos[2];
  const distXZ = Math.hypot(fx, fz);
  const invLen = distXZ > 0.001 ? 1 / distXZ : 1;
  const fwdX = distXZ > 0.001 ? fx * invLen : 0;
  const fwdZ = distXZ > 0.001 ? fz * invLen : -1;
  // right = cross(forward, up) = (-fwdZ, 0, fwdX)
  const rightX = -fwdZ;
  const rightZ = fwdX;

  // Never push closer than 0.9m to the look target
  const safePush = Math.min(profile.driftAmp, Math.max(0, distXZ - 0.9));

  let ox = 0;
  let oy = 0;
  let oz = 0;

  if (profile.move === 'push_in') {
    ox += fwdX * p * safePush;
    oz += fwdZ * p * safePush;
    oy += p * 0.035;
  } else if (profile.move === 'pull_back') {
    ox += -fwdX * p * profile.driftAmp + rightX * profile.dirSign * p * profile.driftAmp * 0.35;
    oz += -fwdZ * p * profile.driftAmp + rightZ * profile.dirSign * p * profile.driftAmp * 0.35;
    oy += p * 0.075;
  } else if (profile.move === 'orbit_drift') {
    const lat = profile.dirSign * p * profile.driftAmp;
    ox += rightX * lat + fwdX * p * Math.min(0.08, safePush);
    oz += rightZ * lat + fwdZ * p * Math.min(0.08, safePush);
    oy += Math.sin(t * 0.45) * 0.02;
  } else {
    // handheld_tension: subtle push + tense lateral sway
    const sway = profile.dirSign * Math.sin(t * 0.58) * profile.driftAmp * 0.42;
    ox += fwdX * p * (safePush * 0.65) + rightX * sway;
    oz += fwdZ * p * (safePush * 0.65) + rightZ * sway;
    oy += Math.sin(t * 0.85) * 0.025;
  }

  // Organic multi-frequency breathing (never static)
  const breathY = (Math.sin(t * 0.72) * 0.65 + Math.sin(t * 1.19) * 0.35) * profile.breathAmp;
  const breathX = (Math.cos(t * 0.53) * 0.6 + Math.sin(t * 0.97) * 0.4) * profile.breathAmp * 0.7;
  ox += rightX * breathX;
  oz += rightZ * breathX;
  oy += breathY;

  // Deterministic trauma camera shake (squared falloff)
  const tr = Math.max(0, Math.min(1, trauma));
  const sq = tr * tr;
  let shakeRoll = 0;
  if (sq > 0.0001) {
    const sLat = (Math.sin(t * 23.0) * 0.6 + Math.sin(t * 37.0) * 0.4) * sq * 0.16;
    const sVert = (Math.cos(t * 29.0) * 0.6 + Math.sin(t * 43.0) * 0.4) * sq * 0.14;
    ox += rightX * sLat;
    oz += rightZ * sLat;
    oy += sVert;
    shakeRoll = Math.sin(t * 31.0) * sq * 0.032;
  }

  // Subtle counter-look breathing so subject stays framed naturally
  const lx = rightX * (breathX * 0.35);
  const ly = breathY * 0.4;
  const lz = rightZ * (breathX * 0.35);

  const roll = profile.dutchRoll * Math.min(1, t * 0.85) + shakeRoll;

  return {
    posOffset: [ox, oy, oz],
    lookOffset: [lx, ly, lz],
    roll,
  };
}
