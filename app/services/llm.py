import json
import re
import time
from collections.abc import Iterator

import httpx
from openai import APIConnectionError, APIStatusError, APITimeoutError, OpenAI

from app.config import settings

# 上游抖动或卡住：一次请求 60 秒没吐新 token 就判定超时，重试两次。
# SDK 的 timeout 只认数字/元组/它自己 vendored 的 httpx2.Timeout，这里用 (connect, read, write, pool)。
STREAM_READ_TIMEOUT_SECONDS = 60
TIMEOUT_RETRIES = 2
RETRY_DELAY_SECONDS = 1.0
RETRY_STATUS_CODES = {429, 500, 502, 503, 504}

# 不读 HTTP(S)_PROXY 环境变量：可能指向本机 MITM 代理，其证书不在 certifi 里会握手失败。
_http_client = httpx.Client(
    trust_env=False,
    timeout=httpx.Timeout(STREAM_READ_TIMEOUT_SECONDS, connect=5.0, write=10.0, pool=5.0),
)
_client = OpenAI(
    base_url=settings.llm_base_url,
    api_key=settings.llm_api_key or "unset",
    timeout=(5.0, STREAM_READ_TIMEOUT_SECONDS, 10.0, 5.0),
    max_retries=0,
    http_client=_http_client,
)
_JSON_BLOCK = re.compile(r"\{.*\}", re.S)


class ModelFormatError(RuntimeError):
    pass


class ModelUnavailableError(RuntimeError):
    """模型服务超时、连不上或返回错误，重试后仍失败。"""


def _status_message(exc: APIStatusError) -> str:
    if exc.status_code == 401:
        return "云端模型密钥无效，请检查 LLM_API_KEY"
    if exc.status_code == 402:
        return "云端模型账户余额不足"
    if exc.status_code == 429:
        return "云端模型请求过于频繁，请稍后再试"
    return f"云端模型返回错误（{exc.status_code}）"


def _stream(messages: list[dict], max_tokens: int, temperature: float = 0.0) -> Iterator[dict]:
    if not settings.llm_api_key:
        raise ModelUnavailableError("未配置 LLM_API_KEY")
    started = time.time()
    usage = {"model": settings.llm_model, "in_tokens": 0, "out_tokens": 0, "elapsed_ms": 0}
    for attempt in range(TIMEOUT_RETRIES + 1):
        emitted = False
        try:
            for chunk in _client.chat.completions.create(
                model=settings.llm_model,
                messages=messages,
                max_tokens=max_tokens,
                temperature=temperature,
                stream=True,
                stream_options={"include_usage": True},
                # DeepSeek 默认开启思考模式，会先产出 reasoning_content 且忽略 temperature，这里强制关闭。
                extra_body={"thinking": {"type": "disabled"}},
            ):
                if chunk.usage is not None:
                    usage["in_tokens"] = chunk.usage.prompt_tokens
                    usage["out_tokens"] = chunk.usage.completion_tokens
                if chunk.choices:
                    delta = chunk.choices[0].delta.content
                    if delta:
                        emitted = True
                        yield {"delta": delta}
        except (APITimeoutError, APIConnectionError) as exc:
            # 已经吐给用户的片段收不回来，重试会重复输出，只能直接失败。
            if emitted or attempt == TIMEOUT_RETRIES:
                raise ModelUnavailableError("模型服务没有响应") from exc
            time.sleep(RETRY_DELAY_SECONDS)
            continue
        except APIStatusError as exc:
            if exc.status_code in RETRY_STATUS_CODES and not emitted and attempt < TIMEOUT_RETRIES:
                time.sleep(RETRY_DELAY_SECONDS)
                continue
            raise ModelUnavailableError(_status_message(exc)) from exc
        break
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
