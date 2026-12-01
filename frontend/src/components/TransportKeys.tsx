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
  const { state, dispatch } = useRadio();
  return (
    <HwKey
      variant="like"
      led="like"
      ledOn={state.liked}
      aria-label="More like this"
      aria-pressed={state.liked}
      onClick={() => dispatch({ type: 'thumb/up' })}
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
  const { state, dispatch } = useRadio();
  const host = state.driver === 'host';
  return (
    <HwKey
      variant="surprise"
      led="host"
      ledOn={host}
      aria-label="Surprise me: let the host choose"
      aria-pressed={host}
      onClick={() => dispatch({ type: 'host/surprise' })}
    >
      <Crosshair />
      <span className="hw__caption">SURPRISE</span>
    </HwKey>
  );
}
