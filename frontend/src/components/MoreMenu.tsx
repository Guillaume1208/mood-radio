import { useEffect, useRef, useState } from 'react';
import { goToLogin } from '../api/client';
import { useRadio } from '../state/context';
import { signOut } from '../state/session';
import { formatClock, PARTICIPANT_PATTERN, setupFromUrl } from '../study/setup';
import type { Condition, Skin } from '../types';

const SKINS: Array<{ id: Skin; label: string }> = [
  { id: 'radio', label: 'Dark mode' },
  { id: 'y2k', label: 'Light mode' },
];

const CONDITIONS: Array<{ id: Condition; label: string }> = [
  { id: 'full', label: 'VibeFM (all controls)' },
  { id: 'baseline', label: 'Baseline (DJ-like)' },
];

/** The ⋯ menu: study session (researcher), Spotify account, and the (hidden) skin switch. */
export function MoreMenu() {
  const { state, dispatch } = useRadio();
  const open = state.menuOpen;
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const opener = document.activeElement as HTMLElement | null;
    panelRef.current?.querySelector<HTMLElement>('button, input')?.focus({ preventScroll: true });
    return () => opener?.focus({ preventScroll: true });
  }, [open]);

  if (!open) return null;
  const close = () => dispatch({ type: 'menu/close' });
  const { session } = state;

  return (
    <div
      className="menu-layer"
      onKeyDown={(e) => {
        if (e.key === 'Escape') close();
      }}
    >
      <div className="menu-backdrop" onClick={close} aria-hidden="true" />
      <div className="menu" role="dialog" aria-modal="true" aria-label="Settings" ref={panelRef}>
        <StudySection />

        {session.status === 'signed-in' && (
          <section className="menu__section">
            <p className="menu__title">Spotify</p>
            <p className="menu__account">{session.user.name}</p>
            {session.user.premium === false && <p className="menu__note">Playback needs Spotify Premium.</p>}
            <div className="menu__options">
              <button type="button" className="menu__option" onClick={() => goToLogin(true)}>
                Switch account
              </button>
              <button type="button" className="menu__option" onClick={() => void signOut(dispatch)}>
                Sign out
              </button>
            </div>
          </section>
        )}
        {session.status === 'demo' && (
          <section className="menu__section">
            <p className="menu__title">Demo data</p>
            <div className="menu__options">
              <button type="button" className="menu__option" onClick={() => goToLogin()}>
                Connect Spotify
              </button>
            </div>
          </section>
        )}

        <section className="menu__section">
          <p className="menu__title" id="menu-skin-label">
            Appearance
          </p>
          <div className="menu__options" role="radiogroup" aria-labelledby="menu-skin-label">
            {SKINS.map((s) => (
              <button
                key={s.id}
                type="button"
                role="radio"
                aria-checked={state.skin === s.id}
                className="menu__option"
                onClick={() => dispatch({ type: 'skin/set', skin: s.id })}
              >
                {s.label}
              </button>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}

/** Researcher controls: set up, run and end a study session. */
function StudySection() {
  const { state, dispatch, study } = useRadio();
  const [defaults] = useState(setupFromUrl);
  const [participant, setParticipant] = useState(defaults.participant);
  const [minutes, setMinutes] = useState(String(defaults.minutes));
  const [now, setNow] = useState(() => Date.now());
  const s = state.study;
  const running = !!s && !s.endedAt;

  // Live session clock while the menu is open.
  useEffect(() => {
    if (!running) return;
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [running]);

  if (s) {
    const elapsed = Math.max(0, (s.endedAt ?? now) - s.startedAt);
    const limit = s.durationMs ? ` / ${formatClock(s.durationMs)}` : '';
    return (
      <section className="menu__section">
        <p className="menu__title">Study session</p>
        <p className="menu__account">
          {s.participant} · {s.condition === 'full' ? 'VibeFM' : 'Baseline'}
        </p>
        <p className="menu__note" aria-live="off">
          {running ? 'Running' : `Ended (${s.endReason === 'timer' ? 'time up' : 'by researcher'})`}: {formatClock(elapsed)}
          {limit}
        </p>
        <div className="menu__options">
          {running ? (
            <button type="button" className="menu__option" onClick={study.end}>
              End session
            </button>
          ) : (
            <button type="button" className="menu__option" onClick={study.clear}>
              New session
            </button>
          )}
        </div>
      </section>
    );
  }

  const minutesValue = Number(minutes);
  const valid = PARTICIPANT_PATTERN.test(participant.trim()) && Number.isFinite(minutesValue) && minutesValue >= 0;
  const musicReady = state.session.status === 'signed-in' || state.session.status === 'demo';

  return (
    <section className="menu__section">
      <p className="menu__title" id="menu-study-label">
        Study session
      </p>
      <label className="menu__field">
        <span>Participant ID</span>
        <input
          className="menu__input"
          value={participant}
          onChange={(e) => setParticipant(e.target.value)}
          placeholder="e.g. P01"
          maxLength={40}
          autoComplete="off"
          spellCheck={false}
        />
      </label>
      <div className="menu__options" role="radiogroup" aria-labelledby="menu-study-label">
        {CONDITIONS.map((c) => (
          <button
            key={c.id}
            type="button"
            role="radio"
            aria-checked={state.condition === c.id}
            className="menu__option"
            onClick={() => dispatch({ type: 'condition/set', condition: c.id })}
          >
            {c.label}
          </button>
        ))}
      </div>
      <label className="menu__field">
        <span>Minutes (0 = no limit)</span>
        <input
          className="menu__input"
          type="number"
          min={0}
          step={1}
          value={minutes}
          onChange={(e) => setMinutes(e.target.value)}
        />
      </label>
      <button
        type="button"
        className="menu__option menu__option--primary"
        disabled={!valid || !musicReady}
        onClick={() => study.start(participant, state.condition, minutesValue)}
      >
        Start session
      </button>
      {!musicReady && <p className="menu__note">Connect Spotify (or use demo data) first.</p>}
      {musicReady && participant && !PARTICIPANT_PATTERN.test(participant.trim()) && (
        <p className="menu__note">Use letters, numbers, - or _ only.</p>
      )}
    </section>
  );
}
