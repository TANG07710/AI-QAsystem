from pathlib import Path

from fastapi import HTTPException, UploadFile
from fastapi.responses import FileResponse

from app.config import settings

AVATAR_SUFFIXES = {
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".webp": "image/webp",
}
AVATAR_PATH = "/api/profile/avatar"
MAX_AVATAR_BYTES = 2 * 1024 * 1024


def _folder() -> Path:
    return settings.data_dir / "avatars"


def avatar_files(user_id: int) -> list[Path]:
    return [path for suffix in AVATAR_SUFFIXES if (path := _folder() / f"{user_id}{suffix}").exists()]


def remove_avatar_files(user_id: int) -> None:
    for path in avatar_files(user_id):
        path.unlink(missing_ok=True)


def save_avatar_bytes(content: bytes, suffix: str, user_id: int) -> None:
    if suffix not in AVATAR_SUFFIXES:
        raise HTTPException(status_code=400, detail="头像只支持 PNG / JPG / WebP")
    if len(content) > MAX_AVATAR_BYTES:
        raise HTTPException(status_code=413, detail="头像不能超过 2MB")
    folder = _folder()
    folder.mkdir(parents=True, exist_ok=True)
    remove_avatar_files(user_id)
    (folder / f"{user_id}{suffix}").write_bytes(content)


async def save_avatar(file: UploadFile, user_id: int) -> None:
    suffix = Path(file.filename or "").suffix.lower()
    if suffix not in AVATAR_SUFFIXES:
        raise HTTPException(status_code=400, detail="头像只支持 PNG / JPG / WebP")
    content = await file.read(MAX_AVATAR_BYTES + 1)
    save_avatar_bytes(content, suffix, user_id)


def avatar_version(user_id: int) -> int:
    files = avatar_files(user_id)
    if not files:
        return 0
    return int(files[0].stat().st_mtime * 1000)


def avatar_response(user_id: int) -> FileResponse:
    files = avatar_files(user_id)
    if not files:
        raise HTTPException(status_code=404, detail="还没有上传头像")
    return FileResponse(
        files[0],
        media_type=AVATAR_SUFFIXES[files[0].suffix],
        headers={"Cache-Control": "private, max-age=31536000, immutable"},
    )
