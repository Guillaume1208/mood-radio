import { lampBackground, moodNames, NEUTRAL_COLOR, readMood } from '../lib/mood';
import { useRadio } from '../state/context';

/** Wide pill: glowing lamp in the mood colour(s), MOOD label, names, and a mini grid. */
export function MoodButton() {
  const { state, dispatch } = useRadio();
  const readings = state.mood.map(readMood);
  const names = moodNames(readings);
  const glowColors = readings.length ? readings.map((m) => m.color) : [NEUTRAL_COLOR];
  const glow = glowColors.map((c) => `0 0 12px ${c}`).join(', ');

  return (
    <button
      type="button"
      className="hw hw--mood"
      aria-haspopup="dialog"
      aria-label={`Mood: ${names}. Open the mood grid.`}
      onClick={() => dispatch({ type: 'moodSheet/open' })}
    >
      <span className="mood-lamp" aria-hidden="true">
        <span
          className="mood-lamp__bulb"
          style={{
            background: lampBackground(readings),
            boxShadow: `inset 0 2px 4px rgba(255,255,255,0.45), inset 0 -3px 6px rgba(0,0,0,0.45), ${glow}`,
          }}
        />
      </span>
      <span className="mood-btn__text">
        <span className="panel-label">MOOD</span>
        <span className="mood-btn__names">{names}</span>
      </span>
      <span className="grid-icon" aria-hidden="true">
        <span className="grid-icon__v" />
        <span className="grid-icon__h" />
        {state.mood.map((p, i) => (
          <span
            key={i}
            className="grid-icon__dot"
            style={{
              left: 14 + p.x * 11,
              top: 14 + p.y * 11,
              background: readings[i].color,
              boxShadow: `0 0 4px ${readings[i].color}`,
            }}
          />
        ))}
      </span>
    </button>
  );
}
