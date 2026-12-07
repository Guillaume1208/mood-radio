// Minimal types for Spotify's Web Playback SDK (https://sdk.scdn.co/spotify-player.js),
// covering only what we use, plus a loader for the script.

export interface SdkTrack {
  uri: string;
  id: string | null;
  name: string;
  duration_ms: number;
  /** Set when Spotify swapped in a regional copy of the track we asked for. */
  linked_from?: { uri: string | null; id: string | null };
  artists: Array<{ name: string; uri: string }>;
  album: { name: string; images: Array<{ url: string }> };
}

export interface SdkPlaybackState {
  paused: boolean;
  position: number;
  duration: number;
  loading?: boolean;
  track_window: {
    current_track: SdkTrack | null;
    previous_tracks: SdkTrack[];
    next_tracks: SdkTrack[];
  };
}

export interface SdkPlayer {
  connect(): Promise<boolean>;
  disconnect(): void;
  addListener(event: 'ready' | 'not_ready', cb: (data: { device_id: string }) => void): boolean;
  addListener(event: 'player_state_changed', cb: (state: SdkPlaybackState | null) => void): boolean;
  addListener(
    event: 'initialization_error' | 'authentication_error' | 'account_error' | 'playback_error',
    cb: (error: { message: string }) => void,
  ): boolean;
  addListener(event: 'autoplay_failed', cb: () => void): boolean;
  getCurrentState(): Promise<SdkPlaybackState | null>;
  togglePlay(): Promise<void>;
  resume(): Promise<void>;
  pause(): Promise<void>;
  seek(positionMs: number): Promise<void>;
  setVolume(volume: number): Promise<void>;
  /** Must be called inside a click so browsers that block autoplay allow sound. */
  activateElement?(): Promise<void>;
}

interface SdkPlayerOptions {
  name: string;
  getOAuthToken: (cb: (token: string) => void) => void;
  volume?: number;
}

declare global {
  interface Window {
    Spotify?: { Player: new (options: SdkPlayerOptions) => SdkPlayer };
    onSpotifyWebPlaybackSDKReady?: () => void;
  }
}

/**
 * Why the player might fail to start: Spotify's SDK plays protected (DRM) audio through
 * the browser's Widevine module, which needs a secure address (https, or 127.0.0.1) and
 * must be present and switched on. Used to explain 'initialization_error'.
 */
export async function drmStatus(): Promise<'ok' | 'missing' | 'insecure'> {
  if (!window.isSecureContext) return 'insecure';
  if (typeof navigator.requestMediaKeySystemAccess !== 'function') return 'missing';
  try {
    await navigator.requestMediaKeySystemAccess('com.widevine.alpha', [
      {
        initDataTypes: ['cenc'],
        audioCapabilities: [
          { contentType: 'audio/mp4; codecs="mp4a.40.2"' },
          { contentType: 'audio/webm; codecs="opus"' },
        ],
      },
    ]);
    return 'ok';
  } catch {
    return 'missing';
  }
}

const SDK_URL = 'https://sdk.scdn.co/spotify-player.js';
let loading: Promise<void> | null = null;

/** Load the SDK script once; resolves when window.Spotify is ready. */
export function loadSpotifySdk(): Promise<void> {
  if (window.Spotify) return Promise.resolve();
  loading ??= new Promise<void>((resolve, reject) => {
    window.onSpotifyWebPlaybackSDKReady = () => resolve();
    const script = document.createElement('script');
    script.src = SDK_URL;
    script.async = true;
    script.onerror = () => {
      loading = null;
      reject(new Error('sdk_load_failed'));
    };
    document.head.appendChild(script);
  });
  return loading;
}
