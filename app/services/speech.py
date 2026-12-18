"""本地语音链路：Qwen3-TTS 合成 + Whisper 识别。

模型首次调用时加载（各约 1GB），推理加锁串行——单用户场景下避免多路争抢内存。
"""

import difflib
import hashlib
import itertools
import os
import re
import subprocess
import tempfile
import threading
import time
import wave
from pathlib import Path

os.environ.setdefault("HF_ENDPOINT", "https://hf-mirror.com")

import numpy as np

from app.config import settings

VOICES = [
    {"id": "vivian", "name": "晓雅", "gender": "female"},
    {"id": "serena", "name": "晓琳", "gender": "female"},
    {"id": "ryan", "name": "子航", "gender": "male"},
]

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

# Whisper 在静音、底噪或含糊音频上常幻觉出的片尾字幕/求赞类固定话术。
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


def normalize_terms(text: str) -> str:
    """把 Whisper 常见的术语误写拉回词表，避免错误直接当成作答提交。"""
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
    """识别 Whisper 在噪声/静音上幻觉出的无意义文本。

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


def _low_confidence(segments: list[dict]) -> bool:
    """按 Whisper 的置信度指标判断整段是否更像底噪而不是人声。"""
    if not segments:
        return False
    weights = [max(segment["end"] - segment["start"], 0.0) for segment in segments]
    total = sum(weights) or 1.0
    no_speech = sum(segment["no_speech_prob"] * weight for segment, weight in zip(segments, weights)) / total
    logprob = sum(segment["avg_logprob"] * weight for segment, weight in zip(segments, weights)) / total
    compression = max(segment["compression_ratio"] for segment in segments)
    if no_speech > 0.6:
        return True
    if no_speech > 0.45 and logprob < -0.45:
        return True
    if logprob < -1.0:
        return True
    return compression > 2.6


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


class SpeechService:
    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._tts = None
        self._cache_dir = settings.data_dir / "tts_cache"

    def _tts_model(self):
        if self._tts is None:
            from mlx_audio.tts.utils import load_model

            self._tts = load_model(settings.tts_model)
        return self._tts

    def _cache_path(self, voice: str, text: str) -> Path:
        digest = hashlib.sha256(f"{voice}:{text}".encode()).hexdigest()
        return self._cache_dir / f"{digest}.wav"

    def tts(self, text: str, voice: str) -> bytes:
        if voice not in {item["id"] for item in VOICES}:
            raise ValueError("未知音色")
        path = self._cache_path(voice, text)
        if path.exists():
            return path.read_bytes()
        with self._lock:
            if path.exists():
                return path.read_bytes()
            model = self._tts_model()
            chunks = list(
                model.generate_custom_voice(
                    text=text,
                    speaker=voice,
                    language="Chinese",
                    # 采样温度过高时偶发整句念错，0.5 实测坏样本率明显下降。
                    temperature=0.5,
                )
            )
            audio = np.concatenate(
                [np.asarray(chunk.audio) for chunk in chunks]
            ).astype(np.float32)
            sample_rate = chunks[0].sample_rate
        pcm = (np.clip(audio, -1.0, 1.0) * 32767).astype(np.int16)
        self._cache_dir.mkdir(parents=True, exist_ok=True)
        handle = tempfile.NamedTemporaryFile(
            dir=self._cache_dir, suffix=".wav", delete=False
        )
        try:
            with wave.open(handle.name, "wb") as wav:
                wav.setnchannels(1)
                wav.setsampwidth(2)
                wav.setframerate(sample_rate)
                wav.writeframes(pcm.tobytes())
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
        prompt = ASR_PROMPT if not hint else f"{ASR_PROMPT}{hint[:200]}"
        with self._lock:
            import mlx_whisper

            result = mlx_whisper.transcribe(
                trimmed,
                path_or_hf_repo=settings.asr_model,
                language="zh",
                initial_prompt=prompt,
                condition_on_previous_text=False,
            )
        text = normalize_terms(result["text"].strip())
        if not text:
            return ""
        if (
            looks_like_garbage(text)
            or looks_like_hallucination(text)
            or _low_confidence(result.get("segments") or [])
        ):
            return ""
        return text


service = SpeechService()


def warm_up() -> None:
    """启动预热：加载两个模型并合成一句，避免第一次对话等十几秒。"""
    started = time.time()
    service.tts("你好，我是你的学习助教。", VOICES[0]["id"])
    print(f"语音模型预热完成，用时 {time.time() - started:.1f}s")
