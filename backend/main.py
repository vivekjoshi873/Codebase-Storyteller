import env_config  # noqa: F401 — load .env before other backend imports

import asyncio
import json
import logging
import os
import traceback
from uuid import UUID

from fastapi import BackgroundTasks, Depends, FastAPI, HTTPException, Query, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, PlainTextResponse, StreamingResponse
from sqlalchemy import desc, select
from sqlalchemy.ext.asyncio import AsyncSession

from sqlalchemy import text

from database import AsyncSessionLocal, Base, engine, get_db
from chroma_store import get_chroma_store
from ingest import embed_chunks, ingest_repo
from models import Chunk, Repo
from query import stream_answer
from schemas import IngestRequest, IngestResponse, RepoStatusResponse

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)

app = FastAPI(title="Codebase Storyteller", docs_url="/docs", redoc_url=None)

_cors_origins = env_config.cors_origins()
_allow_credentials = "*" not in _cors_origins
logger.info("CORS origins: %s (credentials=%s)", _cors_origins, _allow_credentials)
app.add_middleware(
    CORSMiddleware,
    allow_origins=_cors_origins,
    # Always accept Vercel preview + production URLs even if CORS_ORIGINS is narrow.
    allow_origin_regex=None if "*" in _cors_origins else r"https://.*\.vercel\.app",
    allow_credentials=_allow_credentials,
    allow_methods=["*"],
    allow_headers=["*"],
    expose_headers=["*"],
)


@app.exception_handler(Exception)
async def debug_exception_handler(request: Request, exc: Exception):
    if isinstance(exc, HTTPException):
        raise exc
    logger.exception("Unhandled error on %s", request.url.path)
    payload: dict[str, str] = {"error": "Internal server error"}
    if not env_config.is_production():
        payload["error"] = str(exc)
        payload["detail"] = traceback.format_exc()
    return JSONResponse(status_code=500, content=payload)


def _repo_name_from_url(url: str) -> str:
    cleaned = url.rstrip("/").replace(".git", "")
    parts = cleaned.split("/")
    if len(parts) >= 2:
        return f"{parts[-2]}/{parts[-1]}"
    return parts[-1] if parts else url


def _parse_graph(graph_json: str | None) -> dict:
    if not graph_json:
        return {"nodes": [], "edges": []}
    try:
        return json.loads(graph_json)
    except json.JSONDecodeError:
        logger.warning("Invalid graph JSON found in database")
        return {"nodes": [], "edges": []}


async def _set_repo_progress(repo_id: UUID, progress: str | None, status: str | None = None) -> None:
    async with AsyncSessionLocal() as db:
        repo = await db.get(Repo, repo_id)
        if repo is None:
            return
        repo.progress = progress
        if status is not None:
            repo.status = status
        await db.commit()


async def _run_ingest_job(repo_id: UUID, repo_url: str) -> None:
    chunks: list[dict] = []
    async with AsyncSessionLocal() as db:
        repo = await db.get(Repo, repo_id)
        if repo is None:
            logger.warning("Skipping ingest for missing repo %s", repo_id)
            return

        try:
            repo.progress = "Cloning repository…"
            await db.commit()

            graph, chunks = await ingest_repo(repo_url, repo_id)

            db.add_all(
                [
                    Chunk(
                        repo_id=repo_id,
                        filepath=chunk["filepath"],
                        content=chunk["content"],
                        chunk_index=chunk["chunk_index"],
                    )
                    for chunk in chunks
                ]
            )

            # Unlock the workspace as soon as the graph exists.
            repo.status = "ready"
            repo.graph_json = json.dumps(graph)
            repo.progress = (
                f"Graph ready. Indexing 0/{len(chunks)} chunks for chat…"
                if chunks
                else "Graph ready."
            )
            await db.commit()
        except Exception as exc:
            logger.exception("Ingest failed for %s", repo_url)
            repo.status = "failed"
            repo.progress = None
            repo.graph_json = json.dumps({"error": str(exc)})
            await db.commit()
            return

    if not chunks:
        await _set_repo_progress(repo_id, None, status="done")
        return

    loop = asyncio.get_running_loop()

    def on_progress(done: int, total: int) -> None:
        message = f"Indexing {done}/{total} chunks for chat…"
        future = asyncio.run_coroutine_threadsafe(
            _set_repo_progress(repo_id, message, status="ready"),
            loop,
        )
        try:
            future.result(timeout=30)
        except Exception:
            logger.exception("Failed to update ingest progress for %s", repo_id)

    try:
        await asyncio.to_thread(embed_chunks, repo_id, chunks, on_progress)
        await _set_repo_progress(repo_id, None, status="done")
        logger.info("Embeddings complete for %s (%s chunks)", repo_url, len(chunks))
    except Exception as exc:
        logger.exception("Embedding failed for %s", repo_url)
        async with AsyncSessionLocal() as db:
            repo = await db.get(Repo, repo_id)
            if repo is None:
                return
            # Keep the graph usable even if indexing fails.
            repo.status = "ready"
            repo.progress = f"Graph ready. Chat indexing failed: {exc}"
            await db.commit()


@app.get("/health")
async def health() -> dict[str, str]:
    return {"status": "ok"}


@app.get("/api/health")
async def api_health() -> dict[str, str]:
    return {"status": "ok"}


@app.on_event("startup")
async def startup() -> None:
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
        await conn.execute(
            text("ALTER TABLE repos ADD COLUMN IF NOT EXISTS progress TEXT")
        )
    if os.getenv("PRELOAD_AI_MODELS", "").lower() in {"1", "true", "yes"}:
        from embedder import preload_embedder

        logger.info("Preloading embedding model and ChromaDB...")
        await asyncio.to_thread(preload_embedder)
        await asyncio.to_thread(get_chroma_store)
    else:
        logger.info("Skipping AI model preload. Set PRELOAD_AI_MODELS=true to enable it.")
    logger.info(
        "Backend ready. LLM key …%s model %s (from %s). POST /api/ingest to analyse a repo.",
        env_config.llm_key_suffix(),
        env_config.llm_model(),
        env_config.ENV_FILE,
    )


@app.post("/api/ingest", response_model=IngestResponse)
async def api_ingest(
    body: IngestRequest,
    background_tasks: BackgroundTasks,
    db: AsyncSession = Depends(get_db),
):
    repo_url = body.url.strip()
    cached_result = await db.execute(
        select(Repo)
        .where(Repo.url == repo_url, Repo.status.in_(["processing", "ready", "done"]))
        .order_by(desc(Repo.created_at))
        .limit(1)
    )
    cached_repo = cached_result.scalar_one_or_none()

    if cached_repo is not None:
        return IngestResponse(
            repo_id=cached_repo.id,
            status=cached_repo.status,
            graph=_parse_graph(cached_repo.graph_json),
        )

    repo = Repo(
        url=repo_url,
        name=_repo_name_from_url(repo_url),
        status="processing",
    )
    db.add(repo)
    await db.commit()
    await db.refresh(repo)
    background_tasks.add_task(_run_ingest_job, repo.id, repo_url)

    return IngestResponse(
        repo_id=repo.id,
        status=repo.status,
        graph={"nodes": [], "edges": []},
    )


@app.get("/api/repo/{repo_id}", response_model=RepoStatusResponse)
async def api_repo_status(repo_id: UUID, db: AsyncSession = Depends(get_db)):
    repo = await db.get(Repo, repo_id)
    if repo is None:
        raise HTTPException(status_code=404, detail="Repository not found")

    graph = _parse_graph(repo.graph_json)
    error = graph.get("error") if repo.status == "failed" else None
    graph_ready = repo.status in {"ready", "done"}
    return RepoStatusResponse(
        repo_id=repo.id,
        status=repo.status,
        graph=graph if graph_ready else {"nodes": [], "edges": []},
        error=error,
        progress=repo.progress,
    )


@app.get("/api/query")
async def api_query(
    q: str = Query(..., min_length=1),
    repo_id: UUID = Query(...),
):
    return StreamingResponse(
        stream_answer(q, repo_id),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )


@app.get("/api/file", response_class=PlainTextResponse)
async def api_file(
    repo_id: UUID = Query(...),
    filepath: str = Query(...),
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(
        select(Chunk)
        .where(Chunk.repo_id == repo_id, Chunk.filepath == filepath)
        .order_by(Chunk.chunk_index)
    )
    chunks = result.scalars().all()

    if not chunks:
        raise HTTPException(status_code=404, detail="File not found for this repository")

    return "\n".join(chunk.content for chunk in chunks)
