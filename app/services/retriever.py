import re
from dataclasses import dataclass

from rank_bm25 import BM25Okapi

from app.services.embedder import Embedder
from app.services.vectorstore import VectorStore

RRF_K = 60
_TOKEN = re.compile(r"[a-z0-9_]+|[\u4e00-\u9fff]")


@dataclass
class ScoredChunk:
    chunk_id: str
    chapter_id: int | None
    text: str
    heading_path: str
    page: int | None
    token_count: int
    score: float


def tokenize(text: str) -> list[str]:
    tokens = _TOKEN.findall(text.lower())
    cjk = [token for token in tokens if "\u4e00" <= token <= "\u9fff"]
    bigrams = [cjk[i] + cjk[i + 1] for i in range(len(cjk) - 1)]
    return tokens + bigrams


def reciprocal_rank_fusion(rankings: list[list[str]], k: int = RRF_K) -> dict[str, float]:
    scores: dict[str, float] = {}
    for ranking in rankings:
        for rank, item in enumerate(ranking, start=1):
            scores[item] = scores.get(item, 0.0) + 1.0 / (k + rank)
    return scores


class Retriever:
    def __init__(self, embedder: Embedder, store: VectorStore, top_k: int = 6):
        self.embedder = embedder
        self.store = store
        self.top_k = top_k

    def search(
        self,
        user_id: int,
        tech_stack_id: str,
        query: str,
        top_k: int | None = None,
        chapter_ids: list[int] | None = None,
    ) -> list[ScoredChunk]:
        limit = top_k or self.top_k
        where: dict = {"tech_stack_id": tech_stack_id}
        if chapter_ids:
            where = {
                "$and": [
                    {"tech_stack_id": tech_stack_id},
                    {"chapter_id": {"$in": chapter_ids}},
                ]
            }
        corpus = self.store.fetch(user_id, where)
        if not corpus:
            return []

        vector_ranking = [
            chunk_id
            for chunk_id, _ in self.store.query(
                user_id, self.embedder.embed([query])[0], where, limit
            )
        ]

        ids = list(corpus)
        bm25 = BM25Okapi([tokenize(corpus[chunk_id][0]) for chunk_id in ids])
        bm25_scores = bm25.get_scores(tokenize(query))
        bm25_ranking = [ids[i] for i in sorted(range(len(ids)), key=lambda i: -bm25_scores[i])]

        fused = reciprocal_rank_fusion([vector_ranking, bm25_ranking[:limit]])
        ranked = sorted(fused, key=lambda chunk_id: -fused[chunk_id])[:limit]

        results = []
        for chunk_id in ranked:
            text, metadata = corpus[chunk_id]
            results.append(
                ScoredChunk(
                    chunk_id=chunk_id,
                    chapter_id=metadata.get("chapter_id"),
                    text=text,
                    heading_path=metadata.get("heading_path", ""),
                    page=metadata.get("page"),
                    token_count=metadata.get("token_count", 0),
                    score=fused[chunk_id],
                )
            )
        return results

    def by_ids(self, user_id: int, chunk_ids: list[str]) -> list[ScoredChunk]:
        found = self.store.get_by_ids(user_id, chunk_ids)
        chunks = []
        for chunk_id in chunk_ids:
            if chunk_id not in found:
                continue
            text, metadata = found[chunk_id]
            chunks.append(
                ScoredChunk(
                    chunk_id=chunk_id,
                    chapter_id=metadata.get("chapter_id"),
                    text=text,
                    heading_path=metadata.get("heading_path", ""),
                    page=metadata.get("page"),
                    token_count=metadata.get("token_count", 0),
                    score=0.0,
                )
            )
        return chunks
