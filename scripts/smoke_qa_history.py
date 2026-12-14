"""答疑历史上下文验证（M6.9）。

不依赖模型服务：对话没有锁定章节时 _retrieve 直接返回空列表，
所以只验证历史组装——顺序、条数上限、过滤掉非对话消息、本轮提问不重复。

用法：./.venv/bin/python scripts/smoke_qa_history.py
"""

import os
import sys
import tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

os.environ["DATA_DIR"] = tempfile.mkdtemp()
os.environ.setdefault("DEV_LOGIN", "true")
os.environ.setdefault("JWT_SECRET", "smoke-test-secret")

from fastapi.testclient import TestClient

from app.db import SessionLocal
from app.main import app
from app.models import Conversation, Message
from app.services import qa
from app.services.embedder import get_embedder
from app.services.retriever import Retriever
from app.services.vectorstore import get_vector_store

client = TestClient(app)
stages: list[tuple[str, bool, str]] = []


def record(stage: str, ok: bool, detail: str) -> None:
    stages.append((stage, ok, detail))
    print(f"{'✓' if ok else '✗'} {stage:<12} {detail}")


def main() -> None:
    client.post("/api/auth/dev-login", params={"login_name": "dev"}).raise_for_status()
    user = client.get("/api/auth/me").json()
    job_type = client.post("/api/job-types", json={"template_key": "backend"}).json()
    stack = client.post(f"/api/job-types/{job_type['id']}/tech-stacks", json={"name": "Go"}).json()
    conversation = client.post(
        "/api/conversations", json={"tech_stack_id": stack["id"], "title": "历史上下文"}
    ).json()
    cid = conversation["id"]

    with SessionLocal() as session:
        session.add_all(
            [
                Message(conversation_id=cid, role="user", kind="text", content="无缓冲 channel 有什么特点？"),
                Message(conversation_id=cid, role="assistant", kind="text", content="无缓冲 channel 的发送会阻塞。"),
                Message(conversation_id=cid, role="assistant", kind="unlock", content="往同步的方向想"),
                Message(conversation_id=cid, role="user", kind="text", content="那 close 之后呢？"),
                Message(conversation_id=cid, role="assistant", kind="text", content="读完剩余数据后收到零值。"),
            ]
        )
        session.commit()

    with SessionLocal() as session:
        target = session.get(Conversation, cid)
        history = qa.recent_history(session, cid)
        messages = qa.qa_messages(
            session,
            target,
            "那它和有缓冲的有什么区别？",
            user["id"],
            Retriever(get_embedder(), get_vector_store()),
        )

    record(
        "条数与过滤",
        len(history) == 4 and all(item["role"] in ("user", "assistant") for item in history),
        f"4 条对话原文，解锁提示未混入（实得 {len(history)} 条）",
    )
    record(
        "时间正序",
        [item["content"] for item in history]
        == [
            "无缓冲 channel 有什么特点？",
            "无缓冲 channel 的发送会阻塞。",
            "那 close 之后呢？",
            "读完剩余数据后收到零值。",
        ],
        "最新一轮在最后，模型按对话顺序读",
    )
    record(
        "缓存前缀不变",
        messages[0]["role"] == "system" and messages[1]["content"].startswith("<document>"),
        "系统提示与资料片段仍在最前，历史插在其后",
    )
    record(
        "任务指令在最后",
        messages[-1]["role"] == "user" and "那它和有缓冲的有什么区别？" in messages[-1]["content"],
        f"共 {len(messages)} 条消息，末条是本轮任务",
    )
    body = [item["content"] for item in messages]
    record(
        "本轮提问不重复",
        sum("那它和有缓冲的有什么区别？" in item for item in body) == 1,
        "本轮提问只在任务指令里出现一次",
    )

    failed = [item for item in stages if not item[1]]
    print(f"\n{len(stages) - len(failed)} / {len(stages)} 步通过")
    if failed:
        raise SystemExit("未通过：" + "、".join(item[0] for item in failed))


if __name__ == "__main__":
    main()
