"""校验个人主页封面：上传、读取、替换、移除与格式/大小限制。

用法：./.venv/bin/python scripts/smoke_cover.py
"""

import base64
import os
import sys
import tempfile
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

PNG = base64.b64decode(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="
)


def upload(filename: str, content: bytes):
    return client.post(
        "/api/profile/cover",
        files={"file": (filename, content, "application/octet-stream")},
    )


def main() -> None:
    profile = client.get("/api/profile").json()
    print(f"[初始] cover={profile['cover']} version={profile['cover_version']}")
    assert profile["cover"] is None and profile["cover_version"] == 0
    missing = client.get("/api/profile/cover")
    print(f"[初始封面] HTTP {missing.status_code}：{missing.json()['detail']}")
    assert missing.status_code == 404

    created = upload("cover.png", PNG)
    created.raise_for_status()
    first = created.json()
    print(f"[上传] {first}")
    assert first["cover"] == "/api/profile/cover" and first["cover_version"] > 0

    profile = client.get("/api/profile").json()
    assert profile["cover"] == "/api/profile/cover"
    assert profile["cover_version"] == first["cover_version"]

    fetched = client.get("/api/profile/cover")
    print(f"[读取] HTTP {fetched.status_code}｜{fetched.headers['content-type']}｜{len(fetched.content)} 字节")
    assert fetched.status_code == 200
    assert fetched.headers["content-type"] == "image/png"
    assert fetched.content == PNG

    replaced = upload("cover.jpg", PNG + b"\x00")
    replaced.raise_for_status()
    second = replaced.json()
    print(f"[替换] 版本 {first['cover_version']} → {second['cover_version']}")
    assert second["cover_version"] != first["cover_version"]
    files = sorted(p.name for p in (Path(work_dir) / "covers").iterdir())
    print(f"[存储] {files}")
    assert files == ["1.jpg"]

    bad = upload("cover.gif", b"GIF89a")
    print(f"[格式限制] HTTP {bad.status_code}：{bad.json()['detail']}")
    assert bad.status_code == 400

    big = upload("big.png", b"\x00" * (5 * 1024 * 1024 + 1))
    print(f"[大小限制] HTTP {big.status_code}：{big.json()['detail']}")
    assert big.status_code == 413

    removed = client.delete("/api/profile/cover")
    removed.raise_for_status()
    print(f"[移除] {removed.json()}")
    assert removed.json() == {"cover": None, "cover_version": 0}
    assert not list((Path(work_dir) / "covers").iterdir())
    assert client.get("/api/profile/cover").status_code == 404
    assert client.get("/api/profile").json()["cover"] is None

    print("\n全部通过")


if __name__ == "__main__":
    main()
