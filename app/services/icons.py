from pathlib import Path

from fastapi import HTTPException, UploadFile
from fastapi.responses import FileResponse

from app.config import settings

ICON_SUFFIXES = {
    ".svg": "image/svg+xml",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".webp": "image/webp",
}
MAX_ICON_BYTES = 200 * 1024


def icon_files(key: str) -> list[Path]:
    folder = settings.data_dir / "icons"
    return [path for suffix in ICON_SUFFIXES if (path := folder / f"{key}{suffix}").exists()]


def remove_icon_files(key: str) -> None:
    for path in icon_files(key):
        path.unlink(missing_ok=True)


async def save_icon(file: UploadFile, key: str) -> None:
    suffix = Path(file.filename or "").suffix.lower()
    if suffix not in ICON_SUFFIXES:
        raise HTTPException(status_code=400, detail="图标只支持 SVG / PNG / JPG / WebP")
    content = await file.read(MAX_ICON_BYTES + 1)
    if len(content) > MAX_ICON_BYTES:
        raise HTTPException(status_code=413, detail="图标不能超过 200KB")
    if suffix == ".svg" and b"<svg" not in content[:4096].lower():
        raise HTTPException(status_code=400, detail="不是有效的 SVG 文件")
    folder = settings.data_dir / "icons"
    folder.mkdir(parents=True, exist_ok=True)
    remove_icon_files(key)
    (folder / f"{key}{suffix}").write_bytes(content)


def icon_response(key: str, icon: str | None) -> FileResponse:
    files = icon_files(key) if icon else []
    if not files:
        raise HTTPException(status_code=404, detail="没有自定义图标")
    return FileResponse(
        files[0],
        media_type=ICON_SUFFIXES[files[0].suffix],
        headers={"Cache-Control": "private, max-age=0"},
    )
