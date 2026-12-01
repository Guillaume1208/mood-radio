import { useEffect, useRef } from 'react';
import { goToLogin } from '../api/client';
import { useRadio } from '../state/context';
import { signOut } from '../state/session';
import type { Skin } from '../types';

const SKINS: Array<{ id: Skin; label: string }> = [
  { id: 'radio', label: 'Black radio' },
  { id: 'y2k', label: 'Y2K' },
];

/** The ⋯ menu: Spotify account, and the (hidden) skin switch. Phase 5 adds the baseline-mode switch. */
export function MoreMenu() {
  const { state, dispatch } = useRadio();
  const open = state.menuOpen;
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const opener = document.activeElement as HTMLElement | null;
    panelRef.current?.querySelector('button')?.focus({ preventScroll: true });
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
            Skin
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
