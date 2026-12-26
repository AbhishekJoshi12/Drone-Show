/**
 * Single-stroke drone typography and 3D formation geometry generators.
 * Every formation produces normalized 3D coordinates (-1..1) mapped cleanly
 * onto the same drone pool so transitions stay continuous with zero jumps.
 */

export type FormationMode =
  | 'auto'
  | 'globe'
  | 'heart'
  | 'star'
  | 'galaxy'
  | 'wave'
  | 'name'
  | 'portrait'
  | 'finale';

export type ActiveFormation = Exclude<FormationMode, 'auto'>;

export interface Point3D {
  x: number;
  y: number;
  z: number;
}

export type Stroke = Array<[number, number]>;

const O_: Stroke = [
  [1, 0], [3, 0], [4, 1], [4, 5], [3, 6], [1, 6], [0, 5], [0, 1], [1, 0],
];
const P_: Stroke = [
  [0, 6], [0, 0], [3, 0], [4, 1], [4, 2], [3, 3], [0, 3],
];

export const GLYPHS: Record<string, Stroke[]> = {
  A: [[[0, 6], [2, 0], [4, 6]], [[0.7, 4], [3.3, 4]]],
  B: [
    [[0, 6], [0, 0], [3, 0], [4, 1], [4, 2], [3, 3], [0, 3]],
    [[3, 3], [4, 4], [4, 5], [3, 6], [0, 6]],
  ],
  C: [[[4, 1], [3, 0], [1, 0], [0, 1], [0, 5], [1, 6], [3, 6], [4, 5]]],
  D: [[[0, 0], [0, 6], [2.5, 6], [4, 4.5], [4, 1.5], [2.5, 0], [0, 0]]],
  E: [[[4, 0], [0, 0], [0, 6], [4, 6]], [[0, 3], [3, 3]]],
  F: [[[4, 0], [0, 0], [0, 6]], [[0, 3], [3, 3]]],
  G: [[[4, 1], [3, 0], [1, 0], [0, 1], [0, 5], [1, 6], [3, 6], [4, 5], [4, 3.5], [2.5, 3.5]]],
  H: [[[0, 0], [0, 6]], [[4, 0], [4, 6]], [[0, 3], [4, 3]]],
  I: [[[1, 0], [3, 0]], [[2, 0], [2, 6]], [[1, 6], [3, 6]]],
  J: [[[4, 0], [4, 5], [3, 6], [1, 6], [0, 5]]],
  K: [[[0, 0], [0, 6]], [[4, 0], [0, 3.5]], [[1.3, 2.6], [4, 6]]],
  L: [[[0, 0], [0, 6], [4, 6]]],
  M: [[[0, 6], [0, 0], [2, 3], [4, 0], [4, 6]]],
  N: [[[0, 6], [0, 0], [4, 6], [4, 0]]],
  O: [O_],
  P: [P_],
  Q: [O_, [[2.5, 4.5], [4, 6]]],
  R: [P_, [[2, 3], [4, 6]]],
  S: [[[4, 1], [3, 0], [1, 0], [0, 1], [0, 2], [1, 3], [3, 3], [4, 4], [4, 5], [3, 6], [1, 6], [0, 5]]],
  T: [[[0, 0], [4, 0]], [[2, 0], [2, 6]]],
  U: [[[0, 0], [0, 5], [1, 6], [3, 6], [4, 5], [4, 0]]],
  V: [[[0, 0], [2, 6], [4, 0]]],
  W: [[[0, 0], [1, 6], [2, 3], [3, 6], [4, 0]]],
  X: [[[0, 0], [4, 6]], [[4, 0], [0, 6]]],
  Y: [[[0, 0], [2, 3], [4, 0]], [[2, 3], [2, 6]]],
  Z: [[[0, 0], [4, 0], [0, 6], [4, 6]]],
  '0': [O_],
  '1': [[[1, 1], [2, 0], [2, 6]], [[1, 6], [3, 6]]],
  '2': [[[0, 1], [1, 0], [3, 0], [4, 1], [4, 2], [0, 6], [4, 6]]],
  '3': [
    [[0, 1], [1, 0], [3, 0], [4, 1], [4, 2], [3, 3], [1.5, 3]],
    [[3, 3], [4, 4], [4, 5], [3, 6], [1, 6], [0, 5]],
  ],
  '4': [[[3, 6], [3, 0], [0, 4], [4, 4]]],
  '5': [[[4, 0], [0, 0], [0, 3], [3, 3], [4, 4], [4, 5], [3, 6], [0, 6]]],
  '6': [[[4, 0.5], [3, 0], [1, 0], [0, 1], [0, 5], [1, 6], [3, 6], [4, 5], [4, 4], [3, 3], [0, 3]]],
  '7': [[[0, 0], [4, 0], [1.5, 6]]],
  '8': [[[1, 3], [0, 2], [0, 1], [1, 0], [3, 0], [4, 1], [4, 2], [3, 3], [1, 3], [0, 4], [0, 5], [1, 6], [3, 6], [4, 5], [4, 4], [3, 3]]],
  '9': [[[4, 3], [1, 3], [0, 2], [0, 1], [1, 0], [3, 0], [4, 1], [4, 5], [3, 6], [1, 6]]],
  '-': [[[1, 3], [3, 3]]],
  '!': [[[2, 0], [2, 4.2]], [[2, 6], [2, 6]]],
  '.': [[[2, 6], [2, 6]]],
  ',': [[[2.2, 5.2], [1.6, 6.6]]],
  ':': [[[2, 2], [2, 2]], [[2, 4.8], [2, 4.8]]],
  "'": [[[2.2, 0], [1.8, 1.4]]],
  '/': [[[0.5, 6], [3.5, 0]]],
  '&': [[[4, 5], [1, 2], [1, 1], [2, 0], [3, 1], [3, 2], [0.5, 4.5], [1.5, 6], [3, 6], [4, 5]]],
  '♥': [[[2, 6], [0, 3], [0, 1], [1, 0], [2, 1], [3, 0], [4, 1], [4, 3], [2, 6]]],
};

// Lightweight spatial hash for spacing glyph dots evenly
class PointHash {
  private cell: number;
  private buckets: Map<number, number[]> = new Map();

  constructor(cellSize: number) {
    this.cell = Math.max(1, cellSize);
  }

  private key(cx: number, cy: number): number {
    return (cx + 10000) * 40000 + (cy + 10000);
  }

  add(x: number, y: number): void {
    const k = this.key(Math.floor(x / this.cell), Math.floor(y / this.cell));
    let arr = this.buckets.get(k);
    if (!arr) {
      arr = [];
      this.buckets.set(k, arr);
    }
    arr.push(x, y);
  }

  hasWithin(x: number, y: number, dist: number): boolean {
    const d2 = dist * dist;
    const r = Math.ceil(dist / this.cell);
    const cx0 = Math.floor(x / this.cell);
    const cy0 = Math.floor(y / this.cell);
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        const arr = this.buckets.get(this.key(cx0 + dx, cy0 + dy));
        if (!arr) continue;
        for (let i = 0; i < arr.length; i += 2) {
          const ex = arr[i] - x;
          const ey = arr[i + 1] - y;
          if (ex * ex + ey * ey < d2) return true;
        }
      }
    }
    return false;
  }
}

export function buildTextStrokePoints(
  rawText: string,
  centerX: number,
  centerY: number,
  lineHeight: number,
  maxWidth: number,
  maxChars = 28
): Array<{ x: number; y: number }> {
  const clean = rawText.toUpperCase().slice(0, maxChars).trim();
  if (!clean || lineHeight <= 0) return [];

  const charW = 4;
  const charGap = 1.6;
  const totalUnits = clean.length * charW + Math.max(0, clean.length - 1) * charGap;
  let unit = lineHeight / 6;
  if (totalUnits * unit > maxWidth) {
    unit = maxWidth / totalUnits;
  }

  const startX = centerX - (totalUnits * unit) * 0.5;
  const startY = centerY - 3 * unit;
  const stepUnits = 0.78;
  const minDist = stepUnits * 0.7 * unit;
  const hash = new PointHash(Math.max(4, minDist));
  const out: Array<{ x: number; y: number }> = [];

  for (let ci = 0; ci < clean.length; ci++) {
    const strokes = GLYPHS[clean[ci]];
    if (!strokes) continue;
    const ox = startX + ci * (charW + charGap) * unit;

    for (let si = 0; si < strokes.length; si++) {
      const stroke = strokes[si];
      if (stroke.length === 0) continue;

      if (stroke.length === 2 && stroke[0][0] === stroke[1][0] && stroke[0][1] === stroke[1][1]) {
        const px = ox + stroke[0][0] * unit;
        const py = startY + stroke[0][1] * unit;
        if (!hash.hasWithin(px, py, minDist)) {
          hash.add(px, py);
          out.push({ x: px, y: py });
        }
        continue;
      }

      for (let pi = 0; pi < stroke.length - 1; pi++) {
        const [x0, y0] = stroke[pi];
        const [x1, y1] = stroke[pi + 1];
        const segLen = Math.hypot(x1 - x0, y1 - y0);
        const steps = Math.max(1, Math.round(segLen / stepUnits));
        for (let k = 0; k <= steps; k++) {
          const f = k / steps;
          const px = ox + (x0 + (x1 - x0) * f) * unit;
          const py = startY + (y0 + (y1 - y0) * f) * unit;
          if (!hash.hasWithin(px, py, minDist)) {
            hash.add(px, py);
            out.push({ x: px, y: py });
          }
        }
      }
    }
  }
  return out;
}

/** Fibonacci sphere points (y top to bottom) */
export function generateGlobePoints(count: number): Point3D[] {
  const pts: Point3D[] = [];
  const golden = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < count; i++) {
    const y = 1 - (i / Math.max(1, count - 1)) * 2;
    const r = Math.sqrt(Math.max(0, 1 - y * y));
    const theta = golden * i;
    pts.push({ x: Math.cos(theta) * r, y, z: Math.sin(theta) * r });
  }
  return pts;
}

/** 3D volumetric parametric heart silhouette + inner shell */
export function generateHeartPoints(count: number): Point3D[] {
  const pts: Point3D[] = [];
  for (let i = 0; i < count; i++) {
    const t = (i / Math.max(1, count)) * Math.PI * 2 * 17.3;
    const shell = i % 5 === 0 ? 1.0 : 0.42 + 0.56 * Math.sqrt((i % 97) / 97);
    const hx = 16 * Math.pow(Math.sin(t), 3);
    const hy = -(
      13 * Math.cos(t) -
      5 * Math.cos(2 * t) -
      2 * Math.cos(3 * t) -
      Math.cos(4 * t)
    );
    const zThickness = Math.sqrt(Math.max(0, 1 - shell * shell * 0.65));
    const hz = (((i * 2654435761) % 1000) / 500 - 1) * 0.45 * zThickness;
    pts.push({
      x: (hx / 17.5) * shell,
      y: ((hy + 2.2) / 17.5) * shell,
      z: hz,
    });
  }
  return pts;
}

/** 3D layered 5-point celestial star with outer halo ring */
export function generateStarPoints(count: number): Point3D[] {
  const pts: Point3D[] = [];
  const ringCount = Math.floor(count * 0.24);
  const starCount = count - ringCount;

  // Star body & sharp rays
  const spikes = 5;
  const outerR = 1.05;
  const innerR = 0.42;
  for (let i = 0; i < starCount; i++) {
    const seg = i % (spikes * 2);
    const a0 = -Math.PI * 0.5 + (seg * Math.PI) / spikes;
    const a1 = -Math.PI * 0.5 + ((seg + 1) * Math.PI) / spikes;
    const r0 = seg % 2 === 0 ? outerR : innerR;
    const r1 = seg % 2 === 0 ? innerR : outerR;
    const u = ((i * 73) % 1000) / 1000;
    const depth = i % 3 === 0 ? 1 : 0.28 + 0.68 * Math.sqrt(((i * 197) % 1000) / 1000);
    const px = (Math.cos(a0) * r0 + (Math.cos(a1) * r1 - Math.cos(a0) * r0) * u) * depth;
    const py = (Math.sin(a0) * r0 + (Math.sin(a1) * r1 - Math.sin(a0) * r0) * u) * depth;
    const pz = (1 - depth) * (i % 2 === 0 ? 0.34 : -0.34);
    pts.push({ x: px, y: py, z: pz });
  }

  // Orbiting outer ring
  for (let i = 0; i < ringCount; i++) {
    const a = (i / Math.max(1, ringCount)) * Math.PI * 2;
    pts.push({
      x: Math.cos(a) * 1.18,
      y: Math.sin(a) * 0.32,
      z: Math.sin(a) * 0.92,
    });
  }
  return pts;
}

/** 3D logarithmic spiral galaxy tilted slightly toward viewer */
export function generateGalaxyPoints(count: number): Point3D[] {
  const pts: Point3D[] = [];
  const arms = 3;
  const tilt = 0.62;
  const cosT = Math.cos(tilt);
  const sinT = Math.sin(tilt);

  for (let i = 0; i < count; i++) {
    const arm = i % arms;
    const frac = Math.pow(((i * 131 + 17) % count) / Math.max(1, count), 0.72);
    const r = frac * 1.2;
    const spread = (((i * 2654435761) % 1000) / 500 - 1) * (0.14 + 0.1 * frac);
    const angle = (arm * Math.PI * 2) / arms + frac * 4.6 + spread;
    const lx = Math.cos(angle) * r;
    const lz = Math.sin(angle) * r;
    const coreBump = Math.exp(-frac * 4.2) * 0.24;
    const ly = (((i * 997) % 1000) / 500 - 1) * (0.04 + coreBump);

    pts.push({
      x: lx,
      y: ly * cosT - lz * sinT,
      z: ly * sinT + lz * cosT,
    });
  }
  return pts;
}

/** 3D concentric circular wave rings rippling across space */
export function generateWavePoints(count: number): Point3D[] {
  const pts: Point3D[] = [];
  const rings = 11;
  const tilt = 0.56;
  const cosT = Math.cos(tilt);
  const sinT = Math.sin(tilt);

  for (let i = 0; i < count; i++) {
    const ringIdx = i % rings;
    const ringFrac = (ringIdx + 0.6) / rings;
    const perRing = Math.max(1, Math.floor(count / rings));
    const idxInRing = Math.floor(i / rings);
    const angle = (idxInRing / perRing) * Math.PI * 2 + ringIdx * 0.2;
    const r = 0.1 + ringFrac * 1.12;
    const lx = Math.cos(angle) * r;
    const lz = Math.sin(angle) * r;
    const ly = Math.sin(ringFrac * Math.PI * 4) * 0.26;
    pts.push({
      x: lx,
      y: ly * cosT - lz * sinT,
      z: ly * sinT + lz * cosT,
    });
  }
  return pts;
}

/** Map a list of screen-space 2D points onto `count` normalized 3D points */
export function mapTextPointsToDrones(
  textPts: Array<{ x: number; y: number }>,
  count: number,
  centerX: number,
  centerY: number,
  radius: number
): Point3D[] {
  if (count === 0) return [];
  if (textPts.length === 0) {
    // Graceful halo ring fallback when name/message is empty
    const pts: Point3D[] = [];
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2;
      const ring = i % 2 === 0 ? 0.72 : 0.92;
      pts.push({ x: Math.cos(a) * ring, y: Math.sin(a) * ring * 0.38, z: Math.sin(a) * 0.3 });
    }
    return pts;
  }

  const pts: Point3D[] = [];
  const scale = Math.max(1, radius);
  for (let i = 0; i < count; i++) {
    const p = textPts[i % textPts.length];
    const jitterAngle = (i / count) * Math.PI * 2;
    const jitter = i >= textPts.length ? 0.008 : 0;
    pts.push({
      x: (p.x - centerX) / scale + Math.cos(jitterAngle) * jitter,
      y: (p.y - centerY) / scale + Math.sin(jitterAngle) * jitter,
      z: 0,
    });
  }
  return pts;
}
