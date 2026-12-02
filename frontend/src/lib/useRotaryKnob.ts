import { useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { clamp } from './format';

/** Ignore angle changes this close to the knob's centre, where atan2 swings wildly. */
const DEAD_ZONE_PX = 8;

interface Options {
  /** Committed step (integer). */
  value: number;
  min: number;
  max: number;
  /** Degrees of rotation per step (45° for station, 40° for discovery). */
  degPerStep: number;
  onCommit: (step: number, via: 'knob' | 'key') => void;
}

/** Arrow keys move one step; Home/End jump to the ends. Returns null for other keys. */
export function keyStep(key: string, value: number, min: number, max: number): number | null {
  switch (key) {
    case 'ArrowRight':
    case 'ArrowUp':
      return Math.min(max, value + 1);
    case 'ArrowLeft':
    case 'ArrowDown':
      return Math.max(min, value - 1);
    case 'Home':
      return min;
    case 'End':
      return max;
    default:
      return null;
  }
}

/**
 * Pointer-driven rotary knob: the angle of the pointer around the knob's centre
 * (atan2) is accumulated across frames, so you can keep turning past ±180°.
 * While dragging, `position` is a continuous value; on release it snaps to the
 * nearest step and calls onCommit if the step changed.
 */
export function useRotaryKnob({ value, min, max, degPerStep, onCommit }: Options) {
  const [live, setLive] = useState<number | null>(null);
  const drag = useRef<{ lastAngle: number; turned: number; start: number; current: number } | null>(null);

  function pointerAngle(e: PointerEvent<HTMLElement>): number | null {
    const r = e.currentTarget.getBoundingClientRect();
    const dx = e.clientX - (r.left + r.width / 2);
    const dy = e.clientY - (r.top + r.height / 2);
    if (Math.hypot(dx, dy) < DEAD_ZONE_PX) return null;
    // 0° points up, clockwise is positive.
    return (Math.atan2(dx, -dy) * 180) / Math.PI;
  }

  function onPointerDown(e: PointerEvent<HTMLElement>) {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { lastAngle: pointerAngle(e) ?? 0, turned: 0, start: value, current: value };
    setLive(value);
  }

  function onPointerMove(e: PointerEvent<HTMLElement>) {
    const d = drag.current;
    if (!d) return;
    const angle = pointerAngle(e);
    if (angle === null) return;
    let delta = angle - d.lastAngle;
    if (delta > 180) delta -= 360;
    if (delta < -180) delta += 360;
    d.lastAngle = angle;
    d.turned += delta;
    d.current = clamp(d.start + d.turned / degPerStep, min, max);
    setLive(d.current);
  }

  function endDrag() {
    const d = drag.current;
    if (!d) return;
    drag.current = null;
    setLive(null);
    const step = Math.round(d.current);
    if (step !== value) onCommit(step, 'knob');
  }

  function onKeyDown(e: KeyboardEvent<HTMLElement>) {
    const next = keyStep(e.key, value, min, max);
    if (next === null) return;
    e.preventDefault();
    if (next !== value) onCommit(next, 'key');
  }

  return {
    position: live ?? value,
    live,
    dragging: live !== null,
    handlers: {
      onPointerDown,
      onPointerMove,
      onPointerUp: endDrag,
      onPointerCancel: endDrag,
      onLostPointerCapture: endDrag,
      onKeyDown,
    },
  };
}
