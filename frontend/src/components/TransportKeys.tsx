import { useRadio } from '../state/context';
import { HwKey } from './Hardware';
import { Crosshair, Next, Pause, Play, Previous, ThumbDown, ThumbUp } from './Icons';

export function ThumbDownKey() {
  const { controls } = useRadio();
  return (
    <HwKey aria-label="Less like this, try something different" onClick={controls.thumbDown}>
      <ThumbDown />
    </HwKey>
  );
}

export function ThumbUpKey() {
  const { state, controls } = useRadio();
  return (
    <HwKey
      variant="like"
      led="like"
      ledOn={state.liked}
      aria-label="More like this"
      aria-pressed={state.liked}
      onClick={controls.thumbUp}
    >
      <ThumbUp />
    </HwKey>
  );
}

export function BackKey() {
  const { controls } = useRadio();
  return (
    <HwKey aria-label="Previous song" onClick={controls.back}>
      <Previous />
    </HwKey>
  );
}

export function SkipKey() {
  const { controls } = useRadio();
  return (
    <HwKey aria-label="Skip song" onClick={controls.skip}>
      <Next />
    </HwKey>
  );
}

export function PlayKey() {
  const { state, controls } = useRadio();
  return (
    <HwKey
      variant="play"
      led="play"
      ledOn={state.playing}
      aria-label={state.playing ? 'Pause' : 'Play'}
      onClick={controls.togglePlay}
    >
      {state.playing ? <Pause /> : <Play />}
    </HwKey>
  );
}

export function SurpriseKey() {
  const { state, controls } = useRadio();
  const host = state.driver === 'host';
  const baseline = state.condition === 'baseline';
  return (
    <HwKey
      variant="surprise"
      led="host"
      ledOn={!baseline && host}
      aria-label={baseline ? 'Surprise me: switch to something different' : 'Surprise me: let the host choose'}
      aria-pressed={baseline ? undefined : host}
      onClick={controls.surprise}
    >
      <Crosshair />
      <span className="hw__caption">SURPRISE</span>
    </HwKey>
  );
}
