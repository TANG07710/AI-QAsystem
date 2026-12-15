"""模型超时重试的确定性验证：用假 client 触发超时/断流，不依赖真实模型服务。
用法：./.venv/bin/python scripts/smoke_llm_retry.py
"""

import sys
from pathlib import Path
from types import SimpleNamespace

import httpx2
from openai import APITimeoutError

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.services import llm

REQUEST = httpx2.Request("POST", "http://127.0.0.1:8080/v1/chat/completions")
stages: list[tuple[str, bool, str]] = []


def record(stage: str, ok: bool, detail: str) -> None:
    stages.append((stage, ok, detail))
    print(f"{'✓' if ok else '✗'} {stage:<12} {detail}")


def delta(text: str):
    return SimpleNamespace(
        usage=None, choices=[SimpleNamespace(delta=SimpleNamespace(content=text))]
    )


def usage(prompt: int, completion: int):
    return SimpleNamespace(
        usage=SimpleNamespace(prompt_tokens=prompt, completion_tokens=completion), choices=[]
    )


def ok(*texts: str):
    def body():
        for text in texts:
            yield delta(text)
        yield usage(11, 7)

    return body


def breaks_after(*texts: str):
    def body():
        for text in texts:
            yield delta(text)
        raise APITimeoutError(request=REQUEST)

    return body


class FakeCompletions:
    def __init__(self, behaviors: list) -> None:
        self.behaviors = list(behaviors)
        self.calls = 0

    def create(self, **_kwargs):
        self.calls += 1
        behavior = self.behaviors.pop(0)
        if behavior == "timeout":

            def raise_timeout():
                raise APITimeoutError(request=REQUEST)
                yield  # noqa: B012 - 让它成为生成器，超时发生在迭代时

            return raise_timeout()
        return behavior()


def setup(behaviors: list) -> FakeCompletions:
    fake = FakeCompletions(behaviors)
    llm._client = SimpleNamespace(chat=SimpleNamespace(completions=fake))
    llm.RETRY_DELAY_SECONDS = 0
    return fake


def collect(messages: list[dict]) -> tuple[str, dict]:
    text = ""
    final: dict = {}
    for event in llm.stream_text(messages, max_tokens=64):
        if "delta" in event:
            text += event["delta"]
        else:
            final = event["usage"]
    return text, final


def main() -> None:
    print("模型超时重试验证\n")

    fake = setup(["timeout", "timeout", ok("你", "好")])
    text, used = collect([{"role": "user", "content": "hi"}])
    record(
        "超时后重试",
        fake.calls == 3 and text == "你好" and used["in_tokens"] == 11,
        f"前两次超时，第 {fake.calls} 次成功，输出「{text}」，用量 {used['in_tokens']}/{used['out_tokens']}",
    )

    fake = setup(["timeout", "timeout", "timeout"])
    try:
        collect([{"role": "user", "content": "hi"}])
        outcome = "未抛错"
    except llm.ModelUnavailableError as exc:
        outcome = str(exc)
    record(
        "重试耗尽",
        fake.calls == 3 and "没有响应" in outcome,
        f"共请求 {fake.calls} 次后报错「{outcome}」",
    )

    fake = setup([breaks_after("半句")])
    got = ""
    caught = ""
    try:
        for event in llm.stream_text([{"role": "user", "content": "hi"}], max_tokens=64):
            got += event.get("delta", "")
    except llm.ModelUnavailableError as exc:
        caught = str(exc)
    record(
        "断流不重试",
        fake.calls == 1 and got == "半句" and "没有响应" in caught,
        f"已输出「{got}」后断流，只请求 {fake.calls} 次，报错「{caught}」",
    )

    fake = setup([ok('{"stem": "题面", "points": ["点一"]}')])
    data = None
    for event in llm.stream_json([{"role": "user", "content": "hi"}], required=("stem", "points")):
        if "data" in event:
            data = event["data"]
    record(
        "JSON 正常路径",
        data is not None and data["stem"] == "题面",
        f"解析出 {data}",
    )

    failed = [item for item in stages if not item[1]]
    print(f"\n{len(stages) - len(failed)} / {len(stages)} 步通过")
    if failed:
        raise SystemExit("未通过：" + "、".join(item[0] for item in failed))


if __name__ == "__main__":
    main()
