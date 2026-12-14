from pathlib import Path

import chromadb
import numpy as np

from app.config import settings


class VectorStore:
    def __init__(self, path: Path):
        self.client = chromadb.PersistentClient(path=str(path))

    def _collection(self, user_id: int):
        return self.client.get_or_create_collection(
            name=f"user_{user_id}", metadata={"hnsw:space": "cosine"}
        )

    def upsert(
        self,
        user_id: int,
        ids: list[str],
        embeddings: np.ndarray,
        documents: list[str],
        metadatas: list[dict],
    ) -> None:
        self._collection(user_id).upsert(
            ids=ids,
            embeddings=embeddings.tolist(),
            documents=documents,
            metadatas=metadatas,
        )

    def query(
        self, user_id: int, embedding: np.ndarray, where: dict, top_k: int
    ) -> list[tuple[str, float]]:
        result = self._collection(user_id).query(
            query_embeddings=[embedding.tolist()],
            n_results=top_k,
            where=where,
            include=["distances"],
        )
        return [
            (chunk_id, 1.0 - distance)
            for chunk_id, distance in zip(result["ids"][0], result["distances"][0])
        ]

    def query_batch(
        self, user_id: int, embeddings: np.ndarray, where: dict, top_k: int = 1
    ) -> list[dict]:
        result = self._collection(user_id).query(
            query_embeddings=embeddings.tolist(),
            n_results=top_k,
            where=where,
            include=["distances", "documents", "metadatas"],
        )
        matches = []
        for ids, distances, documents, metadatas in zip(
            result["ids"], result["distances"], result["documents"], result["metadatas"]
        ):
            if not ids:
                matches.append({})
                continue
            matches.append(
                {
                    "chunk_id": ids[0],
                    "score": 1.0 - distances[0],
                    "text": documents[0],
                    "metadata": metadatas[0] or {},
                }
            )
        return matches

    def fetch(self, user_id: int, where: dict) -> dict[str, tuple[str, dict]]:
        result = self._collection(user_id).get(
            where=where, include=["documents", "metadatas"]
        )
        return {
            chunk_id: (document, metadata or {})
            for chunk_id, document, metadata in zip(
                result["ids"], result["documents"], result["metadatas"]
            )
        }

    def get_by_ids(self, user_id: int, ids: list[str]) -> dict[str, tuple[str, dict]]:
        if not ids:
            return {}
        result = self._collection(user_id).get(ids=ids, include=["documents", "metadatas"])
        return {
            chunk_id: (document, metadata or {})
            for chunk_id, document, metadata in zip(
                result["ids"], result["documents"], result["metadatas"]
            )
        }

    def delete(self, user_id: int, ids: list[str]) -> None:
        if ids:
            self._collection(user_id).delete(ids=ids)


_store: VectorStore | None = None


def get_vector_store() -> VectorStore:
    global _store
    if _store is None:
        _store = VectorStore(settings.data_dir / "chroma")
    return _store
