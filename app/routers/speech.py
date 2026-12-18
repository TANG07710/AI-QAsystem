import anyio
from fastapi import APIRouter, Depends, File, Form, HTTPException, Response, UploadFile
from pydantic import BaseModel

from app.config import settings
from app.deps import get_current_user
from app.models import User
from app.services.speech import VOICES, SpeechUnavailableError, clean_for_speech, service

router = APIRouter(prefix="/api/speech", tags=["speech"])

MAX_UPLOAD_BYTES = 15 * 1024 * 1024


class TTSIn(BaseModel):
    text: str
    voice: str = "vivian"


@router.get("/voices")
def list_voices(user: User = Depends(get_current_user)) -> list[dict]:
    return VOICES


@router.post("/tts")
def synthesize(payload: TTSIn, user: User = Depends(get_current_user)) -> Response:
    text = clean_for_speech(payload.text)
    if not text:
        raise HTTPException(status_code=400, detail="没有可朗读的内容")
    if len(text) > settings.voice_max_chars:
        raise HTTPException(status_code=400, detail="单次朗读文本过长")
    try:
        audio = service.tts(text, payload.voice)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except SpeechUnavailableError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    return Response(
        content=audio,
        media_type="audio/wav",
        headers={"Cache-Control": "private, max-age=86400"},
    )


@router.post("/asr")
async def transcribe(
    file: UploadFile = File(...),
    hint: str = Form(""),
    user: User = Depends(get_current_user),
) -> dict:
    data = await file.read()
    if not data:
        raise HTTPException(status_code=400, detail="没有收到录音")
    if len(data) > MAX_UPLOAD_BYTES:
        raise HTTPException(status_code=413, detail="录音文件过大")
    try:
        text = await anyio.to_thread.run_sync(lambda: service.transcribe(data, hint=hint))
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except SpeechUnavailableError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    return {"text": text}
