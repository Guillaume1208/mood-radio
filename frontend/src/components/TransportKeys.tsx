import { useRadio } from '../state/context';
import { pendingChanges } from '../state/radioReducer';
import { HwKey } from './Hardware';
import { cx } from '../lib/cx';
import { Broadcast, Next, Pause, Play, Previous, ThumbDown, ThumbUp } from './Icons';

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

/**
 * Radio panel: send the new station / discovery / mood to the host. The red light blinks while
 * there are changes the host hasn't heard yet; with nothing new, the key does nothing.
 */
export function RequestKey() {
  const { state, controls } = useRadio();
  const pending = pendingChanges(state).any;
  return (
    <HwKey
      variant="play"
      led="host"
      ledOn={pending}
      className={cx('hw--request', !pending && 'is-idle')}
      aria-label={pending ? 'Request: send your new settings to the host' : 'Request: change a knob or the mood first'}
      aria-disabled={!pending}
      onClick={controls.request}
    >
      <Broadcast />
      <span className="hw__caption">REQUEST</span>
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
