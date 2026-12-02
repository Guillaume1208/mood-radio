import { cx } from '../lib/cx';
import { formatTime } from '../lib/format';
import { playerMessage } from '../lib/playerMessages';
import { useRadio } from '../state/context';
import type { PlayerStatus } from '../state/radioReducer';
import { TrackCover } from './Covers';
import { HostVoiceButton, Screen } from './Hardware';
import { ChevronDown, MoreDots } from './Icons';
import { StatusLine } from './StatusLine';
import { BackKey, PlayKey, SkipKey, SurpriseKey, ThumbDownKey, ThumbUpKey } from './TransportKeys';

const SEGMENTS = 36;

/** What the display says before the first song starts. */
const IDLE: Record<PlayerStatus['status'], [title: string, line: string]> = {
  off: ['—', ''],
  connecting: ['Tuning in…', 'Connecting to Spotify'],
  ready: ['Ready', 'Press play to tune in'],
  error: ['No playback', ''],
};

/** Screen 1: full-screen now playing. */
export function NowPlayingScreen({ active }: { active: boolean }) {
  const { state, dispatch } = useRadio();
  const { current: track, elapsedMs, player } = state;
  const station = state.stations[state.stationIndex];
  const duration = track?.durationMs ?? 0;
  const lit = duration ? Math.min(SEGMENTS, Math.round((elapsedMs / duration) * SEGMENTS)) : 0;
  const [idleTitle, idleLine] = IDLE[player.status];
  const alert = player.error ? playerMessage(player.error) : null;

  return (
    <section
      className={cx('screen-play', state.condition === 'baseline' && 'screen-play--full')}
      inert={!active}
      aria-label="Now playing"
    >
      <header className="topbar">
        <button type="button" className="icon-btn" aria-label="Close">
          <ChevronDown />
        </button>
        <span className="app-title">MOOD RADIO</span>
        <button
          type="button"
          className="icon-btn icon-btn--end"
          aria-label="More"
          aria-haspopup="dialog"
          onClick={() => dispatch({ type: 'menu/open' })}
        >
          <MoreDots />
        </button>
      </header>

      <div className="play-body">
        <Screen className="cover-frame" glassClassName="cover-glass">
          <TrackCover track={track} className="cover-art" />
        </Screen>

        <Screen glassClassName="display">
          <div className="display__row">
            <StatusLine />
            <span className="vfd vfd--small vfd--truncate">{station.name}</span>
          </div>
          <div className="np-song">
            <div className="np-song__text">
              <span className="vfd vfd--title">{track?.title ?? idleTitle}</span>
              {alert ? (
                <span className="vfd vfd--alert" role="alert">
                  {alert}
                </span>
              ) : state.tuning ? (
                <span className="vfd vfd--artist vfd--blink">Tuning in…</span>
              ) : (
                <span className="vfd vfd--artist">{track?.artist ?? idleLine}</span>
              )}
            </div>
            <HostVoiceButton size="sm" />
          </div>
          <div
            className="segments"
            role="progressbar"
            aria-label="Song progress"
            aria-valuemin={0}
            aria-valuemax={Math.floor(duration / 1000)}
            aria-valuenow={Math.floor(elapsedMs / 1000)}
            aria-valuetext={`${formatTime(elapsedMs)} of ${formatTime(duration)}`}
          >
            {Array.from({ length: SEGMENTS }, (_, k) => (
              <span key={k} className={cx('segment', k < lit && 'is-lit')} />
            ))}
          </div>
          <div className="display__row">
            <span className="vfd vfd--small">{formatTime(elapsedMs)}</span>
            <span className="vfd vfd--small">{formatTime(duration)}</span>
          </div>
        </Screen>

        {state.condition === 'baseline' ? (
          // Spotify-DJ-like baseline: back, play/pause, skip and Surprise me only.
          <div className="transport transport--baseline">
            <BackKey />
            <PlayKey />
            <SkipKey />
            <SurpriseKey />
          </div>
        ) : (
          <div className="transport">
            <ThumbDownKey />
            <BackKey />
            <PlayKey />
            <SkipKey />
            <ThumbUpKey />
          </div>
        )}
      </div>
    </section>
  );
}
