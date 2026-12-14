import json
import re
import time
from collections.abc import Iterator

from openai import OpenAI

from app.config import settings

_client = OpenAI(base_url=settings.llm_base_url, api_key=settings.llm_api_key)
_JSON_BLOCK = re.compile(r"\{.*\}", re.S)


class ModelFormatError(RuntimeError):
    pass


def _stream(messages: list[dict], max_tokens: int, temperature: float = 0.0) -> Iterator[dict]:
    started = time.time()
    usage = {"model": settings.llm_model, "in_tokens": 0, "out_tokens": 0, "elapsed_ms": 0}
    for chunk in _client.chat.completions.create(
        model=settings.llm_model,
        messages=messages,
        max_tokens=max_tokens,
        temperature=temperature,
        stream=True,
        stream_options={"include_usage": True},
    ):
        if chunk.usage is not None:
            usage["in_tokens"] = chunk.usage.prompt_tokens
            usage["out_tokens"] = chunk.usage.completion_tokens
        if chunk.choices:
            delta = chunk.choices[0].delta.content
            if delta:
                yield {"delta": delta}
    usage["elapsed_ms"] = int((time.time() - started) * 1000)
    yield {"usage": usage}


def stream_text(messages: list[dict], max_tokens: int = 600) -> Iterator[dict]:
    yield from _stream(messages, max_tokens)


def stream_json(
    messages: list[dict],
    max_tokens: int = 600,
    retries: int = 2,
    required: tuple[str, ...] = (),
    temperature: float = 0.0,
) -> Iterator[dict]:
    for _ in range(retries + 1):
        parts: list[str] = []
        usage: dict | None = None
        for event in _stream(messages, max_tokens, temperature):
            if "delta" in event:
                parts.append(event["delta"])
            else:
                usage = event["usage"]
            yield event
        match = _JSON_BLOCK.search("".join(parts))
        if match is None:
            continue
        try:
            data = json.loads(match.group(0))
        except json.JSONDecodeError:
            continue
        if all(key in data for key in required):
            yield {"data": data, "usage": usage}
            return
    raise ModelFormatError("模型未返回合法 JSON")
