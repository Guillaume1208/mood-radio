import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from 'react';
import { cx } from '../lib/cx';
import { clamp, formatTime } from '../lib/format';
import { useRadio } from '../state/context';

const SEGMENTS = 36;
/** Arrow keys move this much; Page Up/Down move 30 s. */
const KEY_STEP_MS = 5000;
const PAGE_STEP_MS = 30_000;

/**
 * The lit segment bar under the song, as a scrubber: drag (or click) to move through the
 * song, like the progress bar in a music app. While dragging, the bar and the time follow the
 * finger; the jump happens on release.
 *
 * Spotify reports the position about once a second; in between, the bar runs its own clock
 * (one update per animation frame) so it glides like a real progress bar.
 */
export function SeekBar() {
  const { state, controls } = useRadio();
  const { current: track, elapsedMs, playing } = state;
  const duration = track?.durationMs ?? 0;
  const [scrub, setScrub] = useState<number | null>(null);
  const scrubRef = useRef<number | null>(null);
  // The smooth clock: `ms` is where the song is now, counted on from Spotify's last report (`from`).
  const [tick, setTick] = useState<{ from: number; ms: number } | null>(null);

  useEffect(() => {
    if (!playing || duration <= 0) return;
    const startedAt = performance.now();
    let frame = 0;
    const run = (now: number) => {
      setTick({ from: elapsedMs, ms: Math.min(duration, elapsedMs + (now - startedAt)) });
      frame = requestAnimationFrame(run);
    };
    frame = requestAnimationFrame(run);
    return () => cancelAnimationFrame(frame);
  }, [elapsedMs, playing, duration, track?.uri]);

  const smooth = playing && tick && tick.from === elapsedMs ? tick.ms : elapsedMs;
  const shown = scrub ?? smooth;
  const progress = duration ? clamp(shown / duration, 0, 1) : 0;
  const disabled = !track || duration <= 0;

  function msAt(e: PointerEvent<HTMLDivElement>): number {
    const r = e.currentTarget.getBoundingClientRect();
    return clamp((e.clientX - r.left) / r.width, 0, 1) * duration;
  }

  function onDown(e: PointerEvent<HTMLDivElement>) {
    if (disabled || (e.pointerType === 'mouse' && e.button !== 0)) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    scrubRef.current = msAt(e);
    setScrub(scrubRef.current);
  }
  function onMove(e: PointerEvent<HTMLDivElement>) {
    if (scrubRef.current === null) return;
    scrubRef.current = msAt(e);
    setScrub(scrubRef.current);
  }
  function onEnd() {
    const ms = scrubRef.current;
    if (ms === null) return;
    scrubRef.current = null;
    setScrub(null);
    controls.seek(ms, 'drag');
  }

  function onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    if (disabled) return;
    const moves: Record<string, number> = {
      ArrowRight: elapsedMs + KEY_STEP_MS,
      ArrowUp: elapsedMs + KEY_STEP_MS,
      ArrowLeft: elapsedMs - KEY_STEP_MS,
      ArrowDown: elapsedMs - KEY_STEP_MS,
      PageUp: elapsedMs + PAGE_STEP_MS,
      PageDown: elapsedMs - PAGE_STEP_MS,
      Home: 0,
    };
    if (!(e.key in moves)) return;
    e.preventDefault();
    // Stay a moment before the end so it doesn't count as the song finishing.
    controls.seek(clamp(moves[e.key], 0, duration - 1000), 'key');
  }

  return (
    <>
      <div
        className={cx('segments', 'seekbar', scrub !== null && 'is-dragging', disabled && 'is-disabled')}
        role="slider"
        tabIndex={disabled ? -1 : 0}
        aria-label="Song position"
        aria-disabled={disabled}
        aria-valuemin={0}
        aria-valuemax={Math.floor(duration / 1000)}
        aria-valuenow={Math.floor(shown / 1000)}
        aria-valuetext={`${formatTime(shown)} of ${formatTime(duration)}`}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onEnd}
        onPointerCancel={onEnd}
        onLostPointerCapture={onEnd}
        onKeyDown={onKeyDown}
      >
        {Array.from({ length: SEGMENTS }, (_, k) => {
          // How much of this segment is lit (the one at the playhead fills up gradually).
          const fill = clamp(progress * SEGMENTS - k, 0, 1);
          return (
            <span
              key={k}
              className={cx('segment', fill >= 1 && 'is-lit', fill > 0 && fill < 1 && 'is-filling')}
              style={fill > 0 && fill < 1 ? { '--fill': `${fill * 100}%` } as CSSProperties : undefined}
            />
          );
        })}
        {!disabled && <span className="seekbar__head" style={{ left: `${progress * 100}%` }} aria-hidden="true" />}
      </div>
      <div className="display__row">
        <span className="vfd vfd--small">{formatTime(shown)}</span>
        <span className="vfd vfd--small">{formatTime(duration)}</span>
      </div>
    </>
  );
}
