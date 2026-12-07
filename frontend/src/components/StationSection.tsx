import { cx } from '../lib/cx';
import { pad2 } from '../lib/format';
import { useRotaryKnob } from '../lib/useRotaryKnob';
import { useRadio } from '../state/context';
import type { Station, Via } from '../types';
import { StationCover } from './Covers';
import { Knob, Screen } from './Hardware';
import { TurnHint } from './Icons';
import { StatusLine } from './StatusLine';

/** 45° of knob rotation = one station. */
const DEG_PER_STATION = 45;
/** Tile width (64) + gap (8). */
const TILE_PITCH = 72;
const HALF_TILE = 32;

/** Station display (name + sliding cover row) and the big STATION knob. */
export function StationSection() {
  const { state, dispatch } = useRadio();
  const { stations } = state;
  const commit = (index: number, via: Via) => dispatch({ type: 'station/set', index, via });
  const knob = useRotaryKnob({
    value: state.stationIndex,
    min: 0,
    max: stations.length - 1,
    degPerStep: DEG_PER_STATION,
    onCommit: commit,
  });

  const selected = Math.round(knob.position);
  const station = stations[selected];

  return (
    <div className="station-section">
      <Screen glassClassName="display">
        <div className="display__row">
          <StatusLine />
          <span className="vfd vfd--small">
            STATION {pad2(selected + 1)} / {pad2(stations.length)}
          </span>
        </div>
        <span className="vfd vfd--title">{station.name}</span>
        <StationStrip
          stations={stations}
          position={knob.position}
          dragging={knob.dragging}
          wheelRef={knob.wheelRef}
          onPick={(i) => commit(i, 'tap')}
        />
      </Screen>

      <div className="station-knob-row">
        <TurnHint dir="prev" />
        <div className="knob-col">
          <Knob
            size="lg"
            angle={knob.position * DEG_PER_STATION}
            dragging={knob.dragging}
            ref={knob.wheelRef}
            aria-label={`Station knob: grab and turn to change playlist. Now: ${station.name}, station ${selected + 1} of ${stations.length}`}
            {...knob.handlers}
          />
          <span className="panel-label">STATION</span>
        </div>
        <TurnHint dir="next" />
      </div>
    </div>
  );
}

function StationStrip({
  stations,
  position,
  dragging,
  wheelRef,
  onPick,
}: {
  stations: Station[];
  /** Continuous while the knob is turning; the row follows it. */
  position: number;
  dragging: boolean;
  wheelRef: (el: HTMLElement | null) => void;
  onPick: (index: number) => void;
}) {
  const selected = Math.round(position);
  return (
    <div ref={wheelRef} className={cx('station-strip', dragging && 'is-dragging')}>
      <span className="station-strip__frame" aria-hidden="true" />
      <div className="station-strip__row" style={{ transform: `translateX(${-HALF_TILE - position * TILE_PITCH}px)` }}>
        {stations.map((s, i) => (
          <button
            key={s.id}
            type="button"
            // The knob is the keyboard control; the covers are for tapping.
            tabIndex={-1}
            className={cx('station-tile', i === selected && 'is-on')}
            style={{ opacity: Math.max(0.22, 1 - Math.abs(i - position) * 0.3) }}
            aria-label={s.name}
            aria-pressed={i === selected}
            onClick={() => onPick(i)}
          >
            <StationCover station={s} />
            <span className="station-tile__name vfd">{s.name}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
