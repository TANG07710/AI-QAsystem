import os

os.environ.setdefault("HF_ENDPOINT", "https://hf-mirror.com")

import mlx.core as mx
import numpy as np
from mlx_embeddings import generate, load

from app.config import settings


class Embedder:
    def __init__(self, repo: str, max_length: int = 512, batch_size: int = 32):
        self.model, self.tokenizer = load(repo)
        self.max_length = max_length
        self.batch_size = batch_size

    def count_tokens(self, text: str) -> int:
        return len(self.tokenizer.encode(text))

    def embed(self, texts: list[str]) -> np.ndarray:
        if not texts:
            return np.zeros((0, 0), dtype=np.float32)
        outputs = []
        for start in range(0, len(texts), self.batch_size):
            batch = texts[start : start + self.batch_size]
            embeddings = generate(
                self.model, self.tokenizer, batch, max_length=self.max_length
            ).text_embeds
            mx.eval(embeddings)
            outputs.append(np.asarray(embeddings, dtype=np.float32))
        return np.concatenate(outputs, axis=0)


_embedder: Embedder | None = None


def get_embedder() -> Embedder:
    global _embedder
    if _embedder is None:
        _embedder = Embedder(
            settings.embed_model, settings.embed_max_length, settings.embed_batch_size
        )
    return _embedder
