/**
 * What the host says. Smooth, casual, a bit of swagger: a laid-back radio host who knows your music.
 * Several versions of each line so it doesn't repeat itself; edit freely.
 *
 * Spoken text only (never shown on screen). Write "Vibe FM" with a space so the voice says it right.
 */
import type { Track } from '../types';

const pick = <T,>(options: readonly T[]): T => options[Math.floor(Math.random() * options.length)];

/** Song and artist names, read naturally ("Glass Harbour (Remastered 2011)" -> "Glass Harbour"). */
function spoken(name: string): string {
  return name
    .replace(/\s*[([][^)\]]*(remaster|version|edit|mix|live|feat|mono|stereo|deluxe)[^)\]]*[)\]]/gi, '')
    .replace(/\s+-\s+.*(remaster|version|edit|live|mono|stereo).*$/i, '')
    .trim();
}

// --- The welcome -----------------------------------------------------------------------------

export const WELCOME_FULL =
  "What's good, welcome to Vibe FM. I'm your host, and I've been going through your music. " +
  "So here's the deal. I pick the songs. If you hear one you love, hit thumbs up I'll keep that energy going. " +
  "If you're not feeling it, hit thumbs down I'll take us somewhere else. " +
  'Want to steer? Swipe up for the radio panel. The station knob sets the playlist I start from. ' +
  'The discovery knob decides how far I drift from it. And you can tell me what mood you\'re in. ' +
  "Set it up how you like, hit Request, and I'll handle the rest. " +
  "Alright. Sit back, relax, Let's ride.";

export const WELCOME_BASELINE =
  "What's good, and welcome to Vibe FM. I'm your host, and I've been going through your music. " +
  "So here's the deal. I pick the songs, you just vibe. Not feeling one? Skip it, no hard feelings. " +
  "Alright. Sit back, relax, Let's ride.";

// --- Reacting to the controls ------------------------------------------------------------------

export function stationLine(station: string): string {
  return pick([
    `Alright, sliding over to ${station}.`,
    `${station}. Good choice.`,
    `We're heading to ${station} now.`,
    `${station}, you got it. Let me find something good in there.`,
  ]);
}

const DISCOVERY_LINES: readonly (readonly string[])[] = [
  ["Keeping it close to home. Songs you know by heart.", 'All the classics. I see you.'],
  ['Mostly your favorites, with a little something new along the way.', "Staying in your lane, mostly. That's cool."],
  ['Half and half. Some old favorites, some fresh finds.', 'A little of everything. Nice.'],
  ["Alright, let's go exploring a bit. Mostly new stuff from here.", "Feeling adventurous? I like that."],
  ["Taking you somewhere you haven't been yet.", 'All new music. Trust me on this one.'],
];

export function discoveryLine(step: number): string {
  return pick(DISCOVERY_LINES[Math.max(0, Math.min(4, step))]);
}

const NO_MOOD = ["No mood? That's cool. Anything goes.", 'Wide open now. Let me surprise you.'] as const;

export function moodLine(moods: string[]): string {
  if (moods.length === 0) return pick(NO_MOOD);
  if (moods.length === 1) {
    const m = moods[0].toLowerCase();
    if (m === 'neutral') return pick(["Somewhere in the middle. I've got you.", 'Keeping it easy. Got it.']);
    return pick([`Feeling ${m}? I've got just the thing.`, `${moods[0]}. Say less.`, `A ${m} kind of mood. I can work with that.`]);
  }
  const a = moods[0].toLowerCase();
  const b = moods[1].toLowerCase();
  return pick([
    `A little ${a}, a little ${b}. I can work with that.`,
    `${moods[0]} and ${b}, at the same time? Love that. Let me see what I can find.`,
  ]);
}

export const FILLERS = [
  'Hang tight, lining up the next one.',
  'Give me a second. I want this next one to be right.',
  "Bear with me, I've got something in mind.",
] as const;

export function fillerLine(): string {
  return pick(FILLERS);
}

export const DISLIKES = [
  "Not that one? Say no more. Let's switch it up.",
  'Fair enough. Taking us somewhere else.',
  "Not your vibe? No worries. Let's try something different.",
] as const;

export function dislikeLine(): string {
  return pick(DISLIKES);
}

// --- Songs ---------------------------------------------------------------------------------------

export function songLine(track: Track): string {
  const t = spoken(track.title);
  const a = spoken(track.artist);
  return pick([
    `Here's ${t}, by ${a}.`,
    `This one's ${a}, with ${t}.`,
    `Let's go with ${a}. This is ${t}.`,
    `Coming up, ${t}, from ${a}.`,
  ]);
}

const DISCOVERY_SHORT = [
  'sticking to songs you know',
  'mostly your favorites',
  'mixing old and new',
  'mostly new stuff',
  'all new discoveries',
] as const;

/** Every few songs: where we are and where we're going (feedforward). */
export function checkinLine(
  track: Track,
  ctx: { condition: 'full' | 'baseline'; station: string; discovery: number; moods: string[] },
): string {
  const t = spoken(track.title);
  const a = spoken(track.artist);
  if (ctx.condition === 'baseline') {
    return pick([
      `You're locked in to Vibe FM. Next up, ${t}, by ${a}.`,
      `Still here, still picking. This one's ${a}.`,
    ]);
  }
  const disc = DISCOVERY_SHORT[Math.max(0, Math.min(4, ctx.discovery))];
  const mood = ctx.moods.length ? `, keeping it ${ctx.moods.map((m) => m.toLowerCase()).join(' and ')}` : '';
  return pick([
    `You're locked in to Vibe FM. We're on ${ctx.station}, ${disc}${mood}. Up next, ${t}, by ${a}.`,
    `Quick check-in. Still riding through ${ctx.station}, ${disc}. Here's ${a}. Thumbs up if it hits.`,
    `Vibe FM, still with you. ${ctx.station}, ${disc}${mood}. This is ${t}.`,
  ]);
}

/** Lines that never change: made ahead of time so they play instantly. */
export const FIXED_LINES: readonly string[] = [
  ...FILLERS,
  ...DISLIKES,
  ...DISCOVERY_LINES.flat(),
  ...NO_MOOD,
];
