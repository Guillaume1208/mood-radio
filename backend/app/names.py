"""Matching song names across sources (Spotify vs. what a model remembers)."""

import re
import unicodedata
from collections import Counter
from difflib import SequenceMatcher

from .pool import TrackOut

# Near-identical spellings only ("Dont Stop Me Now" ~ "Don't Stop Me Now"), never "Song 1" ~ "Song 12".
MATCH_THRESHOLD = 0.9


def norm(text: str) -> str:
    """Lowercase, no accents, no "(Remastered 2011)", "- Live", "feat. X", punctuation or leading "the".
    Works for every alphabet ("Группа крови" -> "группа крови")."""
    text = unicodedata.normalize("NFKD", text)
    text = "".join(c for c in text if not unicodedata.combining(c)).lower()
    text = re.sub(r"[\(\[].*?[\)\]]", " ", text)
    text = re.sub(r"\s+[-–—]\s+.*$", " ", text)  # "- Remastered", "— Artist" (models copy our list format)
    text = re.sub(r"\b(feat|ft|featuring)\b\.?.*$", " ", text)
    # Letters and digits of any alphabet (Cyrillic, Greek, Japanese...), not just a-z: otherwise
    # every non-Latin name came out empty and all such songs looked like the same song.
    text = re.sub(r"[\W_]+", " ", text)
    return re.sub(r"^the ", "", " ".join(text.split()))


def similar_text(a: str, b: str) -> bool:
    a, b = norm(a), norm(b)
    if not a or not b:
        return False
    if a == b:
        return True
    same_numbers = re.findall(r"\d+", a) == re.findall(r"\d+", b)
    return same_numbers and SequenceMatcher(None, a, b).ratio() >= MATCH_THRESHOLD


def artist_names(artist: str) -> list[str]:
    return [n for n in re.split(r",|&|;| x |/", artist) if n.strip()] or [artist]


def same_song(title: str, artist: str, track: TrackOut) -> bool:
    if not similar_text(title, track.title):
        return False
    return any(similar_text(artist, n) for n in artist_names(track.artist))


def same_artist(artist: str, track: TrackOut) -> bool:
    return any(similar_text(artist, n) for n in artist_names(track.artist))


def song_key(title: str, artist: str) -> str:
    return f"{norm(title)}|{norm(artist)}"


def clean_title(title: str, artist: str) -> str:
    """Drop an artist the model appended to the title ("Mad World — Gary Jules")."""
    parts = re.split(r"\s+[-–—]\s+", title.strip(), maxsplit=1)
    if len(parts) == 2 and similar_text(parts[1], artist):
        return parts[0].strip()
    return title.strip()


def script_of(text: str) -> str:
    """The alphabet most letters are in: "LATIN", "CYRILLIC", "GREEK", "HANGUL", "CJK"..., or "" if none."""
    scripts = Counter(
        unicodedata.name(c, "?").split(" ")[0] for c in text if c.isalpha()
    )
    return scripts.most_common(1)[0][0] if scripts else ""
