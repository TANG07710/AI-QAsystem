from collections.abc import Generator
from pathlib import Path

from sqlalchemy import create_engine
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker

from app.config import settings


def _sqlite_url() -> str:
    path = Path(settings.data_dir)
    path.mkdir(parents=True, exist_ok=True)
    return f"sqlite:///{path / 'app.db'}"


engine = create_engine(_sqlite_url(), future=True)
SessionLocal = sessionmaker(bind=engine, autoflush=False, expire_on_commit=False)


class Base(DeclarativeBase):
    pass


def get_db() -> Generator[Session, None, None]:
    with SessionLocal() as session:
        yield session
