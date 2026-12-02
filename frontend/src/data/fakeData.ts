import type { Station, Track } from '../types';

// Phase 1 placeholder data. Phase 2 replaces stations with /api/sources,
// Phase 3–4 replace tracks with the back-end queue.

export const FAKE_STATIONS: Station[] = [
  { id: 'library', name: 'Your library', image: null, color: '#F2F2F4', isLibrary: true },
  { id: 'pl-1', name: 'Late-night drives', image: null, color: '#4E6BB5' },
  { id: 'pl-2', name: 'Sunday mornings', image: null, color: '#F5C542' },
  { id: 'pl-3', name: 'Gym', image: null, color: '#E5484D' },
  { id: 'pl-4', name: 'Road trip', image: null, color: '#4CC38A' },
  { id: 'pl-5', name: 'Focus', image: null, color: '#3FA7C4' },
  { id: 'pl-6', name: 'Rainy days', image: null, color: '#8E7CE6' },
  { id: 'pl-7', name: 'Party', image: null, color: '#F08A3C' },
  { id: 'pl-8', name: 'Throwbacks', image: null, color: '#D79BE8' },
];

const track = (
  n: number,
  title: string,
  artist: string,
  album: string,
  color: string,
  seconds: number,
): Track => ({
  id: `fake-${n}`,
  uri: `spotify:track:fake${n}`,
  title,
  artist,
  album,
  image: null,
  color,
  durationMs: seconds * 1000,
});

export const FAKE_TRACKS: Track[] = [
  track(1, 'Glass Harbour', 'Nightswimmer', 'Low Water', '#4E6BB5', 238),
  track(2, 'Slow Tide', 'Ellis Moor', 'Coastlines', '#3FA7C4', 252),
  track(3, 'Paper Suns', 'The Overtones', 'Daylight Hours', '#F5C542', 201),
  track(4, 'Linen', 'Quiet Harbour', 'Soft Furnishings', '#4CC38A', 167),
  track(5, 'Rain on Route 9', 'Saint Ada', 'Mile Markers', '#9B5DE5', 238),
  track(6, 'Morning Glass', 'Juniper Hale', 'First Light', '#F08A3C', 214),
];
