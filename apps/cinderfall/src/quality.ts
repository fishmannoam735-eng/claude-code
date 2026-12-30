import { store } from './store';
// Quality tiers. "Auto" starts from a guess about the device and steps down
// while the frame rate stays low, so phones end up on a level they can hold.

/** Set when Auto could not make this device keep up on Medium. */
export const TOO_MUCH = 'hr.toomuch';

export type Tier = 'low' | 'medium' | 'high';

export interface QualitySettings {
  tier: Tier;
  /** Most screen pixels per CSS pixel to render (capped by the device's own). */
  pixelRatio: number;
  shadows: boolean;
  shadowMapSize: number;
  shadowDistance: number;
  textureSize: number;
  /** The half-size surfaces, and how sharp they stay seen from the side. */
  smallPhotos: boolean;
  anisotropy: number;
  terrainSegments: number;
  grassCount: number;
  /** Grass is only drawn this far from the camera (metres). */
  grassRange: number;
  rockCount: number;
  ashCount: number;
  smokeCount: number;
  bloom: boolean;
  grade: boolean;
  /** Steps in the sun's rays (0: none), fires that cast light at once, and banks of mist. */
  rays: number;
  fireLights: number;
  mist: number;
  fogDensity: number;
  drawDistance: number;
  antialias: boolean;
}

export const TIERS: Record<Tier, QualitySettings> = {
  low: {
    tier: 'low',
    pixelRatio: 1,
    shadows: false,
    shadowMapSize: 512,
    shadowDistance: 30,
    textureSize: 256,
    smallPhotos: true,
    anisotropy: 2,
    terrainSegments: 200,
    grassCount: 2500,
    grassRange: 45,
    rockCount: 220,
    ashCount: 500,
    smokeCount: 6,
    bloom: false,
    grade: true,
    rays: 0,
    fireLights: 1,
    mist: 0,
    fogDensity: 0.0075,
    drawDistance: 260,
    antialias: false,
  },
  medium: {
    tier: 'medium',
    pixelRatio: 1.25,
    shadows: true,
    shadowMapSize: 1024,
    shadowDistance: 45,
    textureSize: 512,
    smallPhotos: false,
    anisotropy: 4,
    terrainSegments: 240,
    grassCount: 9000,
    grassRange: 70,
    rockCount: 450,
    ashCount: 1400,
    smokeCount: 12,
    bloom: true,
    grade: true,
    rays: 0,
    fireLights: 2,
    mist: 6,
    fogDensity: 0.0062,
    drawDistance: 380,
    antialias: false,
  },
  high: {
    tier: 'high',
    pixelRatio: 1.5,
    shadows: true,
    shadowMapSize: 2048,
    shadowDistance: 70,
    textureSize: 1024,
    smallPhotos: false,
    anisotropy: 8,
    terrainSegments: 288,
    grassCount: 16000,
    grassRange: 70,
    rockCount: 800,
    ashCount: 3000,
    smokeCount: 20,
    bloom: true,
    grade: true,
    rays: 18,
    fireLights: 3,
    mist: 12,
    fogDensity: 0.0055,
    drawDistance: 520,
    antialias: false,
  },
};

/** A phone's screen is small and its graphics chip gets hot: what would not be seen there is left out. */
export function settingsFor(tier: Tier, touch: boolean): QualitySettings {
  const q = { ...TIERS[tier] };
  if (touch && tier === 'medium') Object.assign(q, { smallPhotos: true, anisotropy: 4, grassCount: 6000, grassRange: 48, ashCount: 900, mist: 4 });
  return q;
}

export const isTouchDevice = () =>
  'ontouchstart' in window || navigator.maxTouchPoints > 0;

export function guessTier(): Tier {
  const params = new URLSearchParams(location.search);
  const forced = params.get('q');
  if (forced === 'low' || forced === 'medium' || forced === 'high') return forced;
  const saved = store.get('hr.quality');
  if (saved === 'low' || saved === 'medium' || saved === 'high') return saved;
  const cores = navigator.hardwareConcurrency || 4;
  if (isTouchDevice()) {
    // Found too much for this phone the last time.
    if (store.get(TOO_MUCH) === '1') return 'low';
    // (Every iPhone still in use is quick enough, though it owns up to few cores.)
    if (/iPhone|iPad|Macintosh/.test(navigator.userAgent)) return 'medium';
    const memory = (navigator as { deviceMemory?: number }).deviceMemory ?? 8;
    return cores >= 8 && memory > 3 ? 'medium' : 'low';
  }
  return cores >= 8 ? 'high' : 'medium';
}

export function isAutoQuality(): boolean {
  const params = new URLSearchParams(location.search);
  const forced = params.get('q');
  if (forced) return forced === 'auto';
  return store.get('hr.quality') === null || store.get('hr.quality') === 'auto';
}
