import { useRef, useState, type MouseEvent, type PointerEvent } from 'react';
import { cx } from '../lib/cx';
import { clamp } from '../lib/format';
import { useRadio } from '../state/context';
import type { View } from '../types';
import { TrackCover } from './Covers';
import { ChevronUp, MoreDots } from './Icons';
import { NowPlayingScreen } from './NowPlayingScreen';
import { RadioPanelBody } from './RadioPanel';

/** Height of the grip / mini player, which stays visible at the bottom of screen 1. */
const HANDLE_H = 56;
/** Drag farther than this to switch screens. */
const SWITCH_PX = 60;
/** Drags shorter than this count as a tap (which also switches). */
const TAP_PX = 6;

/**
 * The two screens are stacked vertically. Dragging the handle moves them with the
 * finger; on release they switch or snap back (0.35 s ease-out, in CSS).
 */
export function Pager() {
  const { state, dispatch } = useRadio();
  const { view, current } = state;
  const pagerRef = useRef<HTMLDivElement>(null);
  const start = useRef<{ y: number; moved: boolean; travel: number } | null>(null);
  const [drag, setDrag] = useState<{ dy: number; travel: number } | null>(null);

  const other: View = view === 'play' ? 'radio' : 'play';

  function onPointerDown(e: PointerEvent<HTMLDivElement>) {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const appHeight = pagerRef.current?.parentElement?.clientHeight ?? window.innerHeight;
    const travel = appHeight - HANDLE_H;
    start.current = { y: e.clientY, moved: false, travel };
    setDrag({ dy: 0, travel });
  }

  function onPointerMove(e: PointerEvent<HTMLDivElement>) {
    const s = start.current;
    if (!s) return;
    const dy = e.clientY - s.y;
    if (Math.abs(dy) >= TAP_PX) s.moved = true;
    setDrag({ dy, travel: s.travel });
  }

  function onPointerUp(e: PointerEvent<HTMLDivElement>) {
    const s = start.current;
    if (!s) return;
    start.current = null;
    setDrag(null);
    const dy = e.clientY - s.y;
    if (!s.moved) {
      dispatch({ type: 'view/set', view: other, via: 'tap' });
    } else if ((view === 'play' && dy < -SWITCH_PX) || (view === 'radio' && dy > SWITCH_PX)) {
      dispatch({ type: 'view/set', view: other, via: 'swipe' });
    }
  }

  function onPointerCancel() {
    start.current = null;
    setDrag(null);
  }

  // Pointer taps are handled by the swipe logic above; this only handles
  // keyboard activation (Enter/Space), which fires click with detail 0.
  function onKeyboardActivate(e: MouseEvent<HTMLButtonElement>) {
    if (e.detail === 0) dispatch({ type: 'view/set', view: other, via: 'key' });
  }

  // Baseline (Spotify-DJ-like): one screen, no radio panel.
  if (state.condition === 'baseline') {
    return (
      <div ref={pagerRef} className="pager">
        <NowPlayingScreen active />
      </div>
    );
  }

  const dragStyle = drag
    ? { transform: `translateY(${clamp((view === 'play' ? 0 : -drag.travel) + drag.dy, -drag.travel, 0)}px)` }
    : undefined;

  return (
    <div
      ref={pagerRef}
      className={cx('pager', view === 'radio' && 'is-radio', drag && 'is-dragging')}
      style={dragStyle}
    >
      <NowPlayingScreen active={view === 'play'} />

      <section className="screen-radio" aria-label="Radio panel">
        <div
          className="handle"
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerCancel}
        >
          <span className="handle__grip" aria-hidden="true" />
          {view === 'play' ? (
            <button
              type="button"
              className="handle__hit handle__label"
              aria-label="Radio panel: swipe up or tap to open"
              onClick={onKeyboardActivate}
            >
              <ChevronUp />
              RADIO PANEL
            </button>
          ) : (
            <div className="handle__mini">
              <button
                type="button"
                className="handle__hit handle__mini-hit"
                aria-label={`Now playing: ${current?.title ?? 'nothing'} by ${current?.artist ?? 'nobody'}. Swipe down or tap to go back.`}
                onClick={onKeyboardActivate}
              >
                <TrackCover track={current} className="mini-cover" />
                <span className="mini-text">
                  {current ? `${current.title} · ${current.artist}` : '—'}
                </span>
              </button>
              <button
                type="button"
                className="icon-btn icon-btn--mini"
                aria-label="More"
                aria-haspopup="dialog"
                // Don't let a tap on ⋯ start a swipe.
                onPointerDown={(e) => e.stopPropagation()}
                onClick={() => dispatch({ type: 'menu/open' })}
              >
                <MoreDots />
              </button>
            </div>
          )}
        </div>
        <RadioPanelBody active={view === 'radio'} />
      </section>
    </div>
  );
}
