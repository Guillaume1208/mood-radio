import type { Station, Track } from '../types';
import { Home } from './Icons';

function placeholder(color: string): string {
  return `radial-gradient(circle at 30% 25%, rgba(255,255,255,0.35) 0, rgba(255,255,255,0) 45%), linear-gradient(160deg, ${color} 0, #15171C 100%)`;
}

/** Album art, or a coloured placeholder until real covers arrive in Phase 3. */
export function TrackCover({ track, className }: { track: Track | null; className: string }) {
  if (track?.image) return <img className={className} src={track.image} alt="" draggable={false} />;
  return <span className={className} style={{ background: placeholder(track?.color ?? '#3A3B40') }} aria-hidden="true" />;
}

export function StationCover({ station }: { station: Station }) {
  return (
    <span className="station-cover" style={{ background: station.color }} aria-hidden="true">
      {station.image ? <img src={station.image} alt="" draggable={false} /> : station.isLibrary && <Home />}
    </span>
  );
}
