import re
import sys
from pathlib import Path

import uvicorn
from fastapi import FastAPI, HTTPException
from fastapi.responses import HTMLResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

ROOT_DIR = Path(__file__).resolve().parent.parent
WEB_DIR = Path(__file__).resolve().parent
sys.path.insert(0, str(ROOT_DIR / "src"))

from graph_engine import ContextGraphEngine  # noqa: E402

app = FastAPI(title="L-IA Context Graph — Relate by Neo4j")
DB_PATH = str(ROOT_DIR / "data" / "lia_graph.rl")

FORBIDDEN_CYPHER = re.compile(
    r"\b(CREATE|MERGE|DELETE|DETACH|SET|REMOVE|DROP)\b", re.IGNORECASE
)

app.mount("/static", StaticFiles(directory=str(WEB_DIR / "static")), name="static")

@app.middleware("http")
async def disable_static_cache(request, call_next):
    response = await call_next(request)
    if request.url.path == "/" or request.url.path.startswith("/static/"):
        response.headers["Cache-Control"] = "no-store, no-cache, must-revalidate, max-age=0"
        response.headers["Pragma"] = "no-cache"
        response.headers["Expires"] = "0"
    return response

class CypherRequest(BaseModel):
    query: str


class MultiFileContextRequest(BaseModel):
    repo_name: str = "L-IA"
    files: list[str] = []
    lang: str = "es"


class SessionTraceRequest(BaseModel):
    session_id: str
    title: str
    repo_name: str = "L-IA"
    files: list[str] = []
    decision_id: str | None = None
    decision_title: str | None = None
    decision_rationale: str | None = None
    supersedes_id: str | None = None


@app.get("/", response_class=HTMLResponse)
def serve_ui():
    return (WEB_DIR / "index.html").read_text(encoding="utf-8")


@app.get("/api/graph")
def get_graph():
    engine = ContextGraphEngine(DB_PATH)
    try:
        return engine.export_full_graph()
    finally:
        engine.close()


@app.get("/api/context/subsystem/{subsystem_id}")
def get_subsystem_context(subsystem_id: str, focus_item: str | None = None, lang: str = "en"):
    engine = ContextGraphEngine(DB_PATH)
    try:
        return {
            "subsystem": subsystem_id,
            "prompt_context": engine.build_subsystem_prompt_context(
                subsystem_id, focus_item=focus_item, lang=lang
            ),
        }
    finally:
        engine.close()


@app.get("/api/context/{repo_name}")
def get_repo_context(repo_name: str, focus_file: str | None = None, lang: str = "en"):
    engine = ContextGraphEngine(DB_PATH)
    try:
        return {
            "repo": repo_name,
            "prompt_context": engine.build_prompt_context(
                repo_name, focus_file=focus_file, lang=lang
            ),
            "hotspots": engine.get_file_hotspots(repo_name),
            "blast_radius": engine.get_blast_radius(focus_file, repo_name=repo_name) if focus_file else None,
        }
    finally:
        engine.close()


@app.post("/api/context/batch")
def get_batch_context(req: MultiFileContextRequest):
    engine = ContextGraphEngine(DB_PATH)
    try:
        seen_files = list(dict.fromkeys(f.strip() for f in req.files if f.strip()))[:4]
        if not seen_files:
            ctx = engine.build_prompt_context(
                req.repo_name, focus_file=None, lang=req.lang
            )
            return {
                "repo": req.repo_name,
                "prompt_context": ctx,
                "files_queried": [],
            }

        blocks = []
        for fpath in seen_files:
            ctx = engine.build_prompt_context(
                req.repo_name, focus_file=fpath, lang=req.lang
            )
            if ctx:
                blocks.append(ctx)

        combined = "\n---\n".join(blocks)
        if len(combined) > 1050:
            combined = combined[:1047] + "..."

        return {
            "repo": req.repo_name,
            "prompt_context": combined,
            "files_queried": seen_files,
        }
    finally:
        engine.close()


@app.post("/api/session/trace")
def record_session_trace(req: SessionTraceRequest):
    engine = ContextGraphEngine(DB_PATH)
    try:
        engine.register_session(req.session_id, req.title)
        clean_files = list(dict.fromkeys(f.strip() for f in req.files if f.strip()))
        if clean_files:
            engine._run(
                """
                MERGE (s:Session {id: $sid})
                WITH s
                UNWIND $paths AS path
                MERGE (f:File {path: path})
                MERGE (s)-[:TOUCHED]->(f)
                WITH f
                MATCH (r:Repository {name: $repo})
                MERGE (r)-[:CONTAINS]->(f)
                """,
                {"sid": req.session_id, "paths": clean_files, "repo": req.repo_name},
            )
        if req.decision_id and req.decision_title:
            engine.record_decision(
                decision_id=req.decision_id,
                title=req.decision_title,
                rationale=req.decision_rationale or "",
                repo_name=req.repo_name,
                related_files=clean_files,
                supersedes_id=req.supersedes_id,
            )
        return {
            "status": "ok",
            "session_id": req.session_id,
            "files_linked": len(clean_files),
        }
    finally:
        engine.close()


@app.post("/api/cypher")
def run_readonly_cypher(req: CypherRequest):
    q = req.query.strip()
    if FORBIDDEN_CYPHER.search(q):
        raise HTTPException(
            status_code=400,
            detail="Only read-only MATCH queries are allowed in the UI.",
        )
    engine = ContextGraphEngine(DB_PATH)
    try:
        return {"rows": engine._run(q)}
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    finally:
        engine.close()


if __name__ == "__main__":
    uvicorn.run("app:app", host="127.0.0.1", port=8090, reload=True, app_dir=str(WEB_DIR))