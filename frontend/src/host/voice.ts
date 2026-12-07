/**
 * The host's voice. Lines are spoken by the back end's local neural voice (/api/voice), one
 * sentence at a time: the next sentence is made while the current one plays, so even a long
 * welcome starts within a second. If the back end has no voice, the browser's own voice reads it.
 *
 * Audio goes through an analyser, so the screen can move with the voice (`level()`).
 */

export type LineKind = 'welcome' | 'steer' | 'filler' | 'dislike' | 'song' | 'checkin' | 'replay';

interface Line {
  text: string;
  kind: LineKind;
  done: () => void;
}

/** Split into sentences (the voice makes each one separately). */
export function sentences(text: string): string[] {
  return (text.match(/[^.!?]+[.!?]+["')\]]*|[^.!?]+$/g) ?? [text]).map((s) => s.trim()).filter(Boolean);
}

const BACKEND_RETRY_MS = 15_000;

const wait = (ms: number) => new Promise<void>((r) => window.setTimeout(r, ms));

/** A decoded line back into WAV bytes (mono, 16-bit), for the <audio> fallback. */
function toWav(buffer: AudioBuffer): ArrayBuffer {
  const data = buffer.getChannelData(0);
  const out = new DataView(new ArrayBuffer(44 + data.length * 2));
  const text = (at: number, s: string) => [...s].forEach((c, i) => out.setUint8(at + i, c.charCodeAt(0)));
  text(0, 'RIFF');
  out.setUint32(4, 36 + data.length * 2, true);
  text(8, 'WAVEfmt ');
  out.setUint32(16, 16, true);
  out.setUint16(20, 1, true);
  out.setUint16(22, 1, true);
  out.setUint32(24, buffer.sampleRate, true);
  out.setUint32(28, buffer.sampleRate * 2, true);
  out.setUint16(32, 2, true);
  out.setUint16(34, 16, true);
  text(36, 'data');
  out.setUint32(40, data.length * 2, true);
  data.forEach((v, i) => out.setInt16(44 + i * 2, Math.max(-1, Math.min(1, v)) * 0x7fff, true));
  return out.buffer;
}

export class HostVoice {
  /** Plays the voice. Made only inside a tap (Safari stays silent otherwise). */
  private ctx: AudioContext | null = null;
  /** Decodes lines ahead of time, before any tap (it never plays anything). */
  private decoder: BaseAudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private samples: Float32Array<ArrayBuffer> | null = null;
  private queue: Line[] = [];
  private playing = false;
  private source: AudioBufferSourceNode | null = null;
  private stopped = false;
  /** After the back end says it has no voice, use the browser's until this time (then try again). */
  private backendOffUntil = 0;
  private wakeListener = false;
  private cache = new Map<string, Promise<AudioBuffer | null>>();
  /** Sentences only requested in advance and not back yet. */
  private aheadOnly = new Set<string>();
  /** The last thing the host said (the voice button repeats it). */
  last: string | null = null;
  /** Called when the host starts and stops talking (a whole queue of lines). */
  onSpeaking: (speaking: boolean) => void = () => {};

  /**
   * Must run inside a tap or click: browsers only let a page make sound after one. Safari is
   * strict: the audio has to be created *and* make a sound during the tap itself, so this plays
   * a tiny silent sound right away.
   */
  unlock(): void {
    if (!this.ctx) {
      this.ctx = new AudioContext();
      this.analyser = this.ctx.createAnalyser();
      this.analyser.fftSize = 512;
      this.analyser.connect(this.ctx.destination);
      this.samples = new Float32Array(this.analyser.fftSize);
    }
    this.wake();
    // The browser can put the audio to sleep again (sound output changed, back end restarted
    // while the page was open...): every later tap or key wakes it up.
    if (!this.wakeListener) {
      this.wakeListener = true;
      window.addEventListener('pointerdown', () => this.wake(), true);
      window.addEventListener('keydown', () => this.wake(), true);
    }
  }

  private wake(): void {
    const ctx = this.ctx;
    if (!ctx) return;
    if (ctx.state !== 'running') void ctx.resume();
    const blip = ctx.createBufferSource();
    blip.buffer = ctx.createBuffer(1, 1, ctx.sampleRate);
    blip.connect(ctx.destination);
    blip.start();
  }

  /** For decoding only: works before any tap, in every browser. */
  private decodingContext(): BaseAudioContext {
    this.decoder ??= new OfflineAudioContext(1, 1, 24_000);
    return this.decoder;
  }

  get unlocked(): boolean {
    return this.ctx?.state === 'running';
  }

  get speaking(): boolean {
    return this.playing;
  }

  /** How loud the voice is right now, 0..1 (for animations). */
  level(): number {
    if (!this.analyser || !this.samples || !this.playing) return 0;
    this.analyser.getFloatTimeDomainData(this.samples);
    let sum = 0;
    for (const v of this.samples) sum += v * v;
    return Math.min(1, Math.sqrt(sum / this.samples.length) * 4);
  }

  /**
   * Say a line after anything already queued. `replace` drops lines that haven't started yet
   * (they're out of date); the line being spoken always finishes. Resolves when it's been said.
   */
  say(text: string, kind: LineKind, { replace = false } = {}): Promise<void> {
    if (replace) {
      for (const l of this.queue) l.done();
      this.queue = [];
    }
    return new Promise((done) => {
      this.queue.push({ text, kind, done });
      void this.run();
    });
  }

  /**
   * Make the audio ahead of time, so the line plays instantly later. `urgent`: it will be needed
   * any second (the welcome); otherwise lines the host is saying now are made first.
   */
  prefetch(text: string, { urgent = false } = {}): void {
    for (const s of sentences(text)) void this.audioFor(s, !urgent);
  }

  /** Stop talking now and forget what was queued. */
  stop(): void {
    this.stopped = true;
    for (const l of this.queue) l.done();
    this.queue = [];
    try {
      this.source?.stop();
    } catch {
      // already stopped
    }
    window.speechSynthesis?.cancel();
  }

  private async run(): Promise<void> {
    if (this.playing) return;
    this.playing = true;
    this.onSpeaking(true);
    while (this.queue.length) {
      const line = this.queue.shift()!;
      this.stopped = false;
      if (line.kind !== 'filler') this.last = line.text;
      await this.speakLine(line.text);
      line.done();
    }
    this.playing = false;
    this.onSpeaking(false);
  }

  private async speakLine(text: string): Promise<void> {
    const parts = sentences(text);
    // Start making the first two sentences right away; each next one while the current plays.
    parts.slice(0, 2).forEach((p) => void this.audioFor(p));
    for (let i = 0; i < parts.length; i++) {
      if (this.stopped) return;
      if (i + 1 < parts.length) void this.audioFor(parts[i + 1]);
      const buffer = await this.audioFor(parts[i]);
      if (this.stopped) return;
      if (buffer) await this.playBuffer(buffer);
      else await this.browserSay(parts.slice(i).join(' '));
      if (!buffer) return;
    }
  }

  private audioFor(sentence: string, ahead = false): Promise<AudioBuffer | null> {
    let p = this.cache.get(sentence);
    if (!p || (!ahead && this.aheadOnly.has(sentence))) {
      // Needed now, but only asked for in advance (low priority): ask again as urgent.
      this.aheadOnly.delete(sentence);
      p = this.fetchAudio(sentence, ahead);
      if (ahead) this.aheadOnly.add(sentence);
      this.cache.set(sentence, p);
      if (this.cache.size > 200) this.cache.delete(this.cache.keys().next().value!);
    }
    return p;
  }

  private async fetchAudio(sentence: string, ahead: boolean): Promise<AudioBuffer | null> {
    if (Date.now() < this.backendOffUntil) return null;
    try {
      // `v`: a fresh address, so copies a browser kept from before (in an older voice) aren't used.
      const res = await fetch(`/api/voice?v=2&text=${encodeURIComponent(sentence)}${ahead ? '&ahead=true' : ''}`);
      this.aheadOnly.delete(sentence);
      if (!res.ok) {
        // 503: no voice installed (or a bad HOST_VOICE name). Try the real voice again in a bit.
        if (res.status === 503) this.backendOffUntil = Date.now() + BACKEND_RETRY_MS;
        console.warn(`VibeFM: the host voice failed (${res.status}); using the browser voice for now`);
        this.cache.delete(sentence);
        return null;
      }
      const data = await res.arrayBuffer();
      return await this.decodingContext().decodeAudioData(data);
    } catch (e) {
      console.warn('VibeFM: the host voice could not be loaded', e);
      this.cache.delete(sentence); // try again next time
      return null;
    }
  }

  private async playBuffer(buffer: AudioBuffer): Promise<void> {
    const ctx = this.ctx;
    if (!ctx) return this.playWithElement(buffer); // no tap yet: shouldn't happen (the intro needs one)
    if (ctx.state !== 'running') {
      // Asleep (see unlock): try to wake it; if the browser refuses, play it another way.
      await Promise.race([ctx.resume(), wait(400)]);
      if ((ctx.state as AudioContextState) !== 'running') {
        console.warn(`VibeFM: host audio is ${ctx.state}; playing the line without the analyser`);
        return this.playWithElement(buffer);
      }
    }
    return new Promise((resolve) => {
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.connect(this.analyser!);
      // Never wait forever on one sentence (if the audio stalls, the radio must carry on).
      const guard = window.setTimeout(finish, (buffer.duration + 1.5) * 1000);
      function finish() {
        window.clearTimeout(guard);
        resolve();
      }
      source.onended = () => {
        if (this.source === source) this.source = null;
        finish();
      };
      this.source = source;
      source.start();
    });
  }

  /** Plain <audio> playback: works whenever the page has had a tap, even if WebAudio is asleep. */
  private playWithElement(buffer: AudioBuffer): Promise<void> {
    const url = URL.createObjectURL(new Blob([toWav(buffer)], { type: 'audio/wav' }));
    const audio = new Audio(url);
    return new Promise((resolve) => {
      const done = () => {
        window.clearTimeout(guard);
        URL.revokeObjectURL(url);
        resolve();
      };
      const guard = window.setTimeout(done, (buffer.duration + 1.5) * 1000);
      audio.onended = done;
      audio.onerror = done;
      audio.play().catch(done);
    });
  }

  /** Fallback: the browser's built-in voice (robotic, but better than silence). */
  private browserSay(text: string): Promise<void> {
    const synth = window.speechSynthesis;
    if (!synth) return Promise.resolve();
    return new Promise((resolve) => {
      const u = new SpeechSynthesisUtterance(text);
      u.rate = 1.02;
      u.onend = () => resolve();
      u.onerror = () => resolve();
      synth.speak(u);
    });
  }
}
