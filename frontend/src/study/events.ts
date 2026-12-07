import { readMood } from '../lib/mood';
import type { RadioAction, RadioState } from '../state/radioReducer';

const r2 = (v: number) => Math.round(v * 100) / 100;

function stationId(state: RadioState, index: number): string | null {
  return state.stations[index]?.id ?? null;
}

/**
 * Turns a listener action into a study event (type + data), using the state just before it
 * for "from" values. Returns null for actions that aren't interactions (playback reports etc.).
 * Songs are logged only by Spotify track URI.
 */
export function eventFor(action: RadioAction, prev: RadioState): [string, Record<string, unknown>] | null {
  const uri = prev.current?.uri ?? null;
  switch (action.type) {
    case 'view/set':
      return ['screen_change', { from: prev.view, to: action.view, via: action.via }];
    case 'station/set':
      return [
        'station_change',
        {
          from: stationId(prev, prev.stationIndex),
          to: stationId(prev, action.index),
          from_index: prev.stationIndex,
          to_index: action.index,
          via: action.via,
        },
      ];
    case 'steer/request': {
      const a = prev.applied;
      return [
        'request',
        {
          station_from: a ? stationId(prev, a.stationIndex) : null,
          station_to: stationId(prev, prev.stationIndex),
          discovery_from: a?.discovery ?? null,
          discovery_to: prev.discovery,
          moods_from: a ? a.mood.map((p) => readMood(p).name) : null,
          moods_to: prev.mood.map((p) => readMood(p).name),
        },
      ];
    }
    case 'discovery/set':
      return ['discovery_change', { from: prev.discovery, to: action.step, via: action.via }];
    case 'mood/set':
      return [
        'mood_change',
        {
          change: action.change,
          via: action.via,
          points: action.points.map((p) => {
            const m = readMood(p);
            return { x: r2(p.x), y: r2(p.y), valence: r2(m.valence), arousal: r2(m.arousal), label: m.name, intensity: m.intensity };
          }),
        },
      ];
    case 'moodSheet/open':
      return ['mood_sheet_open', { points: prev.mood.length }];
    case 'moodSheet/close':
      return ['mood_sheet_close', { points: prev.mood.length }];
    case 'thumb/up':
      return ['thumb_up', { liked: !prev.liked, uri }];
    case 'thumb/down':
      return ['thumb_down', { uri, position_ms: prev.elapsedMs }];
    case 'transport/skip':
      return ['skip', { uri, position_ms: prev.elapsedMs }];
    case 'transport/back':
      return ['back', { uri, position_ms: prev.elapsedMs }];
    case 'transport/seek':
      return ['seek', { uri, from_ms: prev.elapsedMs, to_ms: Math.round(action.positionMs), via: action.via }];
    case 'transport/toggle':
      return ['play_pause', { playing: !prev.playing, uri, position_ms: prev.elapsedMs }];
    case 'menu/open':
      return ['menu_open', {}];
    case 'menu/close':
      return ['menu_close', {}];
    case 'menu/placeholder':
      return ['menu_placeholder', { item: action.item, uri }];
    case 'skin/set':
      return ['skin_change', { from: prev.skin, to: action.skin }];
    default:
      return null;
  }
}
