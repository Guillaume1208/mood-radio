import { useEffect, useId, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from 'react';
import { cx } from '../lib/cx';
import {
  clampToGrid,
  MAX_MOOD_POINTS,
  MOOD_LABELS,
  nearestPoint,
  readMood,
  type MoodReading,
} from '../lib/mood';
import { useRadio } from '../state/context';
import type { MoodChange } from '../state/radioReducer';
import type { MoodPoint } from '../types';

/** Tapping within this distance of a point grabs it instead of adding a new one. */
const GRAB_RADIUS = 0.15;
/** Pointer travel (px) below which a press counts as a tap. */
const TAP_SLOP = 4;
const KEY_STEP = 0.1;
const KEY_MOVES: Record<string, [number, number]> = {
  ArrowLeft: [-KEY_STEP, 0],
  ArrowRight: [KEY_STEP, 0],
  ArrowUp: [0, -KEY_STEP],
  ArrowDown: [0, KEY_STEP],
};

/** Label chip positions inside the grid, in % (same order as MOOD_LABELS). */
const ANCHORS: Array<[number, number]> = [
  [88.5, 50],
  [85.5, 12],
  [50, 6.7],
  [14.5, 12],
  [11.5, 50],
  [14.5, 88],
  [50, 93.3],
  [85.5, 88],
];

function ringStyle(readings: MoodReading[], size = 52, width = 8): CSSProperties {
  if (readings.length === 0) return { border: `${width}px solid rgba(255,255,255,0.25)` };
  if (readings.length === 1) return { border: `${width}px solid ${readings[0].color}` };
  // Two moods: split the ring by relative intensity.
  const a = Math.max(1, readings[0].intensity);
  const b = Math.max(1, readings[1].intensity);
  const cut = Math.round((a / (a + b)) * 360);
  const inner = size / 2 - width;
  const mask = `radial-gradient(circle, transparent ${inner - 1}px, #000 ${inner}px)`;
  return {
    background: `conic-gradient(${readings[0].color} 0deg ${cut}deg, ${readings[1].color} ${cut}deg 360deg)`,
    WebkitMask: mask,
    mask,
  };
}

/** Bottom sheet with the 2D mood grid (valence × arousal). Up to two points. */
export function MoodSheet() {
  const { state, dispatch } = useRadio();
  const open = state.moodSheetOpen;
  const gridRef = useRef<HTMLDivElement>(null);
  const chipsId = useId();

  // While a finger is down, points live here; they're committed to the store on release.
  const [live, setLive] = useState<MoodPoint[] | null>(null);
  const [active, setActive] = useState(0);
  const drag = useRef<{
    index: number;
    change: 'add' | 'move';
    points: MoodPoint[];
    startX: number;
    startY: number;
    moved: boolean;
  } | null>(null);

  const points = live ?? state.mood;
  const readings = points.map(readMood);
  const activeIndex = Math.min(active, Math.max(0, points.length - 1));

  // Move focus into the sheet when it opens and back to the opener when it closes.
  useEffect(() => {
    if (!open) return;
    const opener = document.activeElement as HTMLElement | null;
    gridRef.current?.focus({ preventScroll: true });
    return () => opener?.focus({ preventScroll: true });
  }, [open]);

  const close = () => dispatch({ type: 'moodSheet/close' });
  const commit = (next: MoodPoint[], change: MoodChange, via: 'tap' | 'drag' | 'key') =>
    dispatch({ type: 'mood/set', points: next, change, via });

  function toPoint(e: PointerEvent<HTMLDivElement>): MoodPoint {
    const r = e.currentTarget.getBoundingClientRect();
    return {
      x: clampToGrid(((e.clientX - r.left) / r.width) * 2 - 1),
      y: clampToGrid(((e.clientY - r.top) / r.height) * 2 - 1),
    };
  }

  function onPointerDown(e: PointerEvent<HTMLDivElement>) {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const p = toPoint(e);
    const next = state.mood.slice();
    const near = nearestPoint(next, p);
    let index: number;
    let change: 'add' | 'move';
    if (near.index >= 0 && near.distance < GRAB_RADIUS) {
      index = near.index;
      change = 'move';
    } else if (next.length < MAX_MOOD_POINTS) {
      index = next.length;
      change = 'add';
    } else {
      // Grid is full: the nearest point jumps to the tap.
      index = near.index;
      change = 'move';
    }
    next[index] = p;
    drag.current = { index, change, points: next, startX: e.clientX, startY: e.clientY, moved: false };
    setActive(index);
    setLive(next);
  }

  function onPointerMove(e: PointerEvent<HTMLDivElement>) {
    const d = drag.current;
    if (!d) return;
    if (Math.hypot(e.clientX - d.startX, e.clientY - d.startY) > TAP_SLOP) d.moved = true;
    const next = d.points.slice();
    next[d.index] = toPoint(e);
    d.points = next;
    setLive(next);
  }

  function endDrag() {
    const d = drag.current;
    if (!d) return;
    drag.current = null;
    setLive(null);
    commit(d.points, d.change, d.moved ? 'drag' : 'tap');
  }

  // Keyboard: Enter/Space adds a point at the centre (or switches between two),
  // arrows move the active point, Delete removes it.
  function onGridKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    const pts = state.mood;
    const move = KEY_MOVES[e.key];
    if (move) {
      if (!pts.length) return;
      e.preventDefault();
      const next = pts.slice();
      const q = next[activeIndex];
      next[activeIndex] = { x: clampToGrid(q.x + move[0]), y: clampToGrid(q.y + move[1]) };
      commit(next, 'move', 'key');
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      if (pts.length < MAX_MOOD_POINTS) {
        commit([...pts, { x: 0, y: 0 }], 'add', 'key');
        setActive(pts.length);
      } else {
        setActive((activeIndex + 1) % pts.length);
      }
    } else if (e.key === 'Delete' || e.key === 'Backspace') {
      if (!pts.length) return;
      e.preventDefault();
      commit(
        pts.filter((_, i) => i !== activeIndex),
        'remove',
        'key',
      );
      setActive(0);
    }
  }

  function clear() {
    commit([], 'clear', 'tap');
    setActive(0);
  }

  return (
    <div
      className={cx('sheet-layer', open && 'is-open')}
      inert={!open}
      onKeyDown={(e) => {
        if (e.key === 'Escape') close();
      }}
    >
      <div className="sheet-backdrop" onClick={close} aria-hidden="true" />
      <div className="mood-sheet" role="dialog" aria-modal="true" aria-label="Mood grid">
        <span className="sheet-grip" aria-hidden="true" />

        <div className="mood-sheet__head">
          <span className="mood-ring" style={ringStyle(readings)} aria-hidden="true" />
          <div className="mood-chips" id={chipsId}>
            {readings.length === 0 ? (
              <span className="mood-chip__name mood-chip__name--empty">Any mood</span>
            ) : (
              readings.map((m, i) => (
                <div className="mood-chip" key={i}>
                  <span className="mood-chip__name">{m.name}</span>
                  <span className="pips" role="img" aria-label={`intensity ${m.intensity} of 5`}>
                    {[1, 2, 3, 4, 5].map((k) => (
                      <span
                        key={k}
                        className="pip"
                        style={k <= m.intensity ? { background: m.color, borderColor: m.color } : undefined}
                      />
                    ))}
                  </span>
                </div>
              ))
            )}
          </div>
          <button type="button" className="pill-btn pill-btn--ghost" onClick={clear}>
            Clear
          </button>
          <button type="button" className="pill-btn pill-btn--solid" onClick={close}>
            Done
          </button>
        </div>

        <div className="mood-grid-wrap">
          <div
            ref={gridRef}
            className="mood-grid"
            role="application"
            tabIndex={0}
            aria-label="Mood grid. Left to right: unpleasant to pleasant. Bottom to top: calm to energetic. Farther from the centre means stronger. Tap to place up to two points and drag to move them. Keyboard: Enter adds a point, arrows move it, Delete removes it."
            aria-describedby={chipsId}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={endDrag}
            onPointerCancel={endDrag}
            onLostPointerCapture={endDrag}
            onKeyDown={onGridKeyDown}
          />
          <span className="mood-grid__axis mood-grid__axis--v" aria-hidden="true" />
          <span className="mood-grid__axis mood-grid__axis--h" aria-hidden="true" />
          {MOOD_LABELS.map((l, i) => (
            <span
              key={l.name}
              className="mood-anchor"
              style={{ left: `${ANCHORS[i][0]}%`, top: `${ANCHORS[i][1]}%`, borderColor: l.color }}
              aria-hidden="true"
            >
              {l.name}
            </span>
          ))}
          {points.map((p, i) => (
            <span
              key={i}
              className={cx('mood-dot', i === activeIndex && 'is-active')}
              style={{ left: `${50 + p.x * 50}%`, top: `${50 + p.y * 50}%`, background: readings[i].color }}
              aria-hidden="true"
            />
          ))}
        </div>
      </div>
    </div>
  );
}
