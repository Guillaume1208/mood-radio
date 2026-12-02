"""Mood math: song labels (mood words + genres) -> a point on the mood grid, and how well a
song fits a target.

The grid is Russell's circumplex, as on the front end: valence -1 (unpleasant) .. 1 (pleasant),
arousal -1 (calm) .. 1 (energetic). TAG_MOODS places mood words and genres on it. Values are
hand-set estimates (mood words from their meaning, genres from their typical sound); tune freely.
The local model labels songs using only MOOD_VOCAB and GENRE_VOCAB, so every label it gives
has a place on the grid.
"""

import math
import re
from dataclasses import dataclass

# fmt: off
TAG_MOODS: dict[str, tuple[float, float]] = {
    # --- Mood words ---
    "happy": (0.8, 0.4), "happiness": (0.8, 0.4), "joyful": (0.85, 0.5), "cheerful": (0.8, 0.4),
    "feel good": (0.8, 0.4), "feelgood": (0.8, 0.4), "good vibes": (0.75, 0.3), "fun": (0.7, 0.6),
    "upbeat": (0.7, 0.6), "uplifting": (0.75, 0.4), "positive": (0.7, 0.3), "optimistic": (0.7, 0.3),
    "sunny": (0.7, 0.3), "summer": (0.6, 0.4), "party": (0.6, 0.8), "dance": (0.5, 0.7),
    "danceable": (0.5, 0.7), "energetic": (0.3, 0.85), "energy": (0.3, 0.8), "exciting": (0.5, 0.8),
    "euphoric": (0.8, 0.8), "hype": (0.3, 0.9), "workout": (0.3, 0.85), "gym": (0.3, 0.85),
    "driving": (0.3, 0.6), "anthem": (0.5, 0.6), "epic": (0.3, 0.7), "powerful": (0.2, 0.7),
    "intense": (-0.2, 0.8), "aggressive": (-0.6, 0.9), "angry": (-0.8, 0.8), "rage": (-0.8, 0.9),
    "hate": (-0.8, 0.7), "dark": (-0.5, 0.1), "sinister": (-0.7, 0.3), "creepy": (-0.7, 0.1),
    "tense": (-0.6, 0.4), "anxious": (-0.6, 0.4), "nervous": (-0.5, 0.4), "heavy": (-0.3, 0.8),
    "brutal": (-0.6, 0.9), "noise": (-0.4, 0.8), "sad": (-0.75, -0.4), "sadness": (-0.75, -0.4),
    "sad songs": (-0.75, -0.4), "depressing": (-0.85, -0.5), "depressive": (-0.85, -0.5),
    "melancholy": (-0.55, -0.45), "melancholic": (-0.55, -0.45), "sorrow": (-0.75, -0.4),
    "heartbreak": (-0.7, -0.2), "breakup": (-0.6, -0.1), "lonely": (-0.7, -0.4),
    "loneliness": (-0.7, -0.4), "crying": (-0.7, -0.3), "emotional": (-0.3, -0.1),
    "bittersweet": (-0.1, -0.3), "nostalgic": (0.1, -0.3), "nostalgia": (0.1, -0.3),
    "sentimental": (0.1, -0.3), "haunting": (-0.4, -0.3), "moody": (-0.3, -0.2),
    "introspective": (-0.1, -0.5), "contemplative": (0.0, -0.6), "calm": (0.3, -0.8),
    "calming": (0.35, -0.8), "peaceful": (0.5, -0.8), "relaxing": (0.5, -0.7), "relax": (0.5, -0.7),
    "relaxed": (0.55, -0.65), "chill": (0.45, -0.6), "chillout": (0.45, -0.6), "chill out": (0.45, -0.6),
    "chilled": (0.45, -0.6), "mellow": (0.4, -0.6), "soft": (0.35, -0.6), "gentle": (0.4, -0.65),
    "soothing": (0.5, -0.75), "sleep": (0.2, -0.95), "sleepy": (0.2, -0.9), "meditation": (0.3, -0.9),
    "dreamy": (0.35, -0.55), "atmospheric": (0.05, -0.5), "ethereal": (0.2, -0.6),
    "beautiful": (0.6, -0.3), "romantic": (0.6, -0.2), "love": (0.6, 0.0), "love songs": (0.55, -0.1),
    "sexy": (0.5, 0.2), "sensual": (0.5, -0.1), "groovy": (0.6, 0.5), "catchy": (0.6, 0.4),
    "quirky": (0.5, 0.3),
    # --- Genres (typical sound) ---
    "pop": (0.5, 0.4), "dance pop": (0.6, 0.7), "synthpop": (0.4, 0.5), "synth pop": (0.4, 0.5),
    "electropop": (0.5, 0.6), "k pop": (0.6, 0.6), "kpop": (0.6, 0.6), "indie pop": (0.4, 0.2),
    "indie": (0.2, 0.2), "indie rock": (0.2, 0.5), "alternative": (0.0, 0.4),
    "alternative rock": (0.0, 0.55), "rock": (0.2, 0.6), "classic rock": (0.3, 0.55),
    "hard rock": (0.1, 0.8), "punk": (0.0, 0.85), "punk rock": (0.0, 0.85), "pop punk": (0.4, 0.8),
    "post punk": (-0.3, 0.5), "emo": (-0.6, 0.5), "grunge": (-0.4, 0.6), "metal": (-0.3, 0.9),
    "heavy metal": (-0.2, 0.9), "death metal": (-0.6, 0.95), "black metal": (-0.7, 0.9),
    "metalcore": (-0.4, 0.9), "hardcore": (-0.4, 0.9), "industrial": (-0.4, 0.7),
    "electronic": (0.2, 0.5), "electronica": (0.2, 0.4), "edm": (0.5, 0.85), "house": (0.5, 0.75),
    "deep house": (0.4, 0.4), "techno": (0.1, 0.8), "trance": (0.4, 0.75),
    "drum and bass": (0.2, 0.9), "dnb": (0.2, 0.9), "dubstep": (-0.1, 0.85), "disco": (0.7, 0.7),
    "funk": (0.6, 0.6), "soul": (0.4, 0.0), "r&b": (0.35, 0.05), "rnb": (0.35, 0.05),
    "neo soul": (0.4, -0.2), "hip hop": (0.1, 0.5), "hiphop": (0.1, 0.5), "rap": (0.0, 0.6),
    "trap": (-0.1, 0.65), "jazz": (0.3, -0.3), "smooth jazz": (0.45, -0.55), "blues": (-0.2, -0.2),
    "country": (0.35, 0.1), "folk": (0.2, -0.4), "indie folk": (0.15, -0.45), "acoustic": (0.3, -0.5),
    "singer songwriter": (0.1, -0.4), "classical": (0.2, -0.45), "piano": (0.2, -0.6),
    "ambient": (0.15, -0.8), "lo fi": (0.3, -0.65), "lofi": (0.3, -0.65), "downtempo": (0.2, -0.55),
    "trip hop": (-0.1, -0.4), "shoegaze": (0.0, -0.1), "dream pop": (0.3, -0.4),
    "post rock": (0.0, -0.1), "reggae": (0.6, 0.0), "ska": (0.6, 0.7), "latin": (0.6, 0.6),
    "reggaeton": (0.5, 0.7), "afrobeat": (0.6, 0.6), "afrobeats": (0.6, 0.6),
    "bossa nova": (0.5, -0.4), "soundtrack": (0.1, 0.0), "gospel": (0.6, 0.2), "christmas": (0.7, 0.2),
}
# fmt: on

# The 8 words printed on the front end's mood grid sit exactly where the grid shows them
# (0° = pleasant, anticlockwise), so choosing "Happy" on the grid favours songs labelled "happy".
GRID_RADIUS = 0.85
_diag = round(GRID_RADIUS / 2**0.5, 2)
TAG_MOODS.update({
    "happy": (GRID_RADIUS, 0.0),
    "exciting": (_diag, _diag), "excited": (_diag, _diag),
    "energetic": (0.0, GRID_RADIUS), "energy": (0.0, GRID_RADIUS),
    "angry": (-_diag, _diag),
    "tense": (-GRID_RADIUS, 0.0),
    "sad": (-_diag, -_diag), "sadness": (-_diag, -_diag),
    "calm": (0.0, -GRID_RADIUS),
    "relaxing": (_diag, -_diag), "relaxed": (_diag, -_diag), "relax": (_diag, -_diag),
})

# The words the model may use to label a song (all have a place in TAG_MOODS).
MOOD_VOCAB = (
    "happy", "joyful", "upbeat", "feel good", "fun", "party", "euphoric", "energetic", "exciting",
    "epic", "powerful", "intense", "aggressive", "angry", "dark", "tense", "anxious", "sad",
    "melancholy", "heartbreak", "lonely", "bittersweet", "nostalgic", "emotional", "calm",
    "peaceful", "relaxing", "chill", "mellow", "soft", "dreamy", "atmospheric", "romantic",
    "sensual", "uplifting", "groovy",
)
GENRE_VOCAB = (
    "pop", "dance pop", "synthpop", "indie pop", "indie", "indie rock", "alternative", "rock",
    "classic rock", "hard rock", "punk", "pop punk", "emo", "grunge", "metal", "electronic", "edm",
    "house", "techno", "drum and bass", "dubstep", "ambient", "lo fi", "downtempo", "trip hop",
    "dream pop", "hip hop", "rap", "trap", "r&b", "soul", "funk", "disco", "jazz", "blues", "country",
    "folk", "acoustic", "singer songwriter", "classical", "piano", "latin", "reggaeton", "reggae",
    "afrobeats", "k pop", "soundtrack", "gospel",
)
# Mood words describe a target point to the model ("melancholy, sad").
MOOD_WORDS = MOOD_VOCAB

TOP_TAGS_USED = 15
# Tag count needed for full confidence (Last.fm counts are 0..100 per tag).
FULL_CONFIDENCE = 150.0
FIT_WIDTH = 0.45
UNKNOWN_FIT = 0.25


@dataclass(frozen=True)
class MoodEstimate:
    valence: float
    arousal: float
    confidence: float  # 0..1: how much tag evidence there is


def normalize_tag(name: str) -> str:
    text = re.sub(r"[-_/.]+", " ", name.lower().strip())
    return " ".join(text.split())


def estimate_mood(weighted_tags: dict[str, float]) -> MoodEstimate | None:
    """Weighted average of the known tags' grid positions; None if no tag is known."""
    total = valence = arousal = 0.0
    top = sorted(weighted_tags.items(), key=lambda kv: kv[1], reverse=True)[:TOP_TAGS_USED]
    for name, weight in top:
        position = TAG_MOODS.get(normalize_tag(name))
        if position and weight > 0:
            valence += position[0] * weight
            arousal += position[1] * weight
            total += weight
    if total == 0:
        return None
    return MoodEstimate(valence / total, arousal / total, min(1.0, total / FULL_CONFIDENCE))


def mood_fit(estimate: MoodEstimate | None, target: tuple[float, float]) -> float:
    """1 = right on the target point, ~0 = far away. Songs with little tag evidence get a middling score."""
    if estimate is None:
        return UNKNOWN_FIT
    distance_sq = (estimate.valence - target[0]) ** 2 + (estimate.arousal - target[1]) ** 2
    fit = math.exp(-distance_sq / (2 * FIT_WIDTH**2))
    return estimate.confidence * fit + (1 - estimate.confidence) * UNKNOWN_FIT


def tag_similarity(a: dict[str, float], b: dict[str, float]) -> float:
    """Cosine similarity of two tag profiles (0..1)."""
    if not a or not b:
        return 0.0
    keys = set(a) & set(b)
    dot = sum(a[k] * b[k] for k in keys)
    norm = math.sqrt(sum(v * v for v in a.values())) * math.sqrt(sum(v * v for v in b.values()))
    return dot / norm if norm else 0.0


def nearest_mood_words(target: tuple[float, float], n: int = 2) -> list[str]:
    def distance(word: str) -> float:
        v, a = TAG_MOODS[word]
        return (v - target[0]) ** 2 + (a - target[1]) ** 2

    return sorted(MOOD_WORDS, key=distance)[:n]
