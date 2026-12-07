import { useEffect, useRef, useState, type ReactNode } from 'react';
import { goToLogin } from '../api/client';
import { cx } from '../lib/cx';
import { useRadio } from '../state/context';
import { signOut } from '../state/session';
import { formatClock, PARTICIPANT_PATTERN, setupFromUrl } from '../study/setup';
import type { Condition, Skin } from '../types';
import { TrackCover } from './Covers';
import * as I from './MenuIcons';

const SKINS: Array<{ id: Skin; label: string }> = [
  { id: 'radio', label: 'Dark mode' },
  { id: 'y2k', label: 'Light mode' },
];

const CONDITIONS: Array<{ id: Condition; label: string }> = [
  { id: 'full', label: 'VibeFM' },
  { id: 'baseline', label: 'Baseline' },
];

/** Spotify's own ⋯ options. Not built yet: they show, and say so when tapped. */
const SPOTIFY_ITEMS: Array<{ id: string; label: string; icon: ReactNode; badge?: string; more?: boolean }> = [
  { id: 'queue', label: 'Go to Queue', icon: <I.Queue /> },
  { id: 'jam', label: 'Start a Jam', icon: <I.Jam /> },
  { id: 'radio', label: 'Go to radio', icon: <I.Radio /> },
  { id: 'album', label: 'Go to album', icon: <I.Album /> },
  { id: 'artist', label: 'Go to artist', icon: <I.Artist /> },
  { id: 'songdna', label: 'Explore SongDNA', icon: <I.SongDna />, badge: 'Beta' },
  { id: 'concerts', label: 'Go to artist concerts', icon: <I.Ticket /> },
  { id: 'credits', label: 'View song credits', icon: <I.Credits /> },
  { id: 'sleep', label: 'Sleep timer', icon: <I.Timer /> },
  { id: 'pick_dj', label: 'Pick your DJ', icon: <I.Dj />, more: true },
  { id: 'dj_commentary', label: 'DJ commentary', icon: <I.Commentary />, more: true },
  { id: 'spotify_code', label: 'Show Spotify Code', icon: <I.Code />, more: true },
];

const SOON_MS = 2200;

/**
 * The ⋯ sheet, like Spotify's: the song on top, Spotify's options (placeholders for now), then
 * VibeFM's settings: condition, appearance, account, and the study controls folded away under
 * "Researcher" so participants don't stumble on them.
 */
export function MoreMenu() {
  const { state, dispatch } = useRadio();
  const open = state.menuOpen;
  const panelRef = useRef<HTMLDivElement>(null);
  const [soon, setSoon] = useState<string | null>(null);
  const [researcher, setResearcher] = useState(false);

  useEffect(() => {
    if (!open) return;
    const opener = document.activeElement as HTMLElement | null;
    panelRef.current?.querySelector<HTMLElement>('button, input')?.focus({ preventScroll: true });
    return () => opener?.focus({ preventScroll: true });
  }, [open]);

  useEffect(() => {
    if (!soon) return;
    const id = window.setTimeout(() => setSoon(null), SOON_MS);
    return () => window.clearTimeout(id);
  }, [soon]);

  if (!open) return null;
  const close = () => {
    setSoon(null);
    dispatch({ type: 'menu/close' });
  };
  const { session, current: track } = state;
  const running = !!state.study && !state.study.endedAt;

  return (
    <div
      className="menu-layer"
      onKeyDown={(e) => {
        if (e.key === 'Escape') close();
      }}
    >
      <div className="menu-backdrop" onClick={close} aria-hidden="true" />
      <div className="menu" role="dialog" aria-modal="true" aria-label="More options" ref={panelRef}>
        <button type="button" className="menu__grip" aria-label="Close" onClick={close}>
          <span className="sheet-grip" aria-hidden="true" />
        </button>

        <div className="menu__song">
          <TrackCover track={track} className="menu__cover" />
          <div className="menu__song-text">
            <span className="menu__song-title">{track?.title ?? 'Nothing playing'}</span>
            {track && (
              <span className="menu__song-sub">
                {track.artist}
                {track.album ? ` • ${track.album}` : ''}
              </span>
            )}
          </div>
        </div>

        <ul className="menu__list">
          {SPOTIFY_ITEMS.map((item) => (
            <li key={item.id}>
              <button
                type="button"
                className="menu__row"
                aria-describedby={soon === item.id ? 'menu-soon' : undefined}
                onClick={() => {
                  setSoon(item.id);
                  dispatch({ type: 'menu/placeholder', item: item.id });
                }}
              >
                <span className="menu__row-icon">{item.icon}</span>
                <span className="menu__row-label">{item.label}</span>
                {item.badge && <span className="menu__badge">{item.badge}</span>}
                {item.more && (
                  <span className="menu__row-more">
                    <I.ChevronRight />
                  </span>
                )}
              </button>
            </li>
          ))}
        </ul>

        <section className="menu__section">
          <p className="menu__title" id="menu-condition-label">
            Mode
          </p>
          <div className="menu__segmented" role="radiogroup" aria-labelledby="menu-condition-label">
            {CONDITIONS.map((c) => (
              <button
                key={c.id}
                type="button"
                role="radio"
                aria-checked={state.condition === c.id}
                className="menu__option"
                disabled={running && state.condition !== c.id}
                onClick={() => dispatch({ type: 'condition/set', condition: c.id })}
              >
                {c.label}
              </button>
            ))}
          </div>
          {running && <p className="menu__note">Locked while a study session runs.</p>}
        </section>

        <section className="menu__section">
          <p className="menu__title" id="menu-skin-label">
            Appearance
          </p>
          <div className="menu__segmented" role="radiogroup" aria-labelledby="menu-skin-label">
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

        {session.status === 'signed-in' && (
          <section className="menu__section">
            <p className="menu__title">Account</p>
            <p className="menu__account">{session.user.name}</p>
            {session.user.premium === false && <p className="menu__note">Playback needs Spotify Premium.</p>}
            <div className="menu__segmented">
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
            <p className="menu__title">Account</p>
            <p className="menu__note">Using demo data.</p>
            <div className="menu__segmented">
              <button type="button" className="menu__option" onClick={() => goToLogin()}>
                Connect Spotify
              </button>
            </div>
          </section>
        )}

        <section className="menu__section">
          <button
            type="button"
            className="menu__disclosure"
            aria-expanded={researcher}
            aria-controls="menu-researcher"
            onClick={() => setResearcher((v) => !v)}
          >
            <span>Researcher</span>
            {state.study && <span className="menu__disclosure-status">{running ? 'Session running' : 'Session ended'}</span>}
            <span className={cx('menu__disclosure-chevron', researcher && 'is-open')}>
              <I.ChevronRight />
            </span>
          </button>
          {researcher && (
            <div id="menu-researcher">
              <StudySection />
            </div>
          )}
        </section>

        <p id="menu-soon" className={cx('menu__toast', soon && 'is-on')} role="status" aria-live="polite">
          {soon ? `${SPOTIFY_ITEMS.find((i) => i.id === soon)?.label}: not available in VibeFM yet` : ''}
        </p>
      </div>
    </div>
  );
}

/** Researcher controls: set up, run and end a study session. */
function StudySection() {
  const { state, study } = useRadio();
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
      <div className="menu__study">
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
      </div>
    );
  }

  const minutesValue = Number(minutes);
  const valid = PARTICIPANT_PATTERN.test(participant.trim()) && Number.isFinite(minutesValue) && minutesValue >= 0;
  const musicReady = state.session.status === 'signed-in' || state.session.status === 'demo';

  return (
    <div className="menu__study">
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
      <p className="menu__note">Condition: {state.condition === 'full' ? 'VibeFM' : 'Baseline'} (set under Mode).</p>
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
    </div>
  );
}
