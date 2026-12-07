import { useEffect, useRef } from 'react';
import { cx } from '../lib/cx';
import { useRadio } from '../state/context';
import { MoreDots } from './Icons';

const SEGMENTS = 48;
const R = 96;
const CIRCUMFERENCE = 2 * Math.PI * R;
/** Each segment: a lit dash and a gap, like the display's segment bar. */
const DASH = `${(CIRCUMFERENCE / SEGMENTS) * 0.62} ${(CIRCUMFERENCE / SEGMENTS) * 0.38}`;

/**
 * The first screen: just the background and the host's ring. Tap to tune in, and the host
 * says hello. The ring breathes while it waits, spins while the voice loads, and pulses with
 * the voice while the host talks. Then the radio appears and the music starts.
 */
export function IntroScreen() {
  const { state, dispatch, controls } = useRadio();
  const ringRef = useRef<HTMLButtonElement>(null);
  const speaking = state.intro === 'speaking';
  const talking = speaking && state.hostSpeaking;

  // Follow the voice: one CSS variable per frame (no React re-render).
  useEffect(() => {
    if (!speaking) return;
    let frame = 0;
    let smooth = 0;
    const run = () => {
      const level = controls.hostLevel();
      smooth += (level - smooth) * (level > smooth ? 0.5 : 0.12);
      ringRef.current?.style.setProperty('--level', smooth.toFixed(3));
      frame = requestAnimationFrame(run);
    };
    frame = requestAnimationFrame(run);
    return () => cancelAnimationFrame(frame);
  }, [speaking, controls]);

  return (
    <section className="intro" aria-label="VibeFM host">
      <header className="topbar">
        <span className="topbar__spacer" aria-hidden="true" />
        <span className="app-title">VIBEFM</span>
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

      <div className="intro__body">
        <button
          type="button"
          className={cx('host-ring', speaking ? (talking ? 'is-talking' : 'is-loading') : 'is-waiting')}
          ref={ringRef}
          onClick={controls.startIntro}
          disabled={speaking}
          aria-label={speaking ? 'The host is speaking' : 'Tune in: the host says hello, then the music starts'}
        >
          <svg className="host-ring__svg" viewBox="0 0 240 240" aria-hidden="true">
            <circle className="host-ring__halo" cx="120" cy="120" r={R} />
            <circle className="host-ring__base" cx="120" cy="120" r={R} strokeDasharray={DASH} />
            <circle className="host-ring__lit" cx="120" cy="120" r={R} strokeDasharray={DASH} />
            <circle className="host-ring__inner" cx="120" cy="120" r={R - 22} />
          </svg>
        </button>
        <p className="intro__hint" aria-live="polite">
          {speaking ? '' : 'Tap to tune in'}
        </p>
      </div>

      <div className="intro__foot">
        {speaking && (
          <button type="button" className="link-btn intro__skip" onClick={controls.skipIntro}>
            Skip intro
          </button>
        )}
      </div>
    </section>
  );
}
