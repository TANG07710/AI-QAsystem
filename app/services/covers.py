from pathlib import Path

from fastapi import HTTPException, UploadFile
from fastapi.responses import FileResponse

from app.config import settings

COVER_SUFFIXES = {
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".webp": "image/webp",
}
COVER_PATH = "/api/profile/cover"
MAX_COVER_BYTES = 5 * 1024 * 1024


def _folder() -> Path:
    return settings.data_dir / "covers"


def cover_files(user_id: int) -> list[Path]:
    return [path for suffix in COVER_SUFFIXES if (path := _folder() / f"{user_id}{suffix}").exists()]


def remove_cover_files(user_id: int) -> None:
    for path in cover_files(user_id):
        path.unlink(missing_ok=True)


def save_cover_bytes(content: bytes, suffix: str, user_id: int) -> None:
    if suffix not in COVER_SUFFIXES:
        raise HTTPException(status_code=400, detail="封面只支持 PNG / JPG / WebP")
    if len(content) > MAX_COVER_BYTES:
        raise HTTPException(status_code=413, detail="封面不能超过 5MB")
    folder = _folder()
    folder.mkdir(parents=True, exist_ok=True)
    remove_cover_files(user_id)
    (folder / f"{user_id}{suffix}").write_bytes(content)


async def save_cover(file: UploadFile, user_id: int) -> None:
    suffix = Path(file.filename or "").suffix.lower()
    if suffix not in COVER_SUFFIXES:
        raise HTTPException(status_code=400, detail="封面只支持 PNG / JPG / WebP")
    content = await file.read(MAX_COVER_BYTES + 1)
    save_cover_bytes(content, suffix, user_id)


def cover_version(user_id: int) -> int:
    files = cover_files(user_id)
    if not files:
        return 0
    return int(files[0].stat().st_mtime * 1000)


def cover_response(user_id: int) -> FileResponse:
    files = cover_files(user_id)
    if not files:
        raise HTTPException(status_code=404, detail="还没有上传封面")
    return FileResponse(
        files[0],
        media_type=COVER_SUFFIXES[files[0].suffix],
        headers={"Cache-Control": "private, max-age=31536000, immutable"},
    )
