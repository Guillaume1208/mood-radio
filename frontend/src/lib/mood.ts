import type { MoodPoint } from '../types';

export const MAX_MOOD_POINTS = 2;
/** Points are kept slightly inside the grid edge so the dot never clips. */
export const GRID_LIMIT = 0.95;
const NEUTRAL_RADIUS = 0.12;

/** Russell's circumplex: label every 45°, 0° = pleasant, measured anticlockwise. */
export const MOOD_LABELS = [
  { name: 'Happy', color: '#F5C542' }, //    0°
  { name: 'Excited', color: '#F08A3C' }, //  45°
  { name: 'Energetic', color: '#FF7A59' }, // 90°
  { name: 'Angry', color: '#D93A4A' }, //   135°
  { name: 'Tense', color: '#9B5DE5' }, //   180°
  { name: 'Sad', color: '#4E6BB5' }, //     225°
  { name: 'Calm', color: '#3FA7C4' }, //    270°
  { name: 'Relaxed', color: '#4CC38A' }, // 315°
] as const;

export const NEUTRAL_COLOR = '#C9CFEA';

export interface MoodReading {
  name: string;
  color: string;
  /** 0 for Neutral, otherwise 1–5. */
  intensity: number;
  valence: number;
  arousal: number;
}

export function clampToGrid(v: number): number {
  return Math.max(-GRID_LIMIT, Math.min(GRID_LIMIT, v));
}

export function readMood(p: MoodPoint): MoodReading {
  const valence = p.x;
  const arousal = -p.y;
  const r = Math.min(1, Math.hypot(valence, arousal));
  if (r < NEUTRAL_RADIUS) {
    return { name: 'Neutral', color: NEUTRAL_COLOR, intensity: 0, valence, arousal };
  }
  let angle = (Math.atan2(arousal, valence) * 180) / Math.PI;
  if (angle < 0) angle += 360;
  const label = MOOD_LABELS[Math.round(angle / 45) % 8];
  const intensity = Math.max(1, Math.min(5, Math.ceil(r * 5)));
  return { name: label.name, color: label.color, intensity, valence, arousal };
}

export function moodNames(readings: MoodReading[]): string {
  return readings.length ? readings.map((m) => m.name).join(' + ') : 'Any mood';
}

/** Index and distance of the point nearest to `p`, or index -1 if there are none. */
export function nearestPoint(points: MoodPoint[], p: MoodPoint): { index: number; distance: number } {
  let index = -1;
  let distance = Infinity;
  points.forEach((q, i) => {
    const d = Math.hypot(q.x - p.x, q.y - p.y);
    if (d < distance) {
      distance = d;
      index = i;
    }
  });
  return { index, distance };
}

/** CSS background for the lamp / ring: one colour, or a split of two. */
export function lampBackground(readings: MoodReading[]): string {
  if (readings.length === 0) return NEUTRAL_COLOR;
  if (readings.length === 1) return readings[0].color;
  return `conic-gradient(${readings[0].color} 0 50%, ${readings[1].color} 50% 100%)`;
}
