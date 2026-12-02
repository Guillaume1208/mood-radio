"""The Ollama client: request shape, errors, and foreground-before-background ordering."""

import asyncio
import json

import httpx
import pytest

from app.ollama import Ollama, OllamaError

SCHEMA = {"type": "object", "properties": {"x": {"type": "integer"}}, "required": ["x"]}


def client(handler, model: str = "gemma3:4b") -> Ollama:
    return Ollama(model, httpx.AsyncClient(transport=httpx.MockTransport(handler)))


def ok(content: str) -> httpx.Response:
    return httpx.Response(200, json={"message": {"role": "assistant", "content": content}, "eval_count": 3})


def test_sends_schema_and_options_and_parses_the_answer() -> None:
    seen = {}

    def handler(request: httpx.Request) -> httpx.Response:
        seen.update(json.loads(request.content))
        return ok('{"x": 7}')

    answer = asyncio.run(client(handler).chat_json("sys", "user", SCHEMA, temperature=0.2, foreground=True))
    assert answer == {"x": 7}
    assert seen["format"] == SCHEMA and seen["stream"] is False and seen["options"]["temperature"] == 0.2
    assert seen["messages"][0] == {"role": "system", "content": "sys"}
    assert "think" not in seen  # gemma doesn't think


def test_thinking_models_get_think_false() -> None:
    seen = {}

    def handler(request: httpx.Request) -> httpx.Response:
        seen.update(json.loads(request.content))
        return ok('{"x": 1}')

    asyncio.run(client(handler, "qwen3:4b").chat_json("s", "u", SCHEMA, temperature=0, foreground=True))
    assert seen["think"] is False


@pytest.mark.parametrize(
    "response, message",
    [
        (httpx.Response(404, json={"error": "model not found"}), "ollama pull"),
        (httpx.Response(500, text="boom"), "Ollama error 500"),
        (ok("not json"), "valid JSON"),
        (ok("[1, 2]"), "JSON object"),
    ],
)
def test_errors_become_ollama_errors(response: httpx.Response, message: str) -> None:
    with pytest.raises(OllamaError, match=message):
        asyncio.run(client(lambda r: response).chat_json("s", "u", SCHEMA, temperature=0, foreground=True))


def test_not_running() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        raise httpx.ConnectError("refused")

    llm = client(handler)
    with pytest.raises(OllamaError, match="isn't running"):
        asyncio.run(llm.chat_json("s", "u", SCHEMA, temperature=0, foreground=True))
    assert asyncio.run(llm.status()) == {"ollama_running": False, "model": "gemma3:4b", "model_installed": False}


def test_status_finds_the_model() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, json={"models": [{"name": "gemma3:4b"}, {"name": "llama3.2:latest"}]})

    assert asyncio.run(client(handler).status())["model_installed"] is True
    assert asyncio.run(client(handler, "llama3.2").status())["model_installed"] is True
    assert asyncio.run(client(handler, "qwen3:4b").status())["model_installed"] is False


def test_waiting_listener_goes_before_background_labelling() -> None:
    order: list[str] = []

    async def go() -> None:
        release = asyncio.Event()

        async def handler(request: httpx.Request) -> httpx.Response:
            tag = json.loads(request.content)["messages"][1]["content"]
            order.append(tag)
            if tag == "first":
                await release.wait()
            return ok('{"x": 1}')

        llm = Ollama("m", httpx.AsyncClient(transport=httpx.MockTransport(handler)))
        first = asyncio.create_task(llm.chat_json("s", "first", SCHEMA, temperature=0, foreground=False))
        await asyncio.sleep(0.05)
        background = asyncio.create_task(llm.chat_json("s", "background", SCHEMA, temperature=0, foreground=False))
        await asyncio.sleep(0.05)
        foreground = asyncio.create_task(llm.chat_json("s", "foreground", SCHEMA, temperature=0, foreground=True))
        await asyncio.sleep(0.05)
        release.set()
        await asyncio.gather(first, background, foreground)

    asyncio.run(go())
    assert order == ["first", "foreground", "background"]
