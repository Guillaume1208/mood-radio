import asyncio
import time
from pathlib import Path

from app.voice import HostVoice


def test_urgent_lines_go_before_lines_made_ahead(tmp_path: Path) -> None:
    host = HostVoice(tmp_path, tmp_path / "cache", "am_test", 1.0)
    done: list[str] = []

    async def fake_make(text: str, path: Path) -> None:
        await asyncio.sleep(0.05)
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(b"wav")
        done.append(text)

    host._make = fake_make  # type: ignore[method-assign]

    async def scenario() -> float:
        ahead = [asyncio.create_task(host.speak(f"ahead {i}", ahead=True)) for i in range(12)]
        await asyncio.sleep(0.01)  # the first one is being made
        started = time.monotonic()
        await host.speak("urgent")
        took = time.monotonic() - started
        await asyncio.gather(*ahead)
        return took

    took = asyncio.run(scenario())
    # The urgent line waits for at most the one being made, not the other eleven.
    assert done.index("urgent") <= 1
    assert took < 0.3
    assert len(done) == 13


def test_voice_blends_are_weighted_mixes() -> None:
    import numpy as np

    from app.voice import voice_style

    class FakeKokoro:
        def get_voice_style(self, name: str) -> np.ndarray:
            return np.full(3, {"a": 1.0, "b": 0.0}[name])

    assert voice_style(FakeKokoro(), "am_echo") == "am_echo"
    assert np.allclose(voice_style(FakeKokoro(), "a:70+b:30"), 0.7)


def test_cyrillic_names_are_read_with_russian_pronunciation() -> None:
    from app.voice import segments

    assert segments("Let's go with Кино. This is Группа крови.") == [
        ("Let's go with", "en-us"),
        ("Кино", "ru"),
        (". This is", "en-us"),
        ("Группа крови", "ru"),
    ]
    assert segments("Here's Glass Harbour, by Nightswimmer.") == [("Here's Glass Harbour, by Nightswimmer.", "en-us")]
    assert segments("Кино") == [("Кино", "ru")]
