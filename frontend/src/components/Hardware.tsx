import type { ButtonHTMLAttributes, ReactNode, Ref } from 'react';
import { cx } from '../lib/cx';
import { useRadio } from '../state/context';

/** A bezel frame with a glass screen inside (cover, displays). */
export function Screen({
  className,
  glassClassName,
  children,
}: {
  className?: string;
  glassClassName?: string;
  children?: ReactNode;
}) {
  return (
    <div className={cx('frame', className)}>
      <div className={cx('glass', glassClassName)}>
        <span className="glass__glare" aria-hidden="true" />
        {children}
      </div>
    </div>
  );
}

type LedColor = 'play' | 'like' | 'host';

interface HwKeyProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'play' | 'like';
  /** Status light above the button. Without it, an empty spacer keeps the row aligned. */
  led?: LedColor;
  ledOn?: boolean;
}

/** A raised hardware button with an optional status light above it. */
export function HwKey({ variant, led, ledOn = false, className, children, ...rest }: HwKeyProps) {
  return (
    <div className="hw-key">
      <span className={cx('led', led ? `led--${led}` : 'led--none', ledOn && 'is-on')} aria-hidden="true" />
      <button type="button" className={cx('hw', variant && `hw--${variant}`, className)} {...rest}>
        {children}
      </button>
    </div>
  );
}

interface KnobProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  size: 'lg' | 'sm';
  /** Rotation of the ridged edge, in degrees. */
  angle: number;
  dragging: boolean;
  ref?: Ref<HTMLButtonElement>;
}

/** Rotary knob: only the ridged outer edge turns; the silver ring and face stay still. */
export function Knob({ size, angle, dragging, className, ...rest }: KnobProps) {
  return (
    <button type="button" className={cx('knob', `knob--${size}`, dragging && 'is-dragging', className)} {...rest}>
      <span className="knob__drop" aria-hidden="true" />
      <span className="knob__knurl" style={{ transform: `rotate(${angle}deg)` }} aria-hidden="true" />
      <span className="knob__ring" aria-hidden="true" />
      <span className="knob__face" aria-hidden="true" />
    </button>
  );
}

const VOICE_BARS = { sm: [6, 12, 16, 10, 5], lg: [7, 14, 19, 12, 6] };

/** Host voice button: the host says the last line again. The bars move while the host talks. */
export function HostVoiceButton({ size, className }: { size: 'sm' | 'lg'; className?: string }) {
  const { state, controls } = useRadio();
  return (
    <button
      type="button"
      className={cx('voice-btn', `voice-btn--${size}`, state.hostSpeaking && 'is-speaking', className)}
      aria-label="Hear the host again"
      onClick={controls.replayHost}
    >
      {VOICE_BARS[size].map((h, i) => (
        <span key={i} className="voice-btn__bar" style={{ height: h }} aria-hidden="true" />
      ))}
    </button>
  );
}
