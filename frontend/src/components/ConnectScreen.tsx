import { goToLogin } from '../api/client';
import { cx } from '../lib/cx';
import { useRadio } from '../state/context';
import { connectSpotify } from '../state/session';
import { Screen } from './Hardware';

const RETRY = 'Spotify login failed. Please try again.';

/** What each error code from the back end (or the client) means to a listener. */
const MESSAGES: Record<string, string> = {
  not_configured:
    'The back end has no Spotify app credentials yet. Add SPOTIFY_CLIENT_ID and SPOTIFY_CLIENT_SECRET to .env, then restart it.',
  denied: 'Spotify login was cancelled.',
  state_mismatch: 'That login attempt expired. Please try again.',
  token_exchange_failed: RETRY,
  profile_failed: RETRY,
  spotify_error: RETRY,
  not_registered: "This Spotify account isn't on the app's tester list yet. Ask the study team to add it.",
  session_expired: 'Your Spotify login expired. Please connect again.',
  needs_reconnect:
    'Mood Radio needs one more Spotify permission to play music. Click Connect Spotify and accept it.',
  unreachable: "Can't reach the Mood Radio back end. Is it running on 127.0.0.1:8000?",
};

/** Shown until we know who's listening: checking, signed out, or failed. */
export function ConnectScreen() {
  const { state, dispatch } = useRadio();
  const session = state.session;
  const checking = session.status === 'checking';
  const error = session.status === 'signed-out' || session.status === 'failed' ? session.error : null;
  const message = error ? (MESSAGES[error] ?? error) : null;

  return (
    <section className="connect" aria-labelledby="connect-title" aria-busy={checking}>
      <header className="topbar topbar--center">
        <span className="app-title" id="connect-title">
          MOOD RADIO
        </span>
      </header>

      <div className="connect__body">
        <Screen glassClassName="display">
          <div className="display__row">
            <span className="status vfd">
              <span className={cx('status__lamp', 'is-host', checking && 'is-blinking')} aria-hidden="true" />
              {checking ? 'Tuning in' : 'No signal'}
            </span>
          </div>
          <span className="vfd vfd--title">{checking ? 'Tuning in…' : 'Off air'}</span>
          <span className="vfd vfd--artist">Your music, picked by a radio host</span>
        </Screen>

        {message && (
          <p className="connect__error" role="alert">
            {message}
          </p>
        )}

        {!checking && (
          <div className="connect__actions">
            <button type="button" className="hw connect__btn" onClick={() => goToLogin()}>
              CONNECT SPOTIFY
            </button>
            {session.status === 'failed' && (
              <button type="button" className="link-btn" onClick={() => void connectSpotify(dispatch)}>
                Retry
              </button>
            )}
            <button type="button" className="link-btn" onClick={() => dispatch({ type: 'session/demo' })}>
              Try it with demo data
            </button>
          </div>
        )}
      </div>
    </section>
  );
}
