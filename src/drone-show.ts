/**
 * Ultra Realistic AI Sky Drone Experience — Core Engine
 * Preserves local photo analysis, face finding, exposure normalization,
 * sharp vector drone dots, breathing/blinking/hair sway, skyline, and fireworks.
 * Adds 8 smooth 3D formations, personalization, atmospheres, layered Web Audio,
 * adaptive density, and high-res PNG / optional MediaRecorder video export.
 */

import {
  AudioSettings,
  CinematicAudioEngine,
  loadAudioSettings,
} from './audio-engine';
import {
  ActiveFormation,
  FormationMode,
  Point3D,
  buildTextStrokePoints,
  generateGalaxyPoints,
  generateGlobePoints,
  generateHeartPoints,
  generateStarPoints,
  generateWavePoints,
  mapTextPointsToDrones,
} from './formations';

export type { ActiveFormation, FormationMode, AudioSettings };
export type DronePalette = 'natural' | 'gold' | 'aurora' | 'ice' | 'rose';
export type FireworkPalette = 'classic' | 'gold' | 'aurora' | 'pastel' | 'crimson';
export type AtmosphereMode = 'midnight' | 'twilight' | 'aurora' | 'ember';
export type DensityMode = 'auto' | 'balanced' | 'high';

export interface ShowConfig {
  name: string;
  message: string;
  dronePalette: DronePalette;
  fireworkPalette: FireworkPalette;
  atmosphere: AtmosphereMode;
  density: DensityMode;
  speed: number; // 0.5 .. 2.0
}

export const DEFAULT_SHOW_CONFIG: ShowConfig = {
  name: '',
  message: '',
  dronePalette: 'natural',
  fireworkPalette: 'classic',
  atmosphere: 'midnight',
  density: 'auto',
  speed: 1.0,
};

export interface ShowStatus {
  playing: boolean;
  hasPhoto: boolean;
  mode: FormationMode;
  activeFormation: ActiveFormation;
  droneCount: number;
  videoSupported: boolean;
  recording: boolean;
  progress: number; // 0..1 across auto loop
}

// ---------- Math helpers ----------
const clamp = (v: number, lo: number, hi: number): number =>
  v < lo ? lo : v > hi ? hi : v;

const smoothstep = (x: number): number => {
  const t = clamp(x, 0, 1);
  return t * t * (3 - 2 * t);
};

const smootherstep = (x: number): number => {
  const t = clamp(x, 0, 1);
  return t * t * t * (t * (t * 6 - 15) + 10);
};

const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

const percentile = (values: number[], p: number): number => {
  if (values.length === 0) return 0;
  const sorted = values.slice().sort((a, b) => a - b);
  const idx = clamp(Math.floor(p * (sorted.length - 1)), 0, sorted.length - 1);
  return sorted[idx];
};

const rgbToHsv = (r: number, g: number, b: number): [number, number, number] => {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const d = max - min;
  let h = 0;
  if (d > 1e-6) {
    if (max === rn) h = ((gn - bn) / d) % 6;
    else if (max === gn) h = (bn - rn) / d + 2;
    else h = (rn - gn) / d + 4;
    h *= 60;
    if (h < 0) h += 360;
  }
  const s = max > 1e-6 ? d / max : 0;
  return [h, s, max];
};

const rgbStr = (r: number, g: number, b: number): string =>
  `rgb(${clamp(Math.round(r), 0, 255)},${clamp(Math.round(g), 0, 255)},${clamp(Math.round(b), 0, 255)})`;

const mixTowardWhite = (r: number, g: number, b: number, amt = 0.7): string =>
  rgbStr(r + (255 - r) * amt, g + (255 - g) * amt, b + (255 - b) * amt);

// ---------- Spatial hash for fast minimum-distance checks ----------
class SpatialHash {
  private cell: number;
  private buckets: Map<number, number[]>;

  constructor(cellSize: number) {
    this.cell = Math.max(1, cellSize);
    this.buckets = new Map();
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

// ---------- Data structures ----------
interface FaceBox {
  cx: number;
  cy: number;
  w: number;
  h: number;
  top: number;
  rx: number;
  ry: number;
}

interface AnalyzedPhoto {
  AW: number;
  AH: number;
  r: Float32Array;
  g: Float32Array;
  b: Float32Array;
  L: Float32Array;
  mask: Uint8Array;
  bust: Uint8Array;
  realEdge: Uint8Array;
  skin: Uint8Array;
  face: FaceBox;
  faceL: number;
  faceAvgR: number;
  faceAvgG: number;
  faceAvgB: number;
  subjMinY: number;
  subjMaxY: number;
  integralL: Float64Array;
  grad: Float32Array;
}

interface Drone {
  tx: number;
  ty: number;
  lx: number;
  ly: number;
  // Last rendered screen coordinates for seamless interruption-free transitions
  cx: number;
  cy: number;
  ca: number;
  // Snapshot captured at start of each formation morph
  fromX: number;
  fromY: number;
  fromA: number;
  // 3D normalized formation coordinates
  globe: Point3D;
  heart: Point3D;
  star: Point3D;
  galaxy: Point3D;
  wave: Point3D;
  namePt: Point3D;
  // Random stagger in [0, 0.22]
  d: number;
  // Colors
  natR: number;
  natG: number;
  natB: number;
  r: number;
  g: number;
  b: number;
  color: string;
  core: string;
  baseAlpha: number;
  isPortrait: boolean;
  isName: boolean;
  isHair: boolean;
  hairWeight: number;
  hairSide: number;
  isEye: boolean;
  isEyelidOnly: boolean;
  isFinaleCrown: boolean;
}

interface StarDot {
  x: number;
  y: number;
  r: number;
  baseAlpha: number;
  speed: number;
  phase: number;
}

interface Rocket {
  sx: number;
  sy: number;
  tx: number;
  ty: number;
  age: number;
  duration: number;
}

interface Spark {
  x: number;
  y: number;
  vx: number;
  vy: number;
  age: number;
  maxLife: number;
  drag: number;
  color: string;
  isWillow: boolean;
}

interface Flash {
  x: number;
  y: number;
  age: number;
  maxAge: number;
  radius: number;
}

interface PortraitLayout {
  left: number;
  top: number;
  portraitW: number;
  portraitH: number;
  textH: number;
  msgH: number;
  gap: number;
  scale: number;
  horizon: number;
  room: number;
  blockH: number;
  centerX: number;
  centerY: number;
  faceCx: number;
  faceCy: number;
  faceBottom: number;
  faceW: number;
  faceH: number;
  globeRadius: number;
  spacing: number;
}

// ---------- Palettes & Atmospheres ----------
const FIREWORK_HUES: Record<FireworkPalette, Array<[number, number]>> = {
  classic: [[0, 30], [45, 55], [120, 160], [190, 210], [280, 320], [330, 350]],
  gold: [[34, 48], [40, 54], [26, 38]],
  aurora: [[125, 165], [175, 205], [265, 300]],
  pastel: [[320, 350], [185, 215], [35, 55], [260, 285]],
  crimson: [[345, 360], [0, 22], [35, 48]],
};

const ATMOSPHERES: Record<
  AtmosphereMode,
  { skyTop: string; skyBottom: string; glowTop: string; glowBottom: string; aurora: boolean; starMult: number }
> = {
  midnight: {
    skyTop: '#010207',
    skyBottom: '#0a0b1a',
    glowTop: 'rgba(70,35,90,0)',
    glowBottom: 'rgba(90,45,80,0.45)',
    aurora: false,
    starMult: 0.85,
  },
  twilight: {
    skyTop: '#040818',
    skyBottom: '#1c1836',
    glowTop: 'rgba(90,65,130,0)',
    glowBottom: 'rgba(130,78,105,0.48)',
    aurora: false,
    starMult: 0.65,
  },
  aurora: {
    skyTop: '#01040b',
    skyBottom: '#061a24',
    glowTop: 'rgba(20,90,110,0)',
    glowBottom: 'rgba(42,110,120,0.34)',
    aurora: true,
    starMult: 1.0,
  },
  ember: {
    skyTop: '#060306',
    skyBottom: '#1e0e14',
    glowTop: 'rgba(130,55,40,0)',
    glowBottom: 'rgba(165,78,42,0.46)',
    aurora: false,
    starMult: 0.72,
  },
};

function tintForPalette(
  r: number,
  g: number,
  b: number,
  palette: DronePalette,
  isPortrait: boolean,
  isName: boolean
): [number, number, number] {
  if (isName) {
    if (palette === 'gold') return [255, 214, 130];
    if (palette === 'ice') return [185, 232, 255];
    if (palette === 'aurora') return [132, 255, 216];
    if (palette === 'rose') return [255, 178, 210];
    return [255, 196, 140];
  }
  if (palette === 'natural') return [r, g, b];

  const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  const weight = isPortrait ? 0.42 : 0.92;
  let tr = 255;
  let tg = 212;
  let tb = 135;
  if (palette === 'aurora') {
    tr = 110; tg = 248; tb = 215;
  } else if (palette === 'ice') {
    tr = 165; tg = 225; tb = 255;
  } else if (palette === 'rose') {
    tr = 255; tg = 160; tb = 205;
  }
  const scale = 0.5 + 0.65 * Math.pow(Math.max(0.05, lum), 0.85);
  return [
    clamp(lerp(r, tr * scale, weight), 0, 255),
    clamp(lerp(g, tg * scale, weight), 0, 255),
    clamp(lerp(b, tb * scale, weight), 0, 255),
  ];
}

// ---------- Photo Analysis (preserved from tuned engine) ----------
function sampleRegionImage(
  img: HTMLImageElement,
  sx: number,
  sy: number,
  sw: number,
  sh: number,
  targetW: number
): { AW: number; AH: number; data: Uint8ClampedArray } {
  const AW = targetW;
  const AH = Math.max(24, Math.min(900, Math.round((sh * AW) / Math.max(1, sw))));
  const off = document.createElement('canvas');
  off.width = AW;
  off.height = AH;
  const ctx = off.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(img, sx, sy, sw, sh, 0, 0, AW, AH);
  return { AW, AH, data: ctx.getImageData(0, 0, AW, AH).data };
}

function kMeansBackground(
  samples: Array<[number, number, number]>,
  k = 4,
  iters = 10
): Array<[number, number, number]> {
  if (samples.length === 0) return [[0, 0, 0]];
  const centers: Array<[number, number, number]> = [];
  for (let i = 0; i < k; i++) {
    const idx = Math.floor((i * (samples.length - 1)) / Math.max(1, k - 1));
    centers.push([samples[idx][0], samples[idx][1], samples[idx][2]]);
  }
  const counts = new Int32Array(k);
  const sumR = new Float64Array(k);
  const sumG = new Float64Array(k);
  const sumB = new Float64Array(k);

  for (let it = 0; it < iters; it++) {
    counts.fill(0);
    sumR.fill(0);
    sumG.fill(0);
    sumB.fill(0);
    for (let i = 0; i < samples.length; i++) {
      const s = samples[i];
      let best = 0;
      let bestD = Infinity;
      for (let c = 0; c < k; c++) {
        const dr = s[0] - centers[c][0];
        const dg = s[1] - centers[c][1];
        const db = s[2] - centers[c][2];
        const d = dr * dr + dg * dg + db * db;
        if (d < bestD) {
          bestD = d;
          best = c;
        }
      }
      counts[best]++;
      sumR[best] += s[0];
      sumG[best] += s[1];
      sumB[best] += s[2];
    }
    for (let c = 0; c < k; c++) {
      if (counts[c] > 0) {
        centers[c] = [sumR[c] / counts[c], sumG[c] / counts[c], sumB[c] / counts[c]];
      }
    }
  }

  const kept: Array<[number, number, number]> = [];
  const minCount = samples.length * 0.1;
  for (let c = 0; c < k; c++) {
    if (counts[c] >= minCount) kept.push(centers[c]);
  }
  if (kept.length === 0) kept.push(centers[0]);
  return kept;
}

function removeBackground(
  data: Uint8ClampedArray,
  AW: number,
  AH: number,
  protCx: number,
  protCy: number,
  protRx: number,
  protRy: number
): { mask: Uint8Array; valid: boolean } {
  const N = AW * AH;
  const samples: Array<[number, number, number]> = [];
  const upperLimit = Math.floor(AH * 0.62);

  for (let y = 0; y < upperLimit; y++) {
    for (let x = 0; x < AW; x++) {
      if (y < 3 || x < 3 || x >= AW - 3) {
        const i = (y * AW + x) * 4;
        if (data[i + 3] >= 128) samples.push([data[i], data[i + 1], data[i + 2]]);
      }
    }
  }

  const centers = kMeansBackground(samples, 4, 10);
  const nearestDist = (r: number, g: number, b: number): number => {
    let best = Infinity;
    for (let c = 0; c < centers.length; c++) {
      const dr = r - centers[c][0];
      const dg = g - centers[c][1];
      const db = b - centers[c][2];
      const d = dr * dr + dg * dg + db * db;
      if (d < best) best = d;
    }
    return Math.sqrt(best);
  };

  const spread = percentile(samples.map((s) => nearestDist(s[0], s[1], s[2])), 0.85);
  const tol = clamp(spread * 1.6 + 16, 24, 72);

  const isBg = new Uint8Array(N);
  const queue = new Int32Array(N);
  let head = 0;
  let tail = 0;

  const tryPush = (x: number, y: number): void => {
    if (x < 0 || x >= AW || y < 0 || y >= AH) return;
    const idx = y * AW + x;
    if (isBg[idx]) return;
    const pi = idx * 4;
    if (data[pi + 3] < 128) {
      isBg[idx] = 1;
      queue[tail++] = idx;
      return;
    }
    const ex = (x - protCx) / Math.max(1, protRx);
    const ey = (y - protCy) / Math.max(1, protRy);
    if (ex * ex + ey * ey <= 1) return;
    if (nearestDist(data[pi], data[pi + 1], data[pi + 2]) < tol) {
      isBg[idx] = 1;
      queue[tail++] = idx;
    }
  };

  for (let x = 0; x < AW; x++) {
    tryPush(x, 0);
    tryPush(x, AH - 1);
  }
  for (let y = 0; y < AH; y++) {
    tryPush(0, y);
    tryPush(AW - 1, y);
  }

  while (head < tail) {
    const idx = queue[head++];
    const x = idx % AW;
    const y = (idx - x) / AW;
    if (x > 0) tryPush(x - 1, y);
    if (x < AW - 1) tryPush(x + 1, y);
    if (y > 0) tryPush(x, y - 1);
    if (y < AH - 1) tryPush(x, y + 1);
  }

  const visited = new Uint8Array(N);
  const bestComp = new Uint8Array(N);
  let bestSize = 0;
  let bestStart = -1;

  for (let i = 0; i < N; i++) {
    if (isBg[i] || data[i * 4 + 3] < 128 || visited[i]) continue;
    let qh = 0;
    let qt = 0;
    queue[qt++] = i;
    visited[i] = 1;
    while (qh < qt) {
      const idx = queue[qh++];
      const x = idx % AW;
      const y = (idx - x) / AW;
      if (x > 0 && !isBg[idx - 1] && data[(idx - 1) * 4 + 3] >= 128 && !visited[idx - 1]) {
        visited[idx - 1] = 1; queue[qt++] = idx - 1;
      }
      if (x < AW - 1 && !isBg[idx + 1] && data[(idx + 1) * 4 + 3] >= 128 && !visited[idx + 1]) {
        visited[idx + 1] = 1; queue[qt++] = idx + 1;
      }
      if (y > 0 && !isBg[idx - AW] && data[(idx - AW) * 4 + 3] >= 128 && !visited[idx - AW]) {
        visited[idx - AW] = 1; queue[qt++] = idx - AW;
      }
      if (y < AH - 1 && !isBg[idx + AW] && data[(idx + AW) * 4 + 3] >= 128 && !visited[idx + AW]) {
        visited[idx + AW] = 1; queue[qt++] = idx + AW;
      }
    }
    if (qt > bestSize) {
      bestSize = qt;
      bestStart = i;
    }
  }

  if (bestStart >= 0) {
    let qh = 0;
    let qt = 0;
    queue[qt++] = bestStart;
    bestComp[bestStart] = 1;
    while (qh < qt) {
      const idx = queue[qh++];
      const x = idx % AW;
      const y = (idx - x) / AW;
      if (x > 0 && !isBg[idx - 1] && data[(idx - 1) * 4 + 3] >= 128 && !bestComp[idx - 1]) {
        bestComp[idx - 1] = 1; queue[qt++] = idx - 1;
      }
      if (x < AW - 1 && !isBg[idx + 1] && data[(idx + 1) * 4 + 3] >= 128 && !bestComp[idx + 1]) {
        bestComp[idx + 1] = 1; queue[qt++] = idx + 1;
      }
      if (y > 0 && !isBg[idx - AW] && data[(idx - AW) * 4 + 3] >= 128 && !bestComp[idx - AW]) {
        bestComp[idx - AW] = 1; queue[qt++] = idx - AW;
      }
      if (y < AH - 1 && !isBg[idx + AW] && data[(idx + AW) * 4 + 3] >= 128 && !bestComp[idx + AW]) {
        bestComp[idx + AW] = 1; queue[qt++] = idx + AW;
      }
    }
  }

  const ratio = bestSize / N;
  return { mask: bestComp, valid: ratio >= 0.05 && ratio <= 0.92 };
}

function findFace(data: Uint8ClampedArray, mask: Uint8Array, AW: number, AH: number): FaceBox {
  const N = AW * AH;
  let subjCount = 0;
  let satSum = 0;
  let subjMinY = AH;
  let subjMaxY = 0;
  const skinYs: number[] = [];
  const isSkinCand = new Uint8Array(N);

  for (let i = 0; i < N; i++) {
    if (!mask[i]) continue;
    subjCount++;
    const yCoord = Math.floor(i / AW);
    if (yCoord < subjMinY) subjMinY = yCoord;
    if (yCoord > subjMaxY) subjMaxY = yCoord;

    const pi = i * 4;
    const r = data[pi];
    const g = data[pi + 1];
    const b = data[pi + 2];
    satSum += Math.max(r, g, b) - Math.min(r, g, b);

    const Y = 0.299 * r + 0.587 * g + 0.114 * b;
    const Cb = 128 - 0.1687 * r - 0.3313 * g + 0.5 * b;
    const Cr = 128 + 0.5 * r - 0.4187 * g - 0.0813 * b;
    if (Y > 30 && Cr > 136 && Cr < 178 && Cb > 80 && Cb < 132 && r > b) {
      isSkinCand[i] = 1;
      skinYs.push(Y);
    }
  }

  const isGrayscale = (subjCount > 0 ? satSum / subjCount : 0) < 16 || skinYs.length < Math.max(30, N * 0.002);
  const cand = new Uint8Array(N);

  if (isGrayscale) {
    const upperYLimit = subjMinY + Math.max(1, subjMaxY - subjMinY) * 0.7;
    const lumList: number[] = [];
    for (let i = 0; i < N; i++) {
      if (!mask[i]) continue;
      if (Math.floor(i / AW) > upperYLimit) continue;
      const pi = i * 4;
      lumList.push(0.299 * data[pi] + 0.587 * data[pi + 1] + 0.114 * data[pi + 2]);
    }
    const thresh = percentile(lumList, 0.62);
    for (let i = 0; i < N; i++) {
      if (!mask[i] || Math.floor(i / AW) > upperYLimit) continue;
      const pi = i * 4;
      if (0.299 * data[pi] + 0.587 * data[pi + 1] + 0.114 * data[pi + 2] >= thresh) cand[i] = 1;
    }
  } else {
    const minY = 0.55 * percentile(skinYs, 0.9);
    for (let i = 0; i < N; i++) {
      if (!isSkinCand[i]) continue;
      const pi = i * 4;
      if (0.299 * data[pi] + 0.587 * data[pi + 1] + 0.114 * data[pi + 2] >= minY) cand[i] = 1;
    }
  }

  const minBlob = Math.max(30, Math.floor(N * 0.0004));
  const visited = new Uint8Array(N);
  const queue = new Int32Array(N);
  const subjSpan = Math.max(1, subjMaxY - subjMinY);

  let bestScore = -1;
  let bestPixels: number[] = [];
  let bestMinY = 0;
  let bestMaxY = 0;

  for (let i = 0; i < N; i++) {
    if (!cand[i] || visited[i]) continue;
    let qh = 0;
    let qt = 0;
    queue[qt++] = i;
    visited[i] = 1;
    let minX = AW, maxX = 0, minY = AH, maxY = 0, sumX = 0, sumY = 0;
    let touchesEdge = false;

    while (qh < qt) {
      const idx = queue[qh++];
      const x = idx % AW;
      const y = (idx - x) / AW;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
      sumX += x;
      sumY += y;
      if (x === 0 || x === AW - 1 || y === 0 || y === AH - 1) touchesEdge = true;

      if (x > 0 && cand[idx - 1] && !visited[idx - 1]) { visited[idx - 1] = 1; queue[qt++] = idx - 1; }
      if (x < AW - 1 && cand[idx + 1] && !visited[idx + 1]) { visited[idx + 1] = 1; queue[qt++] = idx + 1; }
      if (y > 0 && cand[idx - AW] && !visited[idx - AW]) { visited[idx - AW] = 1; queue[qt++] = idx - AW; }
      if (y < AH - 1 && cand[idx + AW] && !visited[idx + AW]) { visited[idx + AW] = 1; queue[qt++] = idx + AW; }
    }

    if (qt < minBlob) continue;
    const bw = maxX - minX + 1;
    const bh = maxY - minY + 1;
    const aspect = bh / bw;
    const fill = qt / (bw * bh);
    const shape =
      (aspect >= 0.7 && aspect <= 3.0 ? 1 : 0.35) *
      (fill > 0.4 ? 1 : fill > 0.25 ? 0.6 : 0.3);
    const score =
      Math.sqrt(qt) *
      shape *
      (touchesEdge ? 0.12 : 1) *
      (qt > 0.25 * N ? 0.1 : 1) *
      (1 - 0.5 * Math.min(1, Math.abs(sumX / qt - AW * 0.5) / (AW * 0.5))) *
      clamp(1 - 0.55 * ((sumY / qt - subjMinY) / subjSpan), 0.2, 1);

    if (score > bestScore) {
      bestScore = score;
      bestMinY = minY;
      bestMaxY = maxY;
      bestPixels = Array.from(queue.subarray(0, qt));
    }
  }

  if (bestPixels.length === 0) {
    const fw = AW * 0.32;
    const fh = fw * 1.32;
    return { cx: AW * 0.5, cy: AH * 0.14 + fh * 0.5, w: fw, h: fh, top: AH * 0.14, rx: fw * 0.5 * 1.06, ry: fh * 0.5 * 1.06 };
  }

  const topCutoff = bestMinY + (bestMaxY - bestMinY) * 0.45;
  const rowMinX = new Map<number, number>();
  const rowMaxX = new Map<number, number>();
  let sumX = 0;
  let cntTop = 0;
  for (let i = 0; i < bestPixels.length; i++) {
    const idx = bestPixels[i];
    const x = idx % AW;
    const y = (idx - x) / AW;
    if (y > topCutoff) continue;
    sumX += x;
    cntTop++;
    const lo = rowMinX.get(y);
    const hi = rowMaxX.get(y);
    if (lo === undefined || x < lo) rowMinX.set(y, x);
    if (hi === undefined || x > hi) rowMaxX.set(y, x);
  }

  const widths: number[] = [];
  rowMinX.forEach((lo, y) => widths.push((rowMaxX.get(y) ?? lo) - lo + 1));
  const fw = Math.max(12, percentile(widths, 0.7));
  const fh = fw * 1.32;
  const cx = cntTop > 0 ? sumX / cntTop : AW * 0.5;
  const top = bestMinY - 0.08 * fw;
  return { cx, cy: top + fh * 0.5, w: fw, h: fh, top, rx: fw * 0.5 * 1.06, ry: fh * 0.5 * 1.06 };
}

function makeHeadShouldersMask(AW: number, AH: number, face: FaceBox): Uint8Array {
  const mask = new Uint8Array(AW * AH);
  const headRx = face.rx * 1.38;
  const headRy = face.ry * 1.38;
  const shCy = face.cy + face.h * 1.18;
  const shRx = face.w * 1.85;
  const shRy = face.h * 1.35;

  for (let y = 0; y < AH; y++) {
    for (let x = 0; x < AW; x++) {
      const hx = (x - face.cx) / headRx;
      const hy = (y - face.cy) / headRy;
      const sx = (x - face.cx) / shRx;
      const sy = (y - shCy) / shRy;
      if (hx * hx + hy * hy <= 1 || sx * sx + sy * sy <= 1) mask[y * AW + x] = 1;
    }
  }
  return mask;
}

function analyzePhoto(img: HTMLImageElement): AnalyzedPhoto {
  let sx = 0, sy = 0, sw = img.width, sh = img.height;

  const runPass = (cx: number, cy: number, cw: number, ch: number) => {
    const sample = sampleRegionImage(img, cx, cy, cw, ch, 360);
    const { AW, AH, data } = sample;
    const bg1 = removeBackground(data, AW, AH, AW * 0.5, AH * 0.42, AW * 0.13, AH * 0.18);
    let maskForFace = bg1.mask;
    if (!bg1.valid) {
      maskForFace = new Uint8Array(AW * AH);
      for (let i = 0; i < AW * AH; i++) maskForFace[i] = data[i * 4 + 3] >= 128 ? 1 : 0;
    }
    return { AW, AH, data, face: findFace(data, maskForFace, AW, AH) };
  };

  let pass = runPass(sx, sy, sw, sh);
  if (pass.face.h / pass.AH < 0.24 && pass.face.w / pass.AW < 0.26) {
    const scaleX = sw / pass.AW;
    const scaleY = sh / pass.AH;
    const ofw = pass.face.w * scaleX;
    const ofh = pass.face.h * scaleY;
    const newW = Math.min(img.width, ofw * 3.6);
    const newH = Math.min(img.height, ofh * 3.3);
    sx = clamp(sx + pass.face.cx * scaleX - newW * 0.5, 0, Math.max(0, img.width - newW));
    sy = clamp(sy + pass.face.top * scaleY - ofh * 0.75, 0, Math.max(0, img.height - newH));
    sw = newW;
    sh = newH;
    pass = runPass(sx, sy, sw, sh);
  }

  const { AW, AH, data, face } = pass;
  const N = AW * AH;
  const bgFinal = removeBackground(data, AW, AH, face.cx, face.cy, face.rx * 1.2, face.ry * 1.2);
  const mask = bgFinal.valid ? bgFinal.mask : makeHeadShouldersMask(AW, AH, face);

  let subjMinY = AH, subjMaxY = 0;
  const subjLum: number[] = [];
  for (let i = 0; i < N; i++) {
    if (!mask[i]) continue;
    const y = Math.floor(i / AW);
    if (y < subjMinY) subjMinY = y;
    if (y > subjMaxY) subjMaxY = y;
    const pi = i * 4;
    subjLum.push((0.299 * data[pi] + 0.587 * data[pi + 1] + 0.114 * data[pi + 2]) / 255);
  }
  const p2 = percentile(subjLum, 0.02);
  const p985 = Math.max(p2 + 0.02, percentile(subjLum, 0.985));

  const faceLumStretched: number[] = [];
  for (let y = 0; y < AH; y++) {
    for (let x = 0; x < AW; x++) {
      const idx = y * AW + x;
      if (!mask[idx]) continue;
      const ex = (x - face.cx) / face.rx;
      const ey = (y - face.cy) / face.ry;
      if (ex * ex + ey * ey <= 1) {
        const pi = idx * 4;
        const oldL = (0.299 * data[pi] + 0.587 * data[pi + 1] + 0.114 * data[pi + 2]) / 255;
        faceLumStretched.push(clamp((oldL - p2) / (p985 - p2), 0, 1));
      }
    }
  }
  const f60 = clamp(percentile(faceLumStretched, 0.6), 0.05, 0.95);
  const gamma = clamp(Math.log(0.66) / Math.log(f60), 0.35, 3.0);

  const rArr = new Float32Array(N);
  const gArr = new Float32Array(N);
  const bArr = new Float32Array(N);
  const lArr = new Float32Array(N);

  for (let i = 0; i < N; i++) {
    const pi = i * 4;
    const oldL = (0.299 * data[pi] + 0.587 * data[pi + 1] + 0.114 * data[pi + 2]) / 255;
    const newL = Math.pow(clamp((oldL - p2) / (p985 - p2), 0, 1), gamma);
    const scale = oldL > 1e-4 ? newL / oldL : 1;
    rArr[i] = clamp(data[pi] * scale, 0, 255);
    gArr[i] = clamp(data[pi + 1] * scale, 0, 255);
    bArr[i] = clamp(data[pi + 2] * scale, 0, 255);
    lArr[i] = newL;
  }

  let sumFR = 0, sumFG = 0, sumFB = 0, sumFL = 0, cntF = 0;
  for (let y = 0; y < AH; y++) {
    for (let x = 0; x < AW; x++) {
      const idx = y * AW + x;
      if (!mask[idx]) continue;
      const ex = (x - face.cx) / face.rx;
      const ey = (y - face.cy) / face.ry;
      if (ex * ex + ey * ey <= 0.25) {
        sumFR += rArr[idx]; sumFG += gArr[idx]; sumFB += bArr[idx]; sumFL += lArr[idx]; cntF++;
      }
    }
  }
  const faceAvgR = cntF > 0 ? sumFR / cntF : 200;
  const faceAvgG = cntF > 0 ? sumFG / cntF : 165;
  const faceAvgB = cntF > 0 ? sumFB / cntF : 145;
  const faceL = Math.max(0.3, cntF > 0 ? sumFL / cntF : 0.62);

  const skin = new Uint8Array(N);
  for (let i = 0; i < N; i++) {
    if (!mask[i]) continue;
    const d = Math.hypot(rArr[i] - faceAvgR, gArr[i] - faceAvgG, bArr[i] - faceAvgB);
    if (d < 62 && lArr[i] > 0.6 * faceL) skin[i] = 1;
  }

  const bust = new Uint8Array(N);
  const realEdge = new Uint8Array(N);
  const halfAW = AW * 0.5;
  for (let y = 0; y < AH; y++) {
    for (let x = 0; x < AW; x++) {
      const idx = y * AW + x;
      if (!mask[idx]) continue;
      const dx = (x - face.cx) / halfAW;
      if (y < AH * 0.985 - AH * 0.06 * dx * dx) {
        bust[idx] = 1;
        const onImgEdge = x === 0 || x === AW - 1 || y === 0;
        if (onImgEdge || !mask[idx - 1] || !mask[idx + 1] || !mask[idx - AW] || (y < AH - 1 && !mask[idx + AW])) {
          realEdge[idx] = 1;
        }
      }
    }
  }

  const IW = AW + 1;
  const integralL = new Float64Array(IW * (AH + 1));
  for (let y = 0; y < AH; y++) {
    let rowSum = 0;
    for (let x = 0; x < AW; x++) {
      rowSum += lArr[y * AW + x];
      integralL[(y + 1) * IW + (x + 1)] = integralL[y * IW + (x + 1)] + rowSum;
    }
  }

  const blur = new Float32Array(N);
  for (let y = 1; y < AH - 1; y++) {
    for (let x = 1; x < AW - 1; x++) {
      const i = y * AW + x;
      blur[i] =
        (lArr[i - AW - 1] + 2 * lArr[i - AW] + lArr[i - AW + 1] +
          2 * lArr[i - 1] + 4 * lArr[i] + 2 * lArr[i + 1] +
          lArr[i + AW - 1] + 2 * lArr[i + AW] + lArr[i + AW + 1]) / 16;
    }
  }

  const grad = new Float32Array(N);
  for (let y = 1; y < AH - 1; y++) {
    for (let x = 1; x < AW - 1; x++) {
      const i = y * AW + x;
      if (!bust[i]) continue;
      const gx = -blur[i - AW - 1] + blur[i - AW + 1] - 2 * blur[i - 1] + 2 * blur[i + 1] - blur[i + AW - 1] + blur[i + AW + 1];
      const gy = -blur[i - AW - 1] - 2 * blur[i - AW] - blur[i - AW + 1] + blur[i + AW - 1] + 2 * blur[i + AW] + blur[i + AW + 1];
      grad[i] = Math.hypot(gx, gy);
    }
  }

  return { AW, AH, r: rArr, g: gArr, b: bArr, L: lArr, mask, bust, realEdge, skin, face, faceL, faceAvgR, faceAvgG, faceAvgB, subjMinY, subjMaxY, integralL, grad };
}

function computeDroneColor(r: number, g: number, b: number, L: number, isSkinOrFace: boolean): [number, number, number] {
  let cr = r * 1.35 + 30;
  let cg = g * 1.35 + 20;
  let cb = b * 1.35 + 25;
  const mean = (cr + cg + cb) / 3;
  cr = Math.max(0, mean + (cr - mean) * 1.45);
  cg = Math.max(0, mean + (cg - mean) * 1.45);
  cb = Math.max(0, mean + (cb - mean) * 1.45);
  const mx = Math.max(cr, cg, cb, 1e-4);
  cr = (cr / mx) * 255;
  cg = (cg / mx) * 255;
  cb = (cb / mx) * 255;
  if (isSkinOrFace) {
    const v = Math.min(1, 0.5 + 0.7 * Math.pow(Math.max(0, L), 0.9));
    cr *= v; cg *= v; cb *= v;
  } else {
    cr = cr * 0.62 + 255 * 0.3;
    cg = cg * 0.62 + 255 * 0.3;
    cb = cb * 0.62 + 255 * 0.3;
  }
  return [clamp(Math.round(cr), 0, 255), clamp(Math.round(cg), 0, 255), clamp(Math.round(cb), 0, 255)];
}

// ---------- Offscreen Skyline & Starfield ----------
function buildStars(W: number, H: number): StarDot[] {
  const count = clamp(Math.round((W * H) / 11000), 60, 180);
  const stars: StarDot[] = [];
  const horizon = H * 0.965;
  for (let i = 0; i < count; i++) {
    const y = Math.random() * horizon * 0.88;
    const horizonFade = clamp(1 - y / (horizon * 0.92), 0.1, 1);
    stars.push({
      x: Math.random() * W,
      y,
      r: Math.random() < 0.15 ? 1.35 : 0.85,
      baseAlpha: (0.2 + Math.random() * 0.55) * horizonFade,
      speed: 0.7 + Math.random() * 1.8,
      phase: Math.random() * Math.PI * 2,
    });
  }
  return stars;
}

function buildSkylineCanvas(W: number, H: number, dpr: number, atmosphere: AtmosphereMode): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(W * dpr));
  c.height = Math.max(1, Math.round(H * dpr));
  const ctx = c.getContext('2d')!;
  ctx.scale(dpr, dpr);

  const horizon = H * 0.965;
  const atm = ATMOSPHERES[atmosphere];

  // Atmospheric city glow rising behind buildings
  const glow = ctx.createLinearGradient(0, H * 0.77, 0, horizon);
  glow.addColorStop(0, atm.glowTop);
  glow.addColorStop(1, atm.glowBottom);
  ctx.fillStyle = glow;
  ctx.fillRect(0, H * 0.77, W, horizon - H * 0.77);

  // Subtle distant background ridge for real depth
  const widthScale = clamp(W / 1100, 0.45, 1);
  let dx = 0;
  ctx.fillStyle = 'rgba(8, 9, 20, 0.65)';
  while (dx < W) {
    const bw = (26 + Math.random() * 68) * widthScale;
    const bh = H * (0.045 + Math.random() * Math.random() * (W > H ? 0.115 : 0.08));
    ctx.fillRect(dx, horizon - bh, bw + 1, bh + 1);
    dx += bw * 0.92;
  }

  // Foreground crisp dark city skyline
  const maxHeightFrac = W > H ? 0.1 : 0.07;
  let x = 0;
  while (x < W) {
    const bw = (18 + Math.random() * 55) * widthScale;
    const rr = Math.random();
    const bh = H * (0.03 + rr * rr * maxHeightFrac);
    const by = horizon - bh;

    ctx.fillStyle = '#030306';
    ctx.fillRect(x, by, bw + 0.5, bh + 1);

    // Subtle roof edge highlight from city skyglow
    ctx.fillStyle = 'rgba(255, 220, 185, 0.045)';
    ctx.fillRect(x, by, bw, 1);

    // 12% get a 2px antenna of height 2.5% H (with tiny aviation warning dot on tallest)
    if (Math.random() < 0.12) {
      const antH = H * 0.025;
      const ax = Math.round(x + bw * 0.5) - 1;
      ctx.fillStyle = '#030306';
      ctx.fillRect(ax, by - antH, 2, antH);
      if (bh > H * 0.065) {
        ctx.fillStyle = 'rgba(255, 85, 70, 0.55)';
        ctx.fillRect(ax, by - antH - 1, 2, 2);
      }
    }

    // Lit windows on 6x7 grid, 6% lit as 2x2 px dots
    for (let wy = by + 6; wy < horizon - 4; wy += 7) {
      for (let wx = x + 4; wx < x + bw - 5; wx += 6) {
        if (Math.random() < 0.06) {
          const green = Math.floor(190 + Math.random() * 50);
          const alpha = (0.25 + Math.random() * 0.35).toFixed(2);
          ctx.fillStyle = `rgba(255,${green},120,${alpha})`;
          ctx.fillRect(Math.round(wx), Math.round(wy), 2, 2);
        }
      }
    }
    x += bw;
  }

  ctx.fillStyle = '#020205';
  ctx.fillRect(0, horizon, W, H - horizon + 2);
  return c;
}

// ---------- Cinematic Auto Sequence (52 s seamless loop) ----------
interface AutoSegment {
  start: number;
  end: number;
  formation: ActiveFormation;
  transitionDur: number;
  intensity: number;
}

const AUTO_LOOP_DURATION = 52;
const AUTO_TIMELINE: AutoSegment[] = [
  { start: 0, end: 7.5, formation: 'globe', transitionDur: 3.4, intensity: 0.42 },
  { start: 7.5, end: 13.0, formation: 'heart', transitionDur: 2.8, intensity: 0.58 },
  { start: 13.0, end: 18.5, formation: 'galaxy', transitionDur: 3.0, intensity: 0.68 },
  { start: 18.5, end: 23.5, formation: 'star', transitionDur: 2.6, intensity: 0.72 },
  { start: 23.5, end: 28.0, formation: 'wave', transitionDur: 2.4, intensity: 0.62 },
  { start: 28.0, end: 40.5, formation: 'portrait', transitionDur: 3.5, intensity: 0.9 },
  { start: 40.5, end: 45.2, formation: 'name', transitionDur: 2.6, intensity: 0.78 },
  { start: 45.2, end: 52.0, formation: 'finale', transitionDur: 2.8, intensity: 1.0 },
];

const BLINK_TIMES = [1.2, 5.1, 5.45, 9.6, 13.4];

// ---------- Main Engine ----------
export class DroneShowEngine {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private skylineCanvas: HTMLCanvasElement | null = null;
  private stars: StarDot[] = [];
  public audio: CinematicAudioEngine;

  private W = 1280;
  private H = 720;
  private dpr = 1;

  private photo: AnalyzedPhoto | null = null;
  private config: ShowConfig;
  private layout: PortraitLayout | null = null;
  private drones: Drone[] = [];
  private skinRgb: [number, number, number] = [235, 195, 175];

  private mode: FormationMode = 'auto';
  private activeFormation: ActiveFormation = 'globe';
  private transitionTime = 0;
  private transitionDuration = 3.2;

  private showTime = 0;
  private totalTime = 0;
  private playing = true;
  private showStarted = false;

  private rockets: Rocket[] = [];
  private sparks: Spark[] = [];
  private flashes: Flash[] = [];
  private nextRocketIn = 0.7;

  private rafId: number | null = null;
  private lastTs = 0;
  private lastStatusEmit = 0;
  private onStatus?: (status: ShowStatus) => void;

  // Optional MediaRecorder video export
  private recorder: MediaRecorder | null = null;
  private recordedChunks: Blob[] = [];
  private videoMime: string | null = null;

  constructor(
    canvas: HTMLCanvasElement,
    initialConfig: ShowConfig,
    onStatus?: (status: ShowStatus) => void
  ) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d')!;
    this.config = { ...initialConfig };
    this.onStatus = onStatus;
    this.audio = new CinematicAudioEngine(loadAudioSettings());
    this.videoMime = this.detectVideoMime();
    this.resize();
    this.rebuildDrones();
  }

  private detectVideoMime(): string | null {
    if (typeof window === 'undefined' || typeof MediaRecorder === 'undefined') return null;
    if (typeof this.canvas.captureStream !== 'function') return null;
    const candidates = [
      'video/webm;codecs=vp9',
      'video/webm;codecs=vp8',
      'video/webm',
      'video/mp4',
    ];
    for (const m of candidates) {
      if (MediaRecorder.isTypeSupported(m)) return m;
    }
    return null;
  }

  start(): void {
    if (this.rafId !== null) return;
    this.lastTs = performance.now();
    const tick = (now: number) => {
      const rawDt = Math.min(0.05, Math.max(0.001, (now - this.lastTs) / 1000));
      this.lastTs = now;
      if (this.playing) {
        this.update(rawDt * this.config.speed);
      }
      this.renderFrame(this.ctx, this.W, this.H, this.totalTime, true);
      if (this.onStatus && now - this.lastStatusEmit > 160) {
        this.lastStatusEmit = now;
        this.emitStatus();
      }
      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  destroy(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this.stopVideoRecording();
    this.audio.destroy();
  }

  getStatus(): ShowStatus {
    return {
      playing: this.playing,
      hasPhoto: this.photo !== null,
      mode: this.mode,
      activeFormation: this.activeFormation,
      droneCount: this.drones.filter((d) => !d.isEyelidOnly).length,
      videoSupported: this.videoMime !== null,
      recording: this.recorder !== null && this.recorder.state === 'recording',
      progress: this.mode === 'auto' ? this.showTime / AUTO_LOOP_DURATION : 1,
    };
  }

  private emitStatus(): void {
    this.onStatus?.(this.getStatus());
  }

  resize(): void {
    this.W = Math.max(1, window.innerWidth);
    this.H = Math.max(1, window.innerHeight);
    this.dpr = Math.min(2, window.devicePixelRatio || 1);
    this.canvas.width = Math.round(this.W * this.dpr);
    this.canvas.height = Math.round(this.H * this.dpr);
    this.canvas.style.width = `${this.W}px`;
    this.canvas.style.height = `${this.H}px`;
    this.skylineCanvas = buildSkylineCanvas(this.W, this.H, this.dpr, this.config.atmosphere);
    this.stars = buildStars(this.W, this.H);
    this.rebuildDrones();
  }

  beginShow(): void {
    this.showStarted = true;
    this.playing = true;
    this.showTime = 0;
    this.audio.unlock();
    this.audio.setPaused(false);
    this.snapFromLaunch();
    this.transitionTo('globe', 3.4, true);
    this.emitStatus();
  }

  setPhoto(img: HTMLImageElement): void {
    this.photo = analyzePhoto(img);
    this.showStarted = true;
    this.playing = true;
    this.showTime = 0;
    this.rebuildDrones();
    this.snapFromLaunch();
    this.mode = 'auto';
    this.transitionTo('globe', 3.2, false);
    this.emitStatus();
  }

  updateConfig(partial: Partial<ShowConfig>): void {
    const prevAtmosphere = this.config.atmosphere;
    const prevDensity = this.config.density;
    const prevName = this.config.name;
    const prevMsg = this.config.message;
    const prevPalette = this.config.dronePalette;

    this.config = { ...this.config, ...partial };

    if (this.config.atmosphere !== prevAtmosphere) {
      this.skylineCanvas = buildSkylineCanvas(this.W, this.H, this.dpr, this.config.atmosphere);
    }
    if (
      this.config.density !== prevDensity ||
      this.config.name !== prevName ||
      this.config.message !== prevMsg
    ) {
      this.rebuildDrones();
    } else if (this.config.dronePalette !== prevPalette) {
      this.recolorDrones();
    }
    this.emitStatus();
  }

  setPlaying(playing: boolean): void {
    this.playing = playing;
    this.audio.setPaused(!playing);
    this.emitStatus();
  }

  togglePlay(): void {
    this.setPlaying(!this.playing);
  }

  replay(): void {
    this.showStarted = true;
    this.playing = true;
    this.mode = 'auto';
    this.showTime = 0;
    this.rockets = [];
    this.sparks = [];
    this.flashes = [];
    this.nextRocketIn = 0.45;
    this.snapFromLaunch();
    this.transitionTo('globe', 3.4, true);
    this.audio.setPaused(false);
    this.emitStatus();
  }

  setFormationMode(mode: FormationMode): void {
    this.showStarted = true;
    this.mode = mode;
    if (mode === 'auto') {
      const seg = this.segmentForTime(this.showTime);
      this.transitionTo(seg.formation, 2.6, true);
    } else {
      // If portrait requested without photo, gently show finale/heart/name
      const target: ActiveFormation = mode === 'portrait' && !this.photo ? 'heart' : mode;
      this.transitionTo(target, 2.6, true);
    }
    this.emitStatus();
  }

  jumpToReveal(): void {
    if (!this.showStarted) return;
    if (this.photo) {
      this.showTime = 28.0;
      this.transitionTo('portrait', 3.0, true);
    } else {
      this.transitionTo('heart', 2.4, true);
    }
    this.emitStatus();
  }

  getAudioSettings(): AudioSettings {
    return this.audio.getSettings();
  }

  updateAudio(partial: Partial<AudioSettings>, fromUserGesture = false): void {
    this.audio.updateSettings(partial, fromUserGesture);
  }

  private segmentForTime(t: number): AutoSegment {
    for (let i = 0; i < AUTO_TIMELINE.length; i++) {
      if (t >= AUTO_TIMELINE[i].start && t < AUTO_TIMELINE[i].end) {
        return AUTO_TIMELINE[i];
      }
    }
    return AUTO_TIMELINE[0];
  }

  private snapFromLaunch(): void {
    for (let i = 0; i < this.drones.length; i++) {
      const dr = this.drones[i];
      dr.fromX = dr.lx;
      dr.fromY = dr.ly;
      dr.fromA = 0.08;
      dr.cx = dr.lx;
      dr.cy = dr.ly;
      dr.ca = 0.08;
    }
  }

  private transitionTo(formation: ActiveFormation, duration: number, withSound: boolean): void {
    for (let i = 0; i < this.drones.length; i++) {
      const dr = this.drones[i];
      dr.fromX = dr.cx;
      dr.fromY = dr.cy;
      dr.fromA = dr.ca;
    }
    this.activeFormation = formation;
    this.transitionTime = 0;
    this.transitionDuration = Math.max(0.8, duration);
    if (withSound) {
      this.audio.playTransitionWhoosh(Math.min(2.6, duration));
      if (formation === 'finale') this.audio.playFinaleChord();
    }
  }

  private densityFactor(): number {
    if (this.config.density === 'high') return 1.28;
    if (this.config.density === 'balanced') return 0.85;
    // Auto: adaptive for mobile / low-core devices
    const cores = typeof navigator !== 'undefined' ? navigator.hardwareConcurrency || 4 : 4;
    const isSmall = Math.min(this.W, this.H) < 560;
    if (isSmall || cores <= 2) return 0.72;
    return 1.0;
  }

  private recolorDrones(): void {
    const pal = this.config.dronePalette;
    for (let i = 0; i < this.drones.length; i++) {
      const dr = this.drones[i];
      if (dr.isEyelidOnly) continue;
      const [rr, gg, bb] = tintForPalette(dr.natR, dr.natG, dr.natB, pal, dr.isPortrait, dr.isName);
      dr.r = rr;
      dr.g = gg;
      dr.b = bb;
      dr.color = rgbStr(rr, gg, bb);
      dr.core = mixTowardWhite(rr, gg, bb, 0.7);
    }
  }

  private rebuildDrones(): void {
    const W = this.W;
    const H = this.H;
    const horizon = H * 0.965;
    const hasName = this.config.name.trim().length > 0;
    const hasMsg = this.config.message.trim().length > 0;
    const df = this.densityFactor();

    if (!this.photo) {
      // Ambient formation-only show when no photo is loaded yet
      const baseCount = Math.round(clamp((W * H) / 1000, 750, 1650) * df);
      const centerX = W * 0.5;
      const centerY = H * 0.43;
      const radius = Math.min(W * 0.34, H * 0.3);
      this.layout = {
        left: centerX - radius,
        top: centerY - radius,
        portraitW: radius * 2,
        portraitH: radius * 2,
        textH: hasName ? Math.min(H * 0.06, W * 0.1) : 0,
        msgH: hasMsg ? Math.min(H * 0.036, W * 0.055) : 0,
        gap: H * 0.02,
        scale: 1,
        horizon,
        room: horizon - H * 0.12,
        blockH: radius * 2,
        centerX,
        centerY,
        faceCx: centerX,
        faceCy: centerY,
        faceBottom: centerY + radius * 0.5,
        faceW: radius * 0.8,
        faceH: radius,
        globeRadius: radius,
        spacing: 8,
      };

      const globePts = generateGlobePoints(baseCount);
      const heartPts = generateHeartPoints(baseCount);
      const starPts = generateStarPoints(baseCount);
      const galaxyPts = generateGalaxyPoints(baseCount);
      const wavePts = generateWavePoints(baseCount);
      const labelLines = [
        ...(hasName ? buildTextStrokePoints(this.config.name, centerX, hasMsg ? centerY - H * 0.04 : centerY, Math.min(H * 0.09, W * 0.13), W * 0.84, 24) : []),
        ...(hasMsg ? buildTextStrokePoints(this.config.message, centerX, hasName ? centerY + H * 0.06 : centerY, Math.min(H * 0.055, W * 0.08), W * 0.84, 28) : []),
      ];
      const namePts = mapTextPointsToDrones(
        labelLines.length ? labelLines : buildTextStrokePoints('DRONE SHOW', centerX, centerY, Math.min(H * 0.08, W * 0.12), W * 0.8, 24),
        baseCount,
        centerX,
        centerY,
        radius
      );

      const drones: Drone[] = [];
      const rows = 10;
      const cols = Math.max(1, Math.ceil(baseCount / rows));
      for (let i = 0; i < baseCount; i++) {
        const g = globePts[i];
        const col = Math.floor(i / rows);
        const row = i % rows;
        const lx = 0.06 * W + (cols > 1 ? col / (cols - 1) : 0.5) * 0.88 * W;
        const ly = 0.975 * H + row * 0.0016 * H;

        // Warm gold / crisp white-blue ambient palette
        const mix = i % 3;
        const natR = mix === 0 ? 255 : mix === 1 ? 235 : 190;
        const natG = mix === 0 ? 210 : mix === 1 ? 240 : 225;
        const natB = mix === 0 ? 138 : mix === 1 ? 255 : 255;
        const [rr, gg, bb] = tintForPalette(natR, natG, natB, this.config.dronePalette, false, false);

        drones.push({
          tx: centerX + g.x * radius,
          ty: centerY + g.y * radius,
          lx,
          ly,
          cx: this.drones[i]?.cx ?? lx,
          cy: this.drones[i]?.cy ?? ly,
          ca: this.drones[i]?.ca ?? 0.4,
          fromX: this.drones[i]?.fromX ?? lx,
          fromY: this.drones[i]?.fromY ?? ly,
          fromA: this.drones[i]?.fromA ?? 0.4,
          globe: g,
          heart: heartPts[i],
          star: starPts[i],
          galaxy: galaxyPts[i],
          wave: wavePts[i],
          namePt: namePts[i],
          d: Math.random() * 0.22,
          natR, natG, natB,
          r: rr, g: gg, b: bb,
          color: rgbStr(rr, gg, bb),
          core: mixTowardWhite(rr, gg, bb, 0.7),
          baseAlpha: 0.95,
          isPortrait: false,
          isName: false,
          isHair: false,
          hairWeight: 0,
          hairSide: 0,
          isEye: false,
          isEyelidOnly: false,
          isFinaleCrown: i % 4 === 0,
        });
      }
      this.drones = drones;
      return;
    }

    // Full photo portrait layout (preserved tuned math)
    const photo = this.photo;
    const textH = hasName ? Math.min(H * 0.06, W * 0.1) : 0;
    const msgH = hasMsg ? Math.min(H * 0.032, W * 0.05) : 0;
    const gap = hasName || hasMsg ? H * 0.02 : 0;
    const room = horizon - H * (W > H ? 0.14 : 0.11);
    const totalTextH = textH + (hasName && hasMsg ? H * 0.014 : 0) + msgH;
    const scale = Math.min((W * 0.9) / photo.AW, (room - totalTextH - gap) / photo.AH);
    const portraitW = photo.AW * scale;
    const portraitH = photo.AH * scale;
    const spare = room - portraitH - gap - totalTextH;
    const top = Math.max(H * 0.025, W > H ? spare - H * 0.04 : spare * 0.45);
    const left = (W - portraitW) * 0.5;
    const blockH = portraitH + gap + totalTextH;

    let skinArea = 0;
    for (let y = 0; y < photo.AH; y++) {
      for (let x = 0; x < photo.AW; x++) {
        const idx = y * photo.AW + x;
        if (!photo.bust[idx]) continue;
        const ex = (x - photo.face.cx) / photo.face.rx;
        const ey = (y - photo.face.cy) / photo.face.ry;
        if (photo.skin[idx] || ex * ex + ey * ey <= 1) skinArea++;
      }
    }
    const targetDensity = 2400 * 0.62 * clamp(portraitW / 900, 0.6, 1) * df;
    const sp = Math.max(4.4, Math.sqrt((skinArea * scale * scale) / Math.max(200, targetDensity)));

    const layout: PortraitLayout = {
      left, top, portraitW, portraitH, textH, msgH, gap, scale, horizon, room, blockH,
      centerX: W * 0.5,
      centerY: top + blockH * 0.47,
      faceCx: left + photo.face.cx * scale,
      faceCy: top + photo.face.cy * scale,
      faceBottom: top + (photo.face.cy + photo.face.h * 0.5) * scale,
      faceW: photo.face.w * scale,
      faceH: photo.face.h * scale,
      globeRadius: 0.4 * Math.min(W, blockH),
      spacing: sp,
    };
    this.layout = layout;

    const { AW, AH, r, g, b, L, bust, realEdge, skin, face, faceL, integralL, grad, subjMinY, subjMaxY } = photo;
    const rad = Math.max(1, Math.round((sp / scale) * 0.4));
    const IW = AW + 1;
    const skinRgb = computeDroneColor(photo.faceAvgR, photo.faceAvgG, photo.faceAvgB, faceL, true);
    this.skinRgb = skinRgb;

    const localAvg17 = (px: number, py: number): number => {
      const x0 = clamp(px - 8, 0, AW - 1);
      const y0 = clamp(py - 8, 0, AH - 1);
      const x1 = clamp(px + 8, 0, AW - 1) + 1;
      const y1 = clamp(py + 8, 0, AH - 1) + 1;
      return (
        (integralL[y1 * IW + x1] - integralL[y0 * IW + x1] - integralL[y1 * IW + x0] + integralL[y0 * IW + x0]) /
        ((x1 - x0) * (y1 - y0))
      );
    };

    const patchStats = (px: number, py: number) => {
      const x0 = Math.max(0, px - rad), x1 = Math.min(AW - 1, px + rad);
      const y0 = Math.max(0, py - rad), y1 = Math.min(AH - 1, py + rad);
      let sr = 0, sg = 0, sb = 0, sl = 0, cnt = 0, skinCnt = 0, darkCnt = 0, whiteCnt = 0;
      for (let y = y0; y <= y1; y++) {
        for (let x = x0; x <= x1; x++) {
          const idx = y * AW + x;
          if (!photo.mask[idx]) continue;
          sr += r[idx]; sg += g[idx]; sb += b[idx]; sl += L[idx]; cnt++;
          if (skin[idx]) skinCnt++;
          if (L[idx] < faceL * 0.38) darkCnt++;
          if (L[idx] > faceL * 0.85) {
            const [, sat] = rgbToHsv(r[idx], g[idx], b[idx]);
            if (sat < 0.22) whiteCnt++;
          }
        }
      }
      if (cnt === 0) {
        const idx = clamp(py, 0, AH - 1) * AW + clamp(px, 0, AW - 1);
        return { r: r[idx], g: g[idx], b: b[idx], L: L[idx], skinFrac: skin[idx] ? 1 : 0, darkFrac: L[idx] < faceL * 0.38 ? 1 : 0, whiteFrac: 0, isLip: false };
      }
      const ar = sr / cnt, ag = sg / cnt, ab = sb / cnt;
      const [hue, sat] = rgbToHsv(ar, ag, ab);
      return { r: ar, g: ag, b: ab, L: sl / cnt, skinFrac: skinCnt / cnt, darkFrac: darkCnt / cnt, whiteFrac: whiteCnt / cnt, isLip: (hue < 15 || hue > 335) && sat > 0.3 };
    };

    const inFaceOval = (x: number, y: number): boolean => {
      const ex = (x - face.cx) / face.rx;
      const ey = (y - face.cy) / face.ry;
      return ex * ex + ey * ey <= 1;
    };

    const isFaceGap = (px: number, py: number, ps: ReturnType<typeof patchStats>): boolean =>
      ps.darkFrac > 0.3 || ps.L < faceL * 0.6 || (!ps.isLip && ps.L < 0.8 * localAvg17(px, py));

    const fadeAlpha = (py: number): number => 0.12 + 0.88 * smoothstep((AH * 0.985 - py) / (AH * 0.2));

    const hash = new SpatialHash(sp);
    const eyelidHash = new SpatialHash(sp);
    const drones: Drone[] = [];

    const zeroPt: Point3D = { x: 0, y: 0, z: 0 };

    const pushPortraitDrone = (
      px: number,
      py: number,
      sr: number,
      sg: number,
      sb: number,
      sL: number,
      isSkinOrFace: boolean,
      isHair: boolean,
      isEye: boolean,
      isEyelidOnly: boolean
    ) => {
      const sx = left + px * scale;
      const sy = top + py * scale;
      const [natR, natG, natB] = isEyelidOnly ? skinRgb : computeDroneColor(sr, sg, sb, sL, isSkinOrFace);
      const [rr, gg, bb] = isEyelidOnly
        ? [natR, natG, natB]
        : tintForPalette(natR, natG, natB, this.config.dronePalette, true, false);
      const ovalDist = Math.hypot((px - face.cx) / face.rx, (py - face.cy) / face.ry);
      const hairWeight = isHair ? clamp((py - subjMinY) / Math.max(1, subjMaxY - subjMinY), 0, 1) * smoothstep((ovalDist - 1.0) / 0.35) : 0;

      drones.push({
        tx: sx, ty: sy, lx: 0, ly: 0,
        cx: sx, cy: sy, ca: 0.85,
        fromX: sx, fromY: sy, fromA: 0.85,
        globe: zeroPt, heart: zeroPt, star: zeroPt, galaxy: zeroPt, wave: zeroPt, namePt: zeroPt,
        d: Math.random() * 0.22,
        natR, natG, natB, r: rr, g: gg, b: bb,
        color: rgbStr(rr, gg, bb),
        core: mixTowardWhite(rr, gg, bb, 0.7),
        baseAlpha: fadeAlpha(py),
        isPortrait: true, isName: false, isHair, hairWeight,
        hairSide: px < face.cx ? -1 : 1,
        isEye, isEyelidOnly,
        isFinaleCrown: false,
      });
    };

    // 1) Silhouette
    for (let y = 0; y < AH; y++) {
      for (let x = 0; x < AW; x++) {
        if (!realEdge[y * AW + x]) continue;
        const sx = left + x * scale;
        const sy = top + y * scale;
        if (hash.hasWithin(sx, sy, sp * 0.92)) continue;
        hash.add(sx, sy);

        let nx = 0, ny = 0;
        for (let oy = -2; oy <= 2; oy++) {
          for (let ox = -2; ox <= 2; ox++) {
            if (photo.mask[clamp(y + oy, 0, AH - 1) * AW + clamp(x + ox, 0, AW - 1)]) {
              nx += ox; ny += oy;
            }
          }
        }
        const nLen = Math.hypot(nx, ny);
        const ps = patchStats(
          clamp(Math.round(nLen > 1e-3 ? x + (nx / nLen) * 2.2 * rad : x), 0, AW - 1),
          clamp(Math.round(nLen > 1e-3 ? y + (ny / nLen) * 2.2 * rad : y), 0, AH - 1)
        );
        const onFace = inFaceOval(x, y);
        pushPortraitDrone(x, y, ps.r, ps.g, ps.b, ps.L, onFace || ps.skinFrac > 0.5, !onFace && ps.L < faceL * 0.65 && y < face.cy + face.h * 0.9, false, false);
      }
    }

    // 2) Hex skin fill
    const hexRow = sp * 0.866;
    const skinMin = sp * 0.62;
    let rowIdx = 0;
    for (let sy = top; sy <= top + portraitH; sy += hexRow, rowIdx++) {
      const py = Math.round((sy - top) / scale);
      if (py < 0 || py >= AH) continue;
      for (let sx = left + (rowIdx % 2 === 1 ? sp * 0.5 : 0); sx <= left + portraitW; sx += sp) {
        const px = Math.round((sx - left) / scale);
        if (px < 0 || px >= AW || !bust[py * AW + px]) continue;
        const onFace = inFaceOval(px, py);
        const ps = patchStats(px, py);
        if (!onFace && ps.skinFrac <= 0.5) continue;
        const relEyeY = (py - face.top) / Math.max(1, face.h);
        const inEyeBand = onFace && relEyeY >= 0.12 && relEyeY <= 0.5;
        if (onFace && isFaceGap(px, py, ps)) {
          if (inEyeBand && !hash.hasWithin(sx, sy, skinMin) && !eyelidHash.hasWithin(sx, sy, skinMin)) {
            eyelidHash.add(sx, sy);
            pushPortraitDrone(px, py, photo.faceAvgR, photo.faceAvgG, photo.faceAvgB, faceL, true, false, false, true);
          }
          continue;
        }
        if (hash.hasWithin(sx, sy, skinMin)) continue;
        hash.add(sx, sy);
        pushPortraitDrone(px, py, ps.r, ps.g, ps.b, ps.L, true, false, inEyeBand && ps.darkFrac > 0.04 && ps.whiteFrac > 0.04, false);
      }
    }

    // 3) Hair and clothing lines
    const gradVals: number[] = [];
    const lineCands: Array<{ px: number; py: number; g: number }> = [];
    for (let y = 1; y < AH - 1; y++) {
      for (let x = 1; x < AW - 1; x++) {
        const idx = y * AW + x;
        if (!bust[idx] || skin[idx] || inFaceOval(x, y)) continue;
        if (grad[idx] > 0) gradVals.push(grad[idx]);
      }
    }
    const gradThresh = percentile(gradVals, 0.62);
    for (let y = 1; y < AH - 1; y++) {
      for (let x = 1; x < AW - 1; x++) {
        const idx = y * AW + x;
        if (!bust[idx] || skin[idx] || inFaceOval(x, y)) continue;
        if (grad[idx] >= gradThresh && grad[idx] > 0) lineCands.push({ px: x, py: y, g: grad[idx] });
      }
    }
    lineCands.sort((a, b) => b.g - a.g);
    for (let i = 0; i < lineCands.length; i++) {
      const c = lineCands[i];
      const sx = left + c.px * scale;
      const sy = top + c.py * scale;
      if (hash.hasWithin(sx, sy, sp * 0.98)) continue;
      hash.add(sx, sy);
      const ps = patchStats(c.px, c.py);
      pushPortraitDrone(c.px, c.py, ps.r, ps.g, ps.b, ps.L, false, ps.L < faceL * 0.72 && c.py < face.cy + face.h * 1.1, false, false);
    }

    // 4) Single-stroke name & optional message under portrait
    const nameCenterY = top + portraitH + gap + textH * 0.5;
    const msgCenterY = hasName
      ? top + portraitH + gap + textH + H * 0.014 + msgH * 0.5
      : top + portraitH + gap + msgH * 0.5;
    const namePtsScreen = [
      ...(hasName ? buildTextStrokePoints(this.config.name, W * 0.5, nameCenterY, textH, W * 0.82, 24) : []),
      ...(hasMsg ? buildTextStrokePoints(this.config.message, W * 0.5, msgCenterY, msgH, W * 0.84, 30) : []),
    ];
    for (let i = 0; i < namePtsScreen.length; i++) {
      const [rr, gg, bb] = tintForPalette(255, 196, 140, this.config.dronePalette, false, true);
      drones.push({
        tx: namePtsScreen[i].x, ty: namePtsScreen[i].y,
        lx: 0, ly: 0, cx: namePtsScreen[i].x, cy: namePtsScreen[i].y, ca: 1,
        fromX: namePtsScreen[i].x, fromY: namePtsScreen[i].y, fromA: 1,
        globe: zeroPt, heart: zeroPt, star: zeroPt, galaxy: zeroPt, wave: zeroPt, namePt: zeroPt,
        d: Math.random() * 0.22,
        natR: 255, natG: 196, natB: 140, r: rr, g: gg, b: bb,
        color: rgbStr(rr, gg, bb), core: mixTowardWhite(rr, gg, bb, 0.7),
        baseAlpha: 1, isPortrait: false, isName: true,
        isHair: false, hairWeight: 0, hairSide: 0, isEye: false, isEyelidOnly: false, isFinaleCrown: false,
      });
    }

    // Map launch spots & every 3D formation across the visible drones
    const visible = drones.filter((d) => !d.isEyelidOnly);
    const N = visible.length;
    const byX = visible.slice().sort((a, b) => a.tx - b.tx);
    const rows = 10;
    const cols = Math.max(1, Math.ceil(N / rows));
    for (let i = 0; i < N; i++) {
      const col = Math.floor(i / rows);
      const row = i % rows;
      byX[i].lx = 0.06 * W + (cols > 1 ? col / (cols - 1) : 0.5) * 0.88 * W;
      byX[i].ly = 0.975 * H + row * 0.0016 * H;
    }

    if (N > 0) {
      const globePts = generateGlobePoints(N);
      const heartPts = generateHeartPoints(N);
      const starPts = generateStarPoints(N);
      const galaxyPts = generateGalaxyPoints(N);
      const wavePts = generateWavePoints(N);

      const bigLabelPts = [
        ...(hasName ? buildTextStrokePoints(this.config.name, W * 0.5, hasMsg ? layout.centerY - H * 0.045 : layout.centerY, Math.min(H * 0.095, W * 0.14), W * 0.84, 24) : []),
        ...(hasMsg ? buildTextStrokePoints(this.config.message, W * 0.5, hasName ? layout.centerY + H * 0.06 : layout.centerY, Math.min(H * 0.055, W * 0.08), W * 0.84, 30) : []),
      ];
      const name3D = mapTextPointsToDrones(
        bigLabelPts.length ? bigLabelPts : buildTextStrokePoints('FOR YOU', W * 0.5, layout.centerY, Math.min(H * 0.085, W * 0.13), W * 0.8, 24),
        N,
        layout.centerX,
        layout.centerY,
        layout.globeRadius
      );

      // Pair globe points smoothly by spatial band matching the portrait
      const bands = Math.max(1, Math.round(Math.sqrt(N) / 1.4));
      const dronesByY = visible.slice().sort((a, b) => a.ty - b.ty);
      const sphereByY = globePts.slice().sort((a, b) => a.y - b.y);
      for (let bIdx = 0; bIdx < bands; bIdx++) {
        const s = Math.floor((bIdx * N) / bands);
        const e = Math.floor(((bIdx + 1) * N) / bands);
        const dBand = dronesByY.slice(s, e).sort((a, b) => a.tx - b.tx);
        const sBand = sphereByY.slice(s, e).sort((a, b) => a.x - b.x);
        for (let k = 0; k < dBand.length; k++) dBand[k].globe = sBand[k];
      }

      for (let i = 0; i < N; i++) {
        visible[i].heart = heartPts[i];
        visible[i].star = starPts[i];
        visible[i].galaxy = galaxyPts[i];
        visible[i].wave = wavePts[i];
        visible[i].namePt = name3D[i];
      }
    }

    this.drones = drones;
  }

  private pickBurstTarget(): [number, number] {
    const horizon = this.H * 0.965;
    let tx = this.W * (0.04 + Math.random() * 0.92);
    let ty = horizon * (0.08 + Math.random() * 0.72);
    if (this.layout && this.photo && (this.activeFormation === 'portrait' || this.activeFormation === 'finale')) {
      const pad = 0.1 * Math.min(this.W, this.H);
      const bx0 = this.layout.left - pad;
      const bx1 = this.layout.left + this.layout.portraitW + pad;
      const by0 = this.layout.top - pad;
      const by1 = this.layout.top + this.layout.portraitH + pad;
      for (let i = 0; i < 30; i++) {
        const cx = this.W * (0.04 + Math.random() * 0.92);
        const cy = horizon * (0.08 + Math.random() * 0.72);
        if (cx < bx0 || cx > bx1 || cy < by0 || cy > by1) {
          tx = cx; ty = cy; break;
        }
      }
    }
    return [tx, ty];
  }

  private spawnRocket(silent = false): void {
    const [tx, ty] = this.pickBurstTarget();
    const duration = 0.9 + Math.random() * 0.6;
    const sx = clamp(tx + (Math.random() - 0.5) * this.W * 0.12, this.W * 0.04, this.W * 0.96);
    this.rockets.push({ sx, sy: this.H * 0.965, tx, ty, age: 0, duration });
    if (!silent) this.audio.playLaunch(tx / this.W, duration);
  }

  private createBurstAt(x: number, y: number, sparks: Spark[], flashes: Flash[], silent: boolean): void {
    const count = 110 + Math.floor(Math.random() * 81);
    const baseSpeed = Math.min(this.W, this.H) * (0.2 + Math.random() * 0.12);
    const isRing = Math.random() < 0.3;
    const isWillow = this.config.fireworkPalette === 'gold' ? Math.random() < 0.45 : Math.random() < 0.18;
    const ranges = FIREWORK_HUES[this.config.fireworkPalette];
    const range = ranges[Math.floor(Math.random() * ranges.length)];
    const hue = range[0] + Math.random() * (range[1] - range[0]);
    const color = isWillow ? 'rgb(255,205,125)' : `hsl(${Math.round(hue)},100%,64%)`;

    for (let i = 0; i < count; i++) {
      const ang = isRing ? (i / count) * Math.PI * 2 : Math.random() * Math.PI * 2;
      const spd = isRing ? baseSpeed : baseSpeed * (0.25 + Math.pow(Math.random(), 0.7) * 0.85);
      sparks.push({
        x, y, vx: Math.cos(ang) * spd, vy: Math.sin(ang) * spd,
        age: 0, maxLife: isWillow ? 2.6 + Math.random() * 1.0 : 1.3 + Math.random() * 0.9,
        drag: isWillow ? 1.6 : 1.1, color, isWillow,
      });
    }
    flashes.push({ x, y, age: 0, maxAge: 0.6, radius: 0.32 * Math.min(this.W, this.H) });
    if (!silent) this.audio.playBurst(x / this.W, y / (this.H * 0.965), isWillow);
  }

  private stepFireworks(dt: number, sparks: Spark[], flashes: Flash[]): void {
    const gravity = this.H * 0.09;
    for (let i = sparks.length - 1; i >= 0; i--) {
      const s = sparks[i];
      s.age += dt;
      if (s.age >= s.maxLife) { sparks.splice(i, 1); continue; }
      const damp = Math.exp(-s.drag * dt);
      s.vx *= damp;
      s.vy = s.vy * damp + gravity * dt;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
    }
    for (let i = flashes.length - 1; i >= 0; i--) {
      flashes[i].age += dt;
      if (flashes[i].age >= flashes[i].maxAge) flashes.splice(i, 1);
    }
  }

  private update(dt: number): void {
    this.totalTime += dt;
    this.transitionTime += dt;

    if (this.showStarted && this.mode === 'auto') {
      this.showTime = (this.showTime + dt) % AUTO_LOOP_DURATION;
      const seg = this.segmentForTime(this.showTime);
      const targetForm: ActiveFormation = seg.formation === 'portrait' && !this.photo ? 'heart' : seg.formation;
      if (targetForm !== this.activeFormation) {
        this.transitionTo(targetForm, seg.transitionDur, true);
      }
      this.audio.setIntensity(seg.intensity);
    } else if (this.showStarted) {
      this.audio.setIntensity(this.activeFormation === 'finale' ? 1.0 : 0.68);
    }

    const isPeak =
      this.showStarted &&
      (this.activeFormation === 'portrait' || this.activeFormation === 'finale');

    this.nextRocketIn -= dt;
    if (this.nextRocketIn <= 0) {
      this.spawnRocket(false);
      if (isPeak && Math.random() < (this.activeFormation === 'finale' ? 0.55 : 0.35)) {
        this.spawnRocket(false);
      }
      this.nextRocketIn = isPeak
        ? this.activeFormation === 'finale'
          ? 0.28 + Math.random() * 0.42
          : 0.4 + Math.random() * 0.5
        : 0.9 + Math.random() * 1.25;
    }

    for (let i = this.rockets.length - 1; i >= 0; i--) {
      const r = this.rockets[i];
      r.age += dt;
      if (r.age >= r.duration) {
        this.createBurstAt(r.tx, r.ty, this.sparks, this.flashes, false);
        this.rockets.splice(i, 1);
      }
    }
    this.stepFireworks(dt, this.sparks, this.flashes);
  }

  private getBlinkAmount(t: number): number {
    const tm = t % 15.5;
    let b = 0;
    for (let i = 0; i < BLINK_TIMES.length; i++) {
      const u = (tm - BLINK_TIMES[i]) / 0.26;
      if (u >= 0 && u <= 1) {
        const val = Math.pow(Math.sin(Math.PI * u), 0.7);
        if (val > b) b = val;
      }
    }
    return b;
  }

  private projectPoint(p: Point3D, rotY: number, radius: number, cx: number, cy: number): [number, number, number] {
    const cosR = Math.cos(rotY);
    const sinR = Math.sin(rotY);
    const xr = p.x * cosR + p.z * sinR;
    const zr = -p.x * sinR + p.z * cosR;
    const persp = 1 / (1.6 - zr * 0.5);
    return [cx + xr * radius * 1.25 * persp, cy + p.y * radius * 1.25 * persp, 0.35 + 0.65 * (zr + 1) * 0.5];
  }

  private renderDrones(ctx: CanvasRenderingContext2D, t: number): void {
    const layout = this.layout;
    if (!layout || this.drones.length === 0) return;

    const R = Math.max(1.4, layout.spacing * 0.2);
    const Rcore = R * 0.58;
    const TWO_PI = Math.PI * 2;
    const form = this.activeFormation;
    const rotY = t * (form === 'galaxy' ? 0.55 : form === 'wave' ? 0.42 : 0.62);
    const blink = this.getBlinkAmount(t);

    const aliveW =
      form === 'portrait' || form === 'finale'
        ? smootherstep((this.transitionTime - 1.5) / 1.0)
        : 0;
    const breathPhase = Math.sin((TWO_PI * t) / 4.8);
    const breathScale = 1 + 0.007 * breathPhase * aliveW;
    const breathLift = -0.003 * layout.portraitH * breathPhase * aliveW;
    const heartPulse = 1 + 0.045 * Math.pow(Math.max(0, Math.sin(t * 2.4)), 4);

    ctx.save();
    ctx.globalCompositeOperation = 'source-over';

    for (let i = 0; i < this.drones.length; i++) {
      const dr = this.drones[i];
      const q = smootherstep((this.transitionTime / this.transitionDuration - dr.d) / (1 - dr.d));

      let gx = dr.tx;
      let gy = dr.ty;
      let ga = 1;

      if (form === 'globe') {
        [gx, gy, ga] = this.projectPoint(dr.globe, rotY, layout.globeRadius, layout.centerX, layout.centerY);
      } else if (form === 'heart') {
        [gx, gy, ga] = this.projectPoint(dr.heart, Math.sin(t * 0.48) * 0.35, layout.globeRadius * 1.08 * heartPulse, layout.centerX, layout.centerY);
      } else if (form === 'star') {
        [gx, gy, ga] = this.projectPoint(dr.star, rotY * 0.85, layout.globeRadius * 1.02, layout.centerX, layout.centerY);
      } else if (form === 'galaxy') {
        [gx, gy, ga] = this.projectPoint(dr.galaxy, rotY, layout.globeRadius * 1.05, layout.centerX, layout.centerY);
      } else if (form === 'wave') {
        const rippleY = dr.wave.y + Math.sin(t * 2.6 - Math.hypot(dr.wave.x, dr.wave.z) * 5.2) * 0.1;
        [gx, gy, ga] = this.projectPoint({ x: dr.wave.x, y: rippleY, z: dr.wave.z }, rotY * 0.65, layout.globeRadius * 1.04, layout.centerX, layout.centerY);
      } else if (form === 'name') {
        const floatY = Math.sin(t * 1.3 + dr.namePt.x * 2) * 2.5;
        gx = layout.centerX + dr.namePt.x * layout.globeRadius;
        gy = layout.centerY + dr.namePt.y * layout.globeRadius + floatY;
        ga = 1;
      } else if (form === 'finale' && !this.photo) {
        [gx, gy, ga] = this.projectPoint(dr.isFinaleCrown ? dr.star : dr.heart, rotY * 0.5, layout.globeRadius * (dr.isFinaleCrown ? 1.24 : 0.92) * heartPulse, layout.centerX, layout.centerY);
      } else {
        // Portrait & Grand Finale with photo
        if (dr.isPortrait && aliveW > 0.001) {
          gx = layout.faceCx + (gx - layout.faceCx) * breathScale;
          gy = layout.faceBottom + (gy - layout.faceBottom) * breathScale + breathLift;
          if (dr.isHair && dr.hairWeight > 0.001) {
            const w = dr.hairWeight * aliveW;
            gx += w * (3.4 * Math.sin(1.1 * t - gy * 0.011) + Math.sin(2.3 * t + gy * 0.03)) + w * dr.hairSide * 1.1 * Math.sin(0.55 * t - gy * 0.0055);
            gy += w * 0.6 * Math.sin(1.1 * t - gy * 0.011 + 1.3);
          }
        }
        // In grand finale, lift hair silhouette shimmer slightly while holding crisp face & name
        ga = form === 'finale' && !dr.isPortrait && !dr.isName ? 0.95 + 0.05 * Math.sin(t * 5 + i) : 1;
      }

      if (dr.isEyelidOnly) {
        if ((form !== 'portrait' && form !== 'finale') || blink <= 0.01 || aliveW <= 0.5) continue;
        ctx.globalAlpha = dr.baseAlpha * blink * aliveW;
        ctx.fillStyle = dr.color;
        ctx.beginPath(); ctx.arc(gx, gy, R, 0, TWO_PI); ctx.fill();
        ctx.fillStyle = dr.core;
        ctx.beginPath(); ctx.arc(gx, gy, Rcore, 0, TWO_PI); ctx.fill();
        continue;
      }

      const x = lerp(dr.fromX, gx, q);
      const y = lerp(dr.fromY, gy, q);
      const alpha = lerp(dr.fromA, ga, q) * dr.baseAlpha;
      dr.cx = x;
      dr.cy = y;
      dr.ca = lerp(dr.fromA, ga, q);
      if (alpha <= 0.01) continue;

      let dotColor = dr.color;
      let dotCore = dr.core;
      if (dr.isEye && blink > 0.01 && aliveW > 0.5 && (form === 'portrait' || form === 'finale')) {
        const bm = blink * aliveW;
        const rr = lerp(dr.r, this.skinRgb[0], bm);
        const gg = lerp(dr.g, this.skinRgb[1], bm);
        const bb = lerp(dr.b, this.skinRgb[2], bm);
        dotColor = rgbStr(rr, gg, bb);
        dotCore = mixTowardWhite(rr, gg, bb, 0.7);
      }

      ctx.globalAlpha = alpha;
      ctx.fillStyle = dotColor;
      ctx.beginPath(); ctx.arc(x, y, R, 0, TWO_PI); ctx.fill();
      ctx.fillStyle = dotCore;
      ctx.beginPath(); ctx.arc(x, y, Rcore, 0, TWO_PI); ctx.fill();
    }

    ctx.restore();
  }

  private renderSkyAndAtmosphere(ctx: CanvasRenderingContext2D, W: number, H: number, t: number): void {
    const horizon = H * 0.965;
    const atm = ATMOSPHERES[this.config.atmosphere];

    const sky = ctx.createLinearGradient(0, 0, 0, horizon);
    sky.addColorStop(0, atm.skyTop);
    sky.addColorStop(1, atm.skyBottom);
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, W, H);

    // Subtle twinkling stars
    ctx.fillStyle = '#f8fafc';
    for (let i = 0; i < this.stars.length; i++) {
      const s = this.stars[i];
      const twinkle = 0.65 + 0.35 * Math.sin(t * s.speed + s.phase);
      ctx.globalAlpha = s.baseAlpha * atm.starMult * twinkle;
      ctx.fillRect(s.x, s.y, s.r, s.r);
    }
    ctx.globalAlpha = 1;

    // Subtle aurora shimmer veil when aurora atmosphere is selected
    if (atm.aurora) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const ag = ctx.createLinearGradient(0, H * 0.08, W, H * 0.52);
      ag.addColorStop(0, 'rgba(30, 180, 145, 0)');
      ag.addColorStop(0.35, `rgba(40, 210, 175, ${(0.05 + 0.02 * Math.sin(t * 0.45)).toFixed(3)})`);
      ag.addColorStop(0.68, `rgba(95, 110, 230, ${(0.045 + 0.02 * Math.cos(t * 0.38)).toFixed(3)})`);
      ag.addColorStop(1, 'rgba(40, 180, 220, 0)');
      ctx.fillStyle = ag;
      ctx.beginPath();
      ctx.moveTo(0, H * 0.34);
      ctx.bezierCurveTo(
        W * 0.3, H * (0.18 + 0.04 * Math.sin(t * 0.3)),
        W * 0.7, H * (0.38 + 0.04 * Math.cos(t * 0.25)),
        W, H * 0.22
      );
      ctx.lineTo(W, H * 0.56);
      ctx.bezierCurveTo(
        W * 0.68, H * 0.48,
        W * 0.28, H * 0.6,
        0, H * 0.46
      );
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
  }

  private renderFireworks(ctx: CanvasRenderingContext2D, rockets: Rocket[], sparks: Spark[], flashes: Flash[]): void {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';

    for (let i = 0; i < flashes.length; i++) {
      const f = flashes[i];
      const alpha = 0.22 * (1 - f.age / f.maxAge);
      if (alpha <= 0.002) continue;
      const g = ctx.createRadialGradient(f.x, f.y, 0, f.x, f.y, f.radius);
      g.addColorStop(0, `rgba(255,240,220,${alpha.toFixed(3)})`);
      g.addColorStop(0.35, `rgba(255,210,160,${(alpha * 0.45).toFixed(3)})`);
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(f.x, f.y, f.radius, 0, Math.PI * 2); ctx.fill();
    }

    ctx.lineCap = 'round';
    ctx.lineWidth = 2;
    ctx.strokeStyle = 'rgba(255,220,180,0.8)';
    for (let i = 0; i < rockets.length; i++) {
      const r = rockets[i];
      const u = clamp(r.age / r.duration, 0, 1);
      const ease = 1 - (1 - u) * (1 - u);
      const uPrev = clamp(u - 0.06, 0, 1);
      const easePrev = 1 - (1 - uPrev) * (1 - uPrev);
      ctx.beginPath();
      ctx.moveTo(lerp(r.sx, r.tx, easePrev), lerp(r.sy, r.ty, easePrev));
      ctx.lineTo(lerp(r.sx, r.tx, ease), lerp(r.sy, r.ty, ease));
      ctx.stroke();
    }

    ctx.lineWidth = 1.8;
    for (let i = 0; i < sparks.length; i++) {
      const s = sparks[i];
      const frac = s.age / s.maxLife;
      let alpha = Math.pow(Math.max(0, 1 - frac), 1.5);
      if (frac > 0.6) alpha *= 0.6 + 0.4 * Math.sin(40 * s.age);
      if (alpha <= 0.01) continue;
      ctx.globalAlpha = alpha;
      ctx.strokeStyle = s.color;
      ctx.beginPath();
      ctx.moveTo(s.x - s.vx * 0.07, s.y - s.vy * 0.07);
      ctx.lineTo(s.x, s.y);
      ctx.stroke();
    }
    ctx.restore();
  }

  private renderFrame(
    ctx: CanvasRenderingContext2D,
    W: number,
    H: number,
    t: number,
    useLive: boolean,
    snapSparks?: Spark[],
    snapFlashes?: Flash[]
  ): void {
    ctx.save();
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);

    this.renderSkyAndAtmosphere(ctx, W, H, t);

    if (useLive) {
      this.renderFireworks(ctx, this.rockets, this.sparks, this.flashes);
    } else if (snapSparks && snapFlashes) {
      this.renderFireworks(ctx, [], snapSparks, snapFlashes);
    }

    if (this.showStarted && useLive) {
      this.renderDrones(ctx, t);
    }

    if (this.skylineCanvas) {
      ctx.drawImage(this.skylineCanvas, 0, 0, W, H);
    }
    ctx.restore();
  }

  // ---------- High-resolution PNG export ----------
  saveSnapshot(): void {
    if (!this.layout) return;
    const snap = document.createElement('canvas');
    snap.width = Math.round(this.W * this.dpr);
    snap.height = Math.round(this.H * this.dpr);
    const sCtx = snap.getContext('2d')!;

    const sSparks: Spark[] = [];
    const sFlashes: Flash[] = [];
    const { centerX, centerY, portraitW, portraitH, horizon } = this.layout;
    const ringRx = Math.max(this.W * 0.3, portraitW * 0.72);
    const ringRy = Math.max(this.H * 0.24, portraitH * 0.56);

    for (let i = 0; i < 6; i++) {
      const ang = -Math.PI * 0.85 + (i / 5) * Math.PI * 1.7;
      const bx = clamp(centerX + Math.cos(ang) * ringRx, this.W * 0.08, this.W * 0.92);
      const by = clamp(centerY + Math.sin(ang) * ringRy * 0.75, horizon * 0.1, horizon * 0.72);
      this.createBurstAt(bx, by, sSparks, sFlashes, true);
    }
    for (let k = 0; k < 33; k++) {
      this.stepFireworks(1 / 60, sSparks, sFlashes);
    }

    // Draw snapshot sky + 6 open bursts + full portrait/name (eyes open) + skyline
    sCtx.save();
    sCtx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    this.renderSkyAndAtmosphere(sCtx, this.W, this.H, 0);
    this.renderFireworks(sCtx, [], sSparks, sFlashes);

    const R = Math.max(1.4, this.layout.spacing * 0.2);
    const Rcore = R * 0.58;
    const TWO_PI = Math.PI * 2;
    for (let i = 0; i < this.drones.length; i++) {
      const dr = this.drones[i];
      if (dr.isEyelidOnly) continue;
      sCtx.globalAlpha = dr.baseAlpha;
      sCtx.fillStyle = dr.color;
      sCtx.beginPath(); sCtx.arc(dr.tx, dr.ty, R, 0, TWO_PI); sCtx.fill();
      sCtx.fillStyle = dr.core;
      sCtx.beginPath(); sCtx.arc(dr.tx, dr.ty, Rcore, 0, TWO_PI); sCtx.fill();
    }
    sCtx.globalAlpha = 1;
    if (this.skylineCanvas) sCtx.drawImage(this.skylineCanvas, 0, 0, this.W, this.H);
    sCtx.restore();

    const safeName = (this.config.name || 'drone-show')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '');
    const link = document.createElement('a');
    link.download = `${safeName || 'portrait'}-drone-show.png`;
    link.href = snap.toDataURL('image/png');
    link.click();
  }

  // ---------- Optional browser-supported video recording ----------
  isVideoSupported(): boolean {
    return this.videoMime !== null;
  }

  startVideoRecording(): boolean {
    if (!this.videoMime || (this.recorder && this.recorder.state === 'recording')) return false;
    try {
      const stream = this.canvas.captureStream(30);
      this.recordedChunks = [];
      const rec = new MediaRecorder(stream, {
        mimeType: this.videoMime,
        videoBitsPerSecond: 4_500_000,
      });
      rec.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) this.recordedChunks.push(ev.data);
      };
      rec.onstop = () => {
        const blob = new Blob(this.recordedChunks, { type: this.videoMime || 'video/webm' });
        const ext = (this.videoMime || '').includes('mp4') ? 'mp4' : 'webm';
        const safeName = (this.config.name || 'ultra-drone-show')
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-|-$/g, '');
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `${safeName || 'drone-show'}.${ext}`;
        a.click();
        window.setTimeout(() => URL.revokeObjectURL(url), 4000);
        this.recorder = null;
        this.emitStatus();
      };
      rec.start(500);
      this.recorder = rec;
      this.emitStatus();
      return true;
    } catch {
      this.recorder = null;
      return false;
    }
  }

  stopVideoRecording(): void {
    if (this.recorder && this.recorder.state !== 'inactive') {
      try {
        this.recorder.stop();
      } catch {
        this.recorder = null;
      }
    }
  }
}
