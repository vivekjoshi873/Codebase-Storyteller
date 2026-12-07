import asyncio
import logging
import os
import tempfile
from collections.abc import Callable
from uuid import UUID

from fastapi import HTTPException
from git import Repo
from git.exc import GitCommandError

from chroma_store import get_chroma_store
from embedder import get_embedder
from graph_builder import build_graph

logger = logging.getLogger(__name__)

CHUNK_SIZE = 50
CODE_EXTENSIONS = (".py", ".ts", ".tsx")
SKIP_DIRS = {
    ".cache",
    ".git",
    ".hg",
    ".mypy_cache",
    ".next",
    ".nuxt",
    ".output",
    ".pytest_cache",
    ".ruff_cache",
    ".storybook",
    ".tox",
    ".turbo",
    ".venv",
    "__mocks__",
    "__pycache__",
    "__tests__",
    "build",
    "coverage",
    "cypress",
    "dist",
    "docs",
    "documentation",
    "e2e",
    "fixtures",
    "generated",
    "mocks",
    "node_modules",
    "out",
    "playwright",
    "public",
    "site-packages",
    "stories",
    "storybook",
    "test",
    "tests",
    "vendor",
    "venv",
}
SKIP_PATH_PARTS = SKIP_DIRS | {
    "demo",
    "demos",
    "example",
    "examples",
    "fixtures",
    "snapshot",
    "snapshots",
}
SKIP_FILE_SUFFIXES = (
    ".d.ts",
    ".min.js",
    ".min.ts",
    ".spec.ts",
    ".spec.tsx",
    ".stories.ts",
    ".stories.tsx",
    ".test.ts",
    ".test.tsx",
)

MAX_GRAPH_FILES = int(os.getenv("MAX_GRAPH_FILES", "2000"))
MAX_EMBED_CHUNKS = int(os.getenv("MAX_EMBED_CHUNKS", "2500"))
MAX_FILE_BYTES = int(os.getenv("MAX_FILE_BYTES", "200000"))


def _path_is_skipped(rel_path: str) -> bool:
    parts = rel_path.replace("\\", "/").split("/")
    return any(part in SKIP_PATH_PARTS for part in parts[:-1])


def _file_is_skipped(filename: str) -> bool:
    lower = filename.lower()
    if not lower.endswith(CODE_EXTENSIONS):
        return True
    return any(lower.endswith(suffix) for suffix in SKIP_FILE_SUFFIXES)


def _chunk_file(filepath: str, content: str) -> list[dict]:
    lines = content.splitlines()
    if not lines:
        return []

    chunks: list[dict] = []
    for index, start in enumerate(range(0, len(lines), CHUNK_SIZE)):
        block = lines[start : start + CHUNK_SIZE]
        chunks.append(
            {
                "filepath": filepath,
                "content": "\n".join(block),
                "chunk_index": index,
            }
        )
    return chunks


def _priority(path: str) -> tuple[int, int, str]:
    """Prefer src/apps/packages files, then shorter paths."""
    lower = path.lower()
    score = 3
    if lower.startswith(("src/", "apps/", "packages/", "lib/", "server/")):
        score = 0
    elif "/src/" in lower or "/app/" in lower:
        score = 1
    elif lower.endswith(("main.py", "index.ts", "index.tsx", "app.ts", "app.tsx")):
        score = 0
    return (score, len(path), path)


def _collect_source_files(repo_path: str) -> list[tuple[str, str]]:
    """Return (rel_path, content) pairs, capped for large repositories."""
    candidates: list[tuple[int, str, str]] = []
    for root, dirs, files in os.walk(repo_path):
        dirs[:] = [dirname for dirname in dirs if dirname not in SKIP_DIRS]
        for filename in files:
            if _file_is_skipped(filename):
                continue
            full_path = os.path.join(root, filename)
            rel_path = os.path.relpath(full_path, repo_path).replace("\\", "/")
            if _path_is_skipped(rel_path):
                continue
            try:
                size = os.path.getsize(full_path)
            except OSError:
                continue
            if size <= 0 or size > MAX_FILE_BYTES:
                continue
            try:
                content = open(full_path, encoding="utf-8", errors="ignore").read()
            except OSError:
                continue
            if not content.strip():
                continue
            candidates.append((size, rel_path, content))

    candidates.sort(key=lambda item: (_priority(item[1]), item[0]))
    selected = candidates[:MAX_GRAPH_FILES]
    if len(candidates) > MAX_GRAPH_FILES:
        logger.info(
            "Capped graph files at %s of %s source files",
            MAX_GRAPH_FILES,
            len(candidates),
        )
    return [(rel_path, content) for _size, rel_path, content in selected]


def _collect_chunks(files: list[tuple[str, str]]) -> list[dict]:
    all_chunks: list[dict] = []
    for rel_path, content in files:
        all_chunks.extend(_chunk_file(rel_path, content))
        if len(all_chunks) >= MAX_EMBED_CHUNKS:
            break
    if len(all_chunks) > MAX_EMBED_CHUNKS:
        all_chunks = all_chunks[:MAX_EMBED_CHUNKS]
    return all_chunks


def _clone_repo(repo_url: str, tmp_dir: str) -> None:
    try:
        Repo.clone_from(repo_url, tmp_dir, depth=1, single_branch=True)
    except GitCommandError as exc:
        raise HTTPException(
            status_code=400,
            detail=f"Failed to clone repository: {exc}",
        ) from exc


def embed_chunks(
    repo_id: UUID,
    chunks: list[dict],
    on_progress: Callable[[int, int], None] | None = None,
) -> None:
    """Embed and store chunks in batches so partial RAG becomes available early."""
    if not chunks:
        if on_progress is not None:
            on_progress(0, 0)
        return

    embedder = get_embedder()
    chroma_store = get_chroma_store()
    batch_size = max(32, int(os.getenv("EMBED_BATCH_SIZE", "96")))
    total = len(chunks)

    for start in range(0, total, batch_size):
        batch = chunks[start : start + batch_size]
        embeddings = embedder.embed([chunk["content"] for chunk in batch])
        chroma_store.add_chunks(repo_id, batch, embeddings)
        done = min(start + batch_size, total)
        logger.info("Embedded %s/%s chunks", done, total)
        if on_progress is not None:
            on_progress(done, total)


async def ingest_repo(repo_url: str, repo_id: UUID) -> tuple[dict, list[dict]]:
    """Clone, build graph, and collect chunks. Embedding is intentionally separate."""
    with tempfile.TemporaryDirectory(prefix="storyteller_") as tmp_dir:
        logger.info("Cloning %s", repo_url)
        await asyncio.to_thread(_clone_repo, repo_url, tmp_dir)

        logger.info("Scanning source files")
        files = await asyncio.to_thread(_collect_source_files, tmp_dir)
        logger.info("Building dependency graph from %s files", len(files))
        graph = await asyncio.to_thread(build_graph, tmp_dir, files)
        chunks = await asyncio.to_thread(_collect_chunks, files)
        logger.info(
            "Collected %s code chunks (cap %s) for repo %s",
            len(chunks),
            MAX_EMBED_CHUNKS,
            repo_id,
        )
        return graph, chunks
