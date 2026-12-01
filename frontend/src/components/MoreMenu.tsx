import { useEffect, useRef } from 'react';
import { useRadio } from '../state/context';
import type { Skin } from '../types';

const SKINS: Array<{ id: Skin; label: string }> = [
  { id: 'radio', label: 'Black radio' },
  { id: 'y2k', label: 'Y2K' },
];

/** The ⋯ menu. Holds the (hidden) skin switch; Phase 5 adds the baseline-mode switch here. */
export function MoreMenu() {
  const { state, dispatch } = useRadio();
  const open = state.menuOpen;
  const firstRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const opener = document.activeElement as HTMLElement | null;
    firstRef.current?.focus({ preventScroll: true });
    return () => opener?.focus({ preventScroll: true });
  }, [open]);

  if (!open) return null;
  const close = () => dispatch({ type: 'menu/close' });

  return (
    <div
      className="menu-layer"
      onKeyDown={(e) => {
        if (e.key === 'Escape') close();
      }}
    >
      <div className="menu-backdrop" onClick={close} aria-hidden="true" />
      <div className="menu" role="dialog" aria-modal="true" aria-label="Settings">
        <p className="menu__title" id="menu-skin-label">
          Skin
        </p>
        <div className="menu__options" role="radiogroup" aria-labelledby="menu-skin-label">
          {SKINS.map((s, i) => (
            <button
              key={s.id}
              ref={i === 0 ? firstRef : undefined}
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
      </div>
    </div>
  );
}
