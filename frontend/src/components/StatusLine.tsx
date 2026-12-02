import { cx } from '../lib/cx';
import { useRadio } from '../state/context';

/** "HOST IS CHOOSING" (red on-air lamp) or "YOU ARE STEERING" (blue lamp). */
export function StatusLine() {
  const { state } = useRadio();
  const host = state.driver === 'host';
  return (
    <span className="status vfd">
      <span className={cx('status__lamp', host && 'is-host')} aria-hidden="true" />
      {host ? 'Host is choosing' : 'You are steering'}
    </span>
  );
}
