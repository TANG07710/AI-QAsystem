import asyncio

from app.db import SessionLocal
from app.models import Material
from app.services.embedder import get_embedder
from app.services.ingest import index_material, propose_chapters
from app.services.vectorstore import get_vector_store

_ingest_lock = asyncio.Lock()


def _run(material_id: int, action: str) -> None:
    with SessionLocal() as session:
        material = session.get(Material, material_id)
        if material is None:
            return
        try:
            if action == "propose":
                propose_chapters(session, material, get_embedder(), get_vector_store())
            else:
                index_material(session, material, get_embedder(), get_vector_store())
        except Exception as exc:
            session.rollback()
            failed = session.get(Material, material_id)
            if failed is not None:
                failed.status = "failed"
                failed.error = str(exc)
                session.commit()


async def run_ingest(material_id: int, action: str) -> None:
    async with _ingest_lock:
        await asyncio.to_thread(_run, material_id, action)
