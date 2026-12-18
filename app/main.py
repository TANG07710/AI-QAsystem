from pathlib import Path

from alembic import command
from alembic.config import Config
from fastapi import FastAPI

from app.routers import (
    auth,
    conversations,
    job_types,
    materials,
    profile,
    progress,
    speech,
    tech_stacks,
    usage,
)


def _migrate() -> None:
    config = Config()
    config.set_main_option(
        "script_location", str(Path(__file__).resolve().parents[1] / "alembic")
    )
    command.upgrade(config, "head")


# 启动时把库升级到最新结构，替代原来只建缺失表的 create_all，避免新增字段时旧库 500。
_migrate()

app = FastAPI(title="猫猫学习助手")
app.include_router(auth.router)
app.include_router(job_types.router)
app.include_router(tech_stacks.router)
app.include_router(materials.router)
app.include_router(conversations.router)
app.include_router(progress.router)
app.include_router(speech.router)
app.include_router(usage.router)
app.include_router(profile.router)
