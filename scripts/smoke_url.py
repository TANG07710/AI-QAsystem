"""校验网页链接抓取：正常抓取、标题回填、来源域名、各类失败原因、频率限制。

用法：./.venv/bin/python scripts/smoke_url.py
需要能访问公网；抓取失败的原因会直接决定用户看到什么提示，所以逐条断言。
"""

import os
import sys
import tempfile
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

work_dir = tempfile.mkdtemp()
os.environ["DATA_DIR"] = work_dir
os.environ.setdefault("HF_ENDPOINT", "https://hf-mirror.com")
os.environ.setdefault("DEV_LOGIN", "true")
os.environ.setdefault("JWT_SECRET", "smoke-test-secret")

from fastapi.testclient import TestClient

from app.main import app

client = TestClient(app)
client.post("/api/auth/dev-login", params={"login_name": "dev"}).raise_for_status()

GOOD_URL = "https://www.runoob.com/go/go-tutorial.html"
NOT_FOUND_URL = "https://www.runoob.com/go/nonexistent-page-xyz.html"
PDF_URL = "https://www.w3.org/WAI/ER/tests/xhtml/testfiles/resources/pdf/dummy.pdf"
OTHER_URL = "https://www.runoob.com/wp-content/themes/runoob/style.css"


def wait_material(material_id: int) -> dict:
    for _ in range(240):
        state = client.get(f"/api/materials/{material_id}").json()
        if state["status"] in ("awaiting_confirm", "failed"):
            return state
        time.sleep(0.5)
    raise RuntimeError(f"等待超时：{state}")


def main() -> None:
    stack = client.post("/api/tech-stacks", json={"name": "Go"}).json()
    stack_id = stack["id"]

    material = client.post(
        f"/api/tech-stacks/{stack_id}/materials/url", json={"url": GOOD_URL}
    ).json()
    state = wait_material(material["id"])
    analysis = state.get("analysis") or {}
    print(f"[正常抓取] 状态 {state['status']}")
    print(f"  标题：{state['title']}")
    print(f"  来源：{analysis.get('hostname')}｜最终 URL {analysis.get('source_url')}")
    print(
        f"  {analysis.get('char_count')} 字符 / {analysis.get('block_count')} 段 / "
        f"目录 {analysis.get('toc_count')} 项 / {analysis.get('token_count')} token"
    )
    for warning in analysis.get("warnings", []):
        print(f"  ⚠ {warning}")
    assert state["status"] == "awaiting_confirm", state
    assert state["title"] != GOOD_URL, "标题应回填为页面标题"
    assert analysis.get("hostname") == "www.runoob.com", analysis.get("hostname")
    assert any("目录页" in warning for warning in analysis.get("warnings", [])), (
        "菜鸟教程这一页是目录页，应提示正文太少"
    )

    chapters = client.get(f"/api/materials/{material['id']}/chapters").json()
    print(f"  章节 {len(chapters)} 个：{[item['title'] for item in chapters]}")
    assert len(chapters) == 1, "一份资料只应生成一个知识点章节"

    client.post(f"/api/materials/{material['id']}/index").raise_for_status()
    for _ in range(240):
        state = client.get(f"/api/materials/{material['id']}").json()
        if state["status"] in ("ready", "failed"):
            break
        time.sleep(0.5)
    print(f"  建立索引 → {state['status']}")
    assert state["status"] == "ready", state
    hits = client.get(
        f"/api/tech-stacks/{stack_id}/search", params={"q": "Go 变量声明"}
    ).json()
    print(f"  检索命中 {len(hits)} 条，首条：{hits[0]['text'][:40] if hits else '无'}…")
    assert hits, "抓取的资料应可检索"

    print("\n[正文充足的页面]")
    rich = client.post(
        f"/api/tech-stacks/{stack_id}/materials/url",
        json={"url": "https://go.dev/doc/effective_go"},
    ).json()
    rich_state = wait_material(rich["id"])
    rich_analysis = rich_state.get("analysis") or {}
    print(f"  标题：{rich_state['title']}｜状态 {rich_state['status']}")
    print(
        f"  {rich_analysis.get('char_count')} 字符 / {rich_analysis.get('block_count')} 段 / "
        f"目录 {rich_analysis.get('toc_count')} 项"
    )
    for warning in rich_analysis.get("warnings", []):
        print(f"  ⚠ {warning}")
    assert rich_state["status"] == "awaiting_confirm", rich_state
    assert not any("目录页" in warning for warning in rich_analysis.get("warnings", [])), (
        "正文充足的页面不应报目录页"
    )

    print("\n[PDF 链接]")
    pdf = client.post(
        f"/api/tech-stacks/{stack_id}/materials/url", json={"url": PDF_URL}
    ).json()
    pdf_state = wait_material(pdf["id"])
    pdf_analysis = pdf_state.get("analysis") or {}
    print(f"  状态 {pdf_state['status']}｜标题 {pdf_state['title']}")
    print(
        f"  {pdf_analysis.get('char_count')} 字符 / {pdf_analysis.get('block_count')} 段 / "
        f"{pdf_analysis.get('page_count')} 页"
    )
    for warning in pdf_analysis.get("warnings", []):
        print(f"  ⚠ {warning}")
    assert pdf_state["status"] != "failed" or "不是网页" not in (pdf_state["error"] or ""), (
        f"PDF 链接应能抓取：{pdf_state['error']}"
    )

    print("\n[失败原因]")
    blocked = client.post(
        f"/api/tech-stacks/{stack_id}/materials/url", json={"url": "http://127.0.0.1:8000/"}
    )
    print(f"  内网地址 → HTTP {blocked.status_code}：{blocked.json()['detail']}")
    assert blocked.status_code == 400

    unresolvable = client.post(
        f"/api/tech-stacks/{stack_id}/materials/url",
        json={"url": "http://nonexistent-xyz-12345.invalid/"},
    )
    print(f"  域名不存在 → HTTP {unresolvable.status_code}：{unresolvable.json()['detail']}")
    assert unresolvable.status_code == 400

    for label, url, expected in [
        ("404 页面", NOT_FOUND_URL, "HTTP 404"),
        ("非网页非 PDF", OTHER_URL, "不是网页或 PDF 内容"),
    ]:
        failed = client.post(
            f"/api/tech-stacks/{stack_id}/materials/url", json={"url": url}
        ).json()
        state = wait_material(failed["id"])
        print(f"  {label} → {state['status']}：{state['error']}")
        assert state["status"] == "failed", state
        assert expected in (state["error"] or ""), state["error"]

    print("\n[频率限制]")
    codes = []
    for index in range(12):
        response = client.post(
            f"/api/tech-stacks/{stack_id}/materials/url",
            json={"url": f"https://www.runoob.com/go/go-tutorial.html?page={index}"},
        )
        codes.append(response.status_code)
    print(f"  连续 12 次 → {codes}")
    assert 429 in codes, "超过每分钟上限应返回 429"

    print("\n全部通过")


if __name__ == "__main__":
    main()
