/** Player error codes → what the listener sees on the display. */
const MESSAGES: Record<string, string> = {
  premium_required: 'Spotify Premium is needed to play music here.',
  unsupported_browser: "This browser can't play Spotify. Use an up-to-date Chrome, Edge or Firefox.",
  drm_unavailable:
    'This browser has protected-content playback (DRM / Widevine) turned off or missing. Turn it on, or use Chrome or Edge.',
  insecure_context: 'Spotify can only play on a secure address. Open http://127.0.0.1:5173 instead.',
  sdk_auth_failed: "Spotify's player didn't accept the login. Sign out and connect again.",
  token_failed: "Couldn't get a Spotify token from the Mood Radio back end.",
  session_expired: 'Spotify login expired. Sign out and connect again.',
  sdk_load_failed: "Couldn't load Spotify's player. Check your connection.",
  connect_failed: "Couldn't connect to Spotify's player.",
  player_not_ready: 'The player is still connecting. Try again in a moment.',
  empty_station: 'No playable songs on this station. Turn to another one.',
  unreachable: "Can't reach the Mood Radio back end.",
  playback_failed: "Couldn't play that song.",
};

/**
 * `error` is a code, "code: Spotify's own message", or a raw message from the back end.
 * Spotify's wording is kept (in parentheses) so problems can be reported exactly.
 */
export function playerMessage(error: string): string {
  const [code, ...rest] = error.split(': ');
  const detail = rest.join(': ');
  if (code === 'token_failed' && detail === 'session_expired') return MESSAGES.session_expired;
  const base = MESSAGES[code];
  if (base) return detail ? `${base} (Spotify: ${detail})` : base;
  if (/premium required/i.test(error)) return MESSAGES.premium_required;
  return error;
}
