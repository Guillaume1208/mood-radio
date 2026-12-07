import { Fragment, useRef, useState, type PointerEvent } from 'react';
import { cx } from '../lib/cx';
import { clamp } from '../lib/format';
import { useRotaryKnob } from '../lib/useRotaryKnob';
import { useRadio } from '../state/context';
import { DISCOVERY_STEPS } from '../state/radioReducer';
import type { Via } from '../types';
import { Knob } from './Hardware';

/** 40° of knob rotation = one discovery step. */
const DEG_PER_STEP = 40;
const MAX_STEP = DISCOVERY_STEPS.length - 1;
/** The scale runs from 14 px inside the left edge to 14 px inside the right edge. */
const SCALE_INSET = 14;

const scaleX = (pos: number) => `calc(${SCALE_INSET}px + (100% - ${SCALE_INSET * 2}px) * ${pos / MAX_STEP})`;

/** Backlit needle dial plus the DISCOVERY knob. Both drive the same 5-step value. */
export function DiscoverySection() {
  const { state, dispatch } = useRadio();
  const commit = (step: number, via: Via) => dispatch({ type: 'discovery/set', step, via });
  const knob = useRotaryKnob({
    value: state.discovery,
    min: 0,
    max: MAX_STEP,
    degPerStep: DEG_PER_STEP,
    onCommit: commit,
  });

  // Dragging the needle directly.
  const [needleLive, setNeedleLive] = useState<number | null>(null);
  const needleDrag = useRef<number | null>(null);

  const position = knob.live ?? needleLive ?? state.discovery;
  const dragging = knob.dragging || needleLive !== null;
  const step = Math.round(position);
  const stepName = DISCOVERY_STEPS[step];

  function valueAt(e: PointerEvent<HTMLDivElement>): number {
    const r = e.currentTarget.getBoundingClientRect();
    return clamp(((e.clientX - r.left - SCALE_INSET) / (r.width - SCALE_INSET * 2)) * MAX_STEP, 0, MAX_STEP);
  }

  function onDialDown(e: PointerEvent<HTMLDivElement>) {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    needleDrag.current = valueAt(e);
    setNeedleLive(needleDrag.current);
  }
  function onDialMove(e: PointerEvent<HTMLDivElement>) {
    if (needleDrag.current === null) return;
    needleDrag.current = valueAt(e);
    setNeedleLive(needleDrag.current);
  }
  function onDialEnd() {
    if (needleDrag.current === null) return;
    const next = Math.round(needleDrag.current);
    needleDrag.current = null;
    setNeedleLive(null);
    if (next !== state.discovery) commit(next, 'drag');
  }

  return (
    <div className="discovery-row">
      <div className="dial-frame">
        <div
          ref={knob.wheelRef}
          className={cx('dial', dragging && 'is-dragging')}
          role="slider"
          tabIndex={0}
          aria-label="Discovery: all familiar to all new"
          aria-valuemin={0}
          aria-valuemax={MAX_STEP}
          aria-valuenow={step}
          aria-valuetext={stepName}
          onPointerDown={onDialDown}
          onPointerMove={onDialMove}
          onPointerUp={onDialEnd}
          onPointerCancel={onDialEnd}
          onLostPointerCapture={onDialEnd}
          onKeyDown={knob.handlers.onKeyDown}
        >
          <span className="dial__minor" aria-hidden="true" />
          <span className="dial__baseline" aria-hidden="true" />
          {DISCOVERY_STEPS.map((name, i) => (
            <Fragment key={name}>
              <span className="dial__tick" style={{ left: scaleX(i) }} aria-hidden="true" />
              <span
                className={cx(
                  'dial__label',
                  i === 0 && 'dial__label--start',
                  i === MAX_STEP && 'dial__label--end',
                  i === step && 'is-on',
                )}
                style={{ left: scaleX(i) }}
                aria-hidden="true"
              >
                {name}
              </span>
            </Fragment>
          ))}
          <span className="dial__needle" style={{ left: `calc(${scaleX(position)} - 1px)` }} aria-hidden="true" />
          <span className="dial__gloss" aria-hidden="true" />
        </div>
      </div>

      <div className="knob-col">
        <Knob
          size="sm"
          angle={position * DEG_PER_STEP}
          dragging={dragging}
          ref={knob.wheelRef}
          aria-label={`Discovery knob: turn clockwise for newer music, anticlockwise for more familiar. Now: ${stepName}`}
          {...knob.handlers}
        />
        <span className="panel-label">DISCOVERY</span>
      </div>
    </div>
  );
}
