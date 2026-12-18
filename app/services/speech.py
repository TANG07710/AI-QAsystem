"""云端语音链路：阿里云百炼 Qwen3-TTS 合成 + Fun-ASR 识别。

文本在本地做 Markdown 清理、录音在本地解码裁静音，再以 HTTP 调百炼同步接口；
合成结果按「音色 + 文本」缓存到本地，重复播放不再计费。
"""

import base64
import difflib
import hashlib
import io
import itertools
import logging
import os
import re
import subprocess
import tempfile
import wave
from pathlib import Path

import httpx
import numpy as np

from app.config import settings

logger = logging.getLogger(__name__)

VOICES = [
    {"id": "vivian", "name": "芊悦", "gender": "female"},
    {"id": "serena", "name": "苏瑶", "gender": "female"},
    {"id": "ryan", "name": "晨煦", "gender": "male"},
]

# 前端沿用的音色 id → qwen3-tts-flash 的系统音色。
SPEAKERS = {
    "vivian": "Cherry",
    "serena": "Serena",
    "ryan": "Ethan",
}

ASR_PROMPT = (
    "这是一段中文技术学习对话，可能出现 Go、defer、goroutine、channel、slice、"
    "map、接口、并发、MySQL、Redis、HTTP 等术语。"
)

LATIN_TERMS = [
    "defer", "goroutine", "channel", "slice", "map", "select", "recover", "panic",
    "struct", "interface", "go", "mysql", "redis", "http", "grpc", "json", "mutex",
    "context", "docker", "kubernetes", "linux", "tcp", "udp", "sql", "api",
]

# 展示时的规范写法：Go 保留大写，其余小写。
LATIN_CANON = {"go": "Go"}

LATIN_ALIASES = {
    "differ": "defer",
    "defur": "defer",
    "difur": "defer",
    "deffer": "defer",
    "goroutin": "goroutine",
}

CHINESE_REWRITES = [
    (("够语言", "勾语言", "购语言", "果语言", "狗语言"), "Go 语言"),
    (("够程", "勾程"), "Go 程序"),
]

# 语音识别在静音、底噪或含糊音频上常幻觉出的片尾字幕/求赞类固定话术。
HALLUCINATION_PATTERNS = [
    re.compile(r"字幕志愿者"),
    re.compile(r"字幕(由|制作|提供|翻译|校对|组)"),
    re.compile(r"amara\.org", re.I),
    re.compile(r"请不吝点赞"),
    re.compile(r"(点赞|订阅|转发|打赏).{0,8}(支持|关注|频道|栏目)"),
    re.compile(r"(谢谢|感谢)(大家)?(观看|收看)"),
    re.compile(r"下期再见"),
    re.compile(r"明镜|点点栏目"),
    re.compile(r"以下(是|为)?(本期|视频)?字幕"),
]


class SpeechUnavailableError(RuntimeError):
    """云端语音服务调用失败。"""


def normalize_terms(text: str) -> str:
    """把语音识别常见的术语误写拉回词表，避免错误直接当成作答提交。"""
    for variants, fixed in CHINESE_REWRITES:
        for variant in variants:
            text = text.replace(variant, fixed)

    def fix(match: re.Match) -> str:
        token = match.group(0)
        lowered = token.lower()
        if lowered in LATIN_TERMS:
            return LATIN_CANON.get(lowered, lowered)
        if lowered in LATIN_ALIASES:
            return LATIN_ALIASES[lowered]
        if len(lowered) < 4:
            return token
        close = difflib.get_close_matches(lowered, LATIN_TERMS, n=1, cutoff=0.8)
        return close[0] if close else token

    return re.sub(r"[A-Za-z][A-Za-z0-9]*", fix, text)


_CJK = re.compile(r"[\u4e00-\u9fff]")
_VOWELS = re.compile(r"[aeiouAEIOU]")


def looks_like_garbage(text: str) -> bool:
    """识别语音识别在噪声/静音上幻觉出的无意义文本。

    典型样本："22 H O S S S S..."、"水碗碗碗"、"ח"、"X3"。正常作答里
    单字符、连续重复超过 4 个同一字符、字符种类不足 30%、短片段占比
    过半，都几乎不可能是用户说出的话。
    """
    compact = re.sub(r"[\s\W_]+", "", text)
    if len(compact) <= 1:
        return True
    if len(compact) <= 3 and not _CJK.search(compact) and not _VOWELS.search(compact):
        return True
    if len(compact) < 6:
        return False
    if len(set(compact)) / len(compact) < 0.3:
        return True
    run = max(len(list(group)) for _, group in itertools.groupby(compact))
    if run >= 5:
        return True
    for size in (2, 3):
        if len(compact) < size * 4:
            continue
        for start in range(min(8, len(compact) - size)):
            chunk = compact[start : start + size]
            if compact.count(chunk) * size >= len(compact) * 0.5:
                return True
    return False


def looks_like_hallucination(text: str) -> bool:
    compact = re.sub(r"\s+", "", text)
    return any(pattern.search(compact) for pattern in HALLUCINATION_PATTERNS)


def _trim_speech(audio: np.ndarray, sample_rate: int = 16000) -> np.ndarray | None:
    """按 20ms 帧能量裁掉首尾静音，并丢掉几乎没有有效人声的片段。"""
    frame = sample_rate // 50
    count = len(audio) // frame
    if count == 0:
        return None
    frames = audio[: count * frame].reshape(count, frame)
    rms = np.sqrt(np.mean(frames * frames, axis=1))
    peak = float(rms.max())
    if peak < 0.008:
        return None
    threshold = max(0.005, peak * 0.12)
    active_mask = rms >= threshold
    active = int(active_mask.sum())
    if active < 5 or active / count < 0.12:
        return None
    active_idx = np.flatnonzero(active_mask)
    pad = int(0.15 * sample_rate)
    start = max(0, int(active_idx[0]) * frame - pad)
    end = min(len(audio), (int(active_idx[-1]) + 1) * frame + pad)
    trimmed = audio[start:end]
    if len(trimmed) < sample_rate // 2:
        return None
    return trimmed


def clean_for_speech(text: str) -> str:
    """去掉 Markdown 标记；代码块整体略过，避免逐字念代码。"""
    text = re.sub(r"```.*?```", "。代码见屏幕。", text, flags=re.S)
    text = re.sub(r"`([^`]*)`", r"\1", text)
    text = re.sub(r"\[([^\]]+)\]\([^)]*\)", r"\1", text)
    text = re.sub(r"[*#>\-_]{1,}", " ", text)
    text = re.sub(r"^\s*\d+\.\s*", "", text, flags=re.M)
    text = re.sub(r"\s+", " ", text)
    return text.strip()


def _ffmpeg_exe() -> str:
    import imageio_ffmpeg

    return imageio_ffmpeg.get_ffmpeg_exe()


def _generation_url() -> str:
    return f"{settings.dashscope_base_url.rstrip('/')}/services/aigc/multimodal-generation/generation"


def _http(timeout: float) -> httpx.Client:
    # 不读 HTTP(S)_PROXY 环境变量：可能指向本机 MITM 代理，其证书不在 certifi 里会握手失败。
    return httpx.Client(timeout=timeout, trust_env=False)


def _headers() -> dict[str, str]:
    return {
        "Authorization": f"Bearer {settings.dashscope_api_key}",
        "Content-Type": "application/json",
    }


def _normalize_wav(data: bytes) -> bytes:
    """百炼返回的 WAV 头长度是流式占位值 0x7fffffff，按实际长度回填。"""
    if len(data) < 44 or data[:4] != b"RIFF" or data[8:12] != b"WAVE":
        return data
    pos = 12
    while pos + 8 <= len(data):
        chunk_id = data[pos : pos + 4]
        size = int.from_bytes(data[pos + 4 : pos + 8], "little")
        if chunk_id == b"data":
            actual = len(data) - pos - 8
            if size == actual:
                return data
            fixed = bytearray(data)
            fixed[4:8] = (len(data) - 8).to_bytes(4, "little")
            fixed[pos + 4 : pos + 8] = actual.to_bytes(4, "little")
            return bytes(fixed)
        if size == 0x7FFFFFFF:
            return data
        pos += 8 + size + (size & 1)
    return data


def _error_detail(response: httpx.Response) -> str:
    try:
        body = response.json()
    except ValueError:
        return response.text[:200] or f"HTTP {response.status_code}"
    if isinstance(body, dict):
        return str(body.get("message") or body.get("code") or body)[:200]
    return str(body)[:200]


class SpeechService:
    def __init__(self) -> None:
        self._cache_dir = settings.data_dir / "tts_cache"

    def _cache_path(self, voice: str, text: str) -> Path:
        digest = hashlib.sha256(f"{voice}:{text}".encode()).hexdigest()
        return self._cache_dir / f"{digest}.wav"

    def _remote_tts(self, text: str, speaker: str) -> bytes:
        if not settings.dashscope_api_key:
            raise SpeechUnavailableError("未配置 DASHSCOPE_API_KEY")
        try:
            with _http(60.0) as client:
                response = client.post(
                    _generation_url(),
                    headers=_headers(),
                    json={
                        "model": settings.tts_model,
                        "input": {"text": text, "voice": speaker, "language_type": "Chinese"},
                    },
                )
        except httpx.HTTPError as exc:
            raise SpeechUnavailableError("语音合成服务连接失败") from exc
        if response.status_code != 200:
            detail = _error_detail(response)
            logger.warning("百炼 TTS 失败 %s: %s", response.status_code, detail)
            raise SpeechUnavailableError(f"语音合成失败：{detail}")
        try:
            url = response.json()["output"]["audio"]["url"]
        except (ValueError, KeyError, TypeError) as exc:
            logger.warning("百炼 TTS 响应缺少音频地址: %s", response.text[:300])
            raise SpeechUnavailableError("语音合成返回异常") from exc
        if not url:
            logger.warning("百炼 TTS 响应缺少音频地址: %s", response.text[:300])
            raise SpeechUnavailableError("语音合成返回异常")
        try:
            with _http(60.0) as client:
                audio = client.get(url)
        except httpx.HTTPError as exc:
            raise SpeechUnavailableError("语音合成音频下载失败") from exc
        if audio.status_code != 200 or audio.content[:4] != b"RIFF":
            logger.warning(
                "百炼 TTS 音频异常 %s: %s", audio.status_code, audio.content[:100]
            )
            raise SpeechUnavailableError("语音合成音频异常")
        return audio.content

    def tts(self, text: str, voice: str) -> bytes:
        if voice not in SPEAKERS:
            raise ValueError("未知音色")
        path = self._cache_path(voice, text)
        if path.exists():
            return path.read_bytes()
        audio = _normalize_wav(self._remote_tts(text, SPEAKERS[voice]))
        self._cache_dir.mkdir(parents=True, exist_ok=True)
        handle = tempfile.NamedTemporaryFile(
            dir=self._cache_dir, suffix=".wav", delete=False
        )
        try:
            handle.write(audio)
            handle.close()
            os.replace(handle.name, path)
        finally:
            if os.path.exists(handle.name):
                os.unlink(handle.name)
        self._prune_cache()
        return path.read_bytes()

    def _prune_cache(self) -> None:
        files = sorted(
            self._cache_dir.glob("*.wav"), key=lambda item: item.stat().st_mtime
        )
        for stale in files[:-300]:
            stale.unlink(missing_ok=True)

    def _remote_asr(self, wav_bytes: bytes, context: str) -> str:
        if not settings.dashscope_api_key:
            raise SpeechUnavailableError("未配置 DASHSCOPE_API_KEY")
        payload = {
            "model": settings.asr_model,
            "input": {
                "messages": [
                    {
                        "role": "user",
                        "content": [{"type": "input_text", "text": context}],
                    },
                    {
                        "role": "user",
                        "content": [
                            {
                                "type": "input_audio",
                                "input_audio": {
                                    "data": "data:audio/wav;base64,"
                                    + base64.b64encode(wav_bytes).decode()
                                },
                            }
                        ],
                    },
                ]
            },
            "parameters": {
                "format": "wav",
                "sample_rate": "16000",
                "language_hints": ["zh"],
            },
        }
        try:
            with _http(120.0) as client:
                response = client.post(
                    _generation_url(),
                    headers={**_headers(), "X-DashScope-SSE": "disable"},
                    json=payload,
                )
        except httpx.HTTPError as exc:
            raise SpeechUnavailableError("语音识别服务连接失败") from exc
        if response.status_code != 200:
            detail = _error_detail(response)
            logger.warning("百炼 ASR 失败 %s: %s", response.status_code, detail)
            raise SpeechUnavailableError(f"语音识别失败：{detail}")
        try:
            output = response.json().get("output") or {}
        except ValueError as exc:
            raise SpeechUnavailableError("语音识别返回异常") from exc
        return str(output.get("text") or "").strip()

    def transcribe(self, data: bytes, hint: str = "") -> str:
        with tempfile.NamedTemporaryFile(suffix=".audio") as source:
            source.write(data)
            source.flush()
            decoded = subprocess.run(
                [
                    _ffmpeg_exe(), "-v", "error", "-i", source.name,
                    "-f", "f32le", "-ac", "1", "-ar", "16000", "-",
                ],
                capture_output=True,
            )
        if decoded.returncode != 0 or not decoded.stdout:
            raise ValueError("音频解码失败，请重新录音")
        audio = np.frombuffer(decoded.stdout, np.float32)
        if audio.size < 16000 // 2:
            raise ValueError("录音太短")
        trimmed = _trim_speech(audio)
        if trimmed is None:
            return ""
        buffer = io.BytesIO()
        with wave.open(buffer, "wb") as wav:
            wav.setnchannels(1)
            wav.setsampwidth(2)
            wav.setframerate(16000)
            pcm = (np.clip(trimmed, -1.0, 1.0) * 32767).astype(np.int16)
            wav.writeframes(pcm.tobytes())
        # 上下文词表总长上限 400 字符，音频消息必须排在最后。
        context = (ASR_PROMPT + hint[:200])[:400]
        text = normalize_terms(self._remote_asr(buffer.getvalue(), context))
        if not text:
            return ""
        if looks_like_garbage(text) or looks_like_hallucination(text):
            return ""
        return text


service = SpeechService()
