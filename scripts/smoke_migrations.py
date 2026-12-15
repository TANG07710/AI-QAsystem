"""Alembic 迁移验证：空库 upgrade head 后与模型定义一致，重复执行不报错。
用法：./.venv/bin/python scripts/smoke_migrations.py
"""

import os
import sys
import tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from alembic import command
from alembic.config import Config
from sqlalchemy import create_engine, inspect, text

from app import models  # noqa: F401
from app.db import Base

stages: list[tuple[str, bool, str]] = []


def record(stage: str, ok: bool, detail: str) -> None:
    stages.append((stage, ok, detail))
    print(f"{'✓' if ok else '✗'} {stage:<14} {detail}")


def main() -> None:
    print("Alembic 迁移验证\n")

    db_path = Path(tempfile.mkdtemp()) / "fresh.db"
    os.environ["DATABASE_URL"] = f"sqlite:///{db_path}"
    config = Config()
    config.set_main_option("script_location", str(Path("alembic").resolve()))

    command.upgrade(config, "head")
    engine = create_engine(os.environ["DATABASE_URL"], future=True)
    inspector = inspect(engine)
    db_tables = set(inspector.get_table_names()) - {"alembic_version"}
    model_tables = {table.name for table in Base.metadata.sorted_tables}
    record(
        "建表一致",
        db_tables == model_tables,
        f"空库迁移出 {len(db_tables)} 张表，与模型定义一致",
    )

    mismatched = []
    for name in sorted(db_tables & model_tables):
        model_columns = {column.name: column.nullable for column in Base.metadata.tables[name].columns}
        db_columns = {column["name"]: column["nullable"] for column in inspector.get_columns(name)}
        if model_columns != db_columns:
            mismatched.append(name)
    record(
        "字段一致",
        not mismatched,
        "所有表的字段与可空性都和模型一致" if not mismatched else f"不一致：{mismatched}",
    )

    with engine.connect() as connection:
        version = connection.execute(text("select version_num from alembic_version")).scalar()
    record("版本记录", bool(version), f"alembic_version = {version}")

    command.upgrade(config, "head")
    command.downgrade(config, "base")
    remaining = set(inspect(engine).get_table_names()) - {"alembic_version"}
    record(
        "可重复可回滚",
        not remaining,
        f"重复 upgrade 不报错，downgrade base 后剩 {len(remaining)} 张业务表",
    )

    failed = [item for item in stages if not item[1]]
    print(f"\n{len(stages) - len(failed)} / {len(stages)} 步通过")
    if failed:
        raise SystemExit("未通过：" + "、".join(item[0] for item in failed))


if __name__ == "__main__":
    main()
