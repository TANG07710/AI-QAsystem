"""语音链路验证：音色列表 → 合成 → 识别回转 → 术语归一化。

不需要 8080 模型服务；首次运行会加载 TTS（约 1GB）与 Whisper（约 1.6GB）模型。
用法：./.venv/bin/python scripts/smoke_speech.py
"""

import io
import os
import subprocess
import sys
import tempfile
import time
import wave
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

work_dir = tempfile.mkdtemp()
os.environ["DATA_DIR"] = work_dir
os.environ.setdefault("HF_ENDPOINT", "https://hf-mirror.com")
os.environ.setdefault("DEV_LOGIN", "true")
os.environ.setdefault("JWT_SECRET", "smoke-test-secret")

from fastapi.testclient import TestClient

from app.main import app
from app.services.speech import clean_for_speech, looks_like_garbage, normalize_terms

client = TestClient(app)
checks: list[tuple[str, bool, str]] = []


def check(name: str, ok: bool, detail: str = "") -> None:
    checks.append((name, ok, detail))
    print(f"{'PASS' if ok else 'FAIL'}  {name}" + (f"  {detail}" if detail else ""))


client.post("/api/auth/dev-login", params={"login_name": "speech"})

voices = client.get("/api/speech/voices")
check(
    "音色列表 3 个，1 男 2 女",
    voices.status_code == 200
    and len(voices.json()) == 3
    and sum(v["gender"] == "male" for v in voices.json()) == 1,
    str(voices.json()),
)

text = "这道题考察 defer 的执行顺序，你可以先说说你在 Go 里见过的用法。"
started = time.time()
tts = client.post("/api/speech/tts", json={"text": text, "voice": "vivian"})
elapsed = time.time() - started
ok_wav = tts.status_code == 200 and tts.content[:4] == b"RIFF"
duration = 0.0
if ok_wav:
    with wave.open(io.BytesIO(tts.content)) as handle:
        duration = handle.getnframes() / handle.getframerate()
check(
    "合成 WAV 并且时长合理",
    ok_wav and duration > 3,
    f"{tts.status_code} {len(tts.content)} bytes {duration:.1f}s 音频，用时 {elapsed:.1f}s",
)

started = time.time()
tts_again = client.post("/api/speech/tts", json={"text": text, "voice": "vivian"})
check(
    "重复文本命中缓存",
    tts_again.status_code == 200 and tts_again.content == tts.content,
    f"用时 {time.time() - started:.2f}s",
)

other = client.post("/api/speech/tts", json={"text": text, "voice": "ryan"})
check(
    "男声音色可用且与女声不同",
    other.status_code == 200 and other.content != tts.content,
    f"{len(other.content)} bytes",
)

bad_voice = client.post("/api/speech/tts", json={"text": text, "voice": "nobody"})
check("未知音色被拒", bad_voice.status_code == 400, str(bad_voice.json()))

asr_text = "Go 语言里 defer 的执行顺序是后进先出，所以要先注册后执行。"
source = Path(work_dir) / "asr_source.aiff"
subprocess.run(["say", "-v", "Tingting", "-o", str(source), asr_text], check=True)
with source.open("rb") as handle:
    audio = handle.read()
started = time.time()
asr = client.post(
    "/api/speech/asr",
    files={"file": ("recording.aiff", audio, "audio/aiff")},
    data={"hint": "当前技术栈是 Go。"},
)
elapsed = time.time() - started
recognized = asr.json().get("text", "") if asr.status_code == 200 else ""
lowered = recognized.lower()
check(
    "识别出 defer 与 Go",
    asr.status_code == 200 and "defer" in lowered and "go" in lowered,
    f"{elapsed:.1f}s  {recognized}",
)

empty = client.post(
    "/api/speech/asr", files={"file": ("empty.aiff", b"", "audio/aiff")}
)
check("空录音被拒", empty.status_code == 400, str(empty.json()))

silence_path = Path(work_dir) / "silence.wav"
with wave.open(str(silence_path), "wb") as handle:
    handle.setnchannels(1)
    handle.setsampwidth(2)
    handle.setframerate(16000)
    handle.writeframes(b"\x00\x00" * 24000)
silent = client.post(
    "/api/speech/asr",
    files={"file": ("silence.wav", silence_path.read_bytes(), "audio/wav")},
)
check(
    "1.5 秒静音返回空文本，不产生幻觉",
    silent.status_code == 200 and silent.json().get("text") == "",
    str(silent.json()),
)

check(
    "幻觉文本被识别为噪声",
    looks_like_garbage("22 H O S S S S S S S S S S")
    and looks_like_garbage("ח")
    and looks_like_garbage("X3")
    and looks_like_garbage("手放纺手放纺手放纺")
    and not looks_like_garbage("defer 的执行顺序是后进先出")
    and not looks_like_garbage("Go 里 defer 会在函数返回时执行"),
)

check(
    "术语归一化：Differ/Defur → defer",
    normalize_terms("Differ 的执行顺序") == "defer 的执行顺序"
    and normalize_terms("defur 和 channel") == "defer 和 channel",
)
check(
    "术语归一化：够语言 → Go 语言",
    normalize_terms("我们在够语言里写 goroutin") == "我们在Go 语言里写 goroutine",
)
check(
    "朗读文本去掉 Markdown 与代码块",
    "**" not in clean_for_speech("**重点**：`defer` 后进先出\n```go\nfmt.Println(1)\n```")
    and "fmt.Println" not in clean_for_speech("```go\nfmt.Println(1)\n```"),
)

failures = [name for name, ok, _ in checks if not ok]
print(f"\n{len(checks) - len(failures)}/{len(checks)} 通过")
if failures:
    raise SystemExit("失败：" + "；".join(failures))
