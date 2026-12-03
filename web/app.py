import sys
from pathlib import Path
import uvicorn
from fastapi import FastAPI, HTTPException
from fastapi.responses import HTMLResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

ROOT_DIR = Path(__file__).resolve().parent.parent
WEB_DIR = ROOT_DIR / "web"
sys.path.insert(0, str(ROOT_DIR / "src"))

from graph_engine import ContextGraphEngine  # noqa: E402

app = FastAPI(title="L-IA Context Graph — Relate by Neo4j")
DB_PATH = str(ROOT_DIR / "data" / "lia_graph.rl")

# Mount static assets directory (CSS / JS)
app.mount("/static", StaticFiles(directory=str(WEB_DIR / "static")), name="static")


class CypherRequest(BaseModel):
    query: str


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

@app.get("/api/context/{repo_name}")
def get_repo_context(repo_name: str, focus_file: str | None = None, lang: str = "en"):
    engine = ContextGraphEngine(DB_PATH)
    try:
        return {
            "repo": repo_name,
            "prompt_context": engine.build_prompt_context(repo_name, focus_file=focus_file, lang=lang),
            "hotspots": engine.get_file_hotspots(repo_name),
            "blast_radius": engine.get_blast_radius(focus_file) if focus_file else None,
        }
    finally:
        engine.close()

@app.post("/api/cypher")
def run_readonly_cypher(req: CypherRequest):
    q = req.query.strip()
    forbidden = ("CREATE", "MERGE", "DELETE", "DETACH", "SET", "REMOVE", "DROP")
    if any(word in q.upper() for word in forbidden):
        raise HTTPException(status_code=400, detail="Only read-only MATCH queries are allowed in the UI.")
    engine = ContextGraphEngine(DB_PATH)
    try:
        return {"rows": engine._run(q)}
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    finally:
        engine.close()


if __name__ == "__main__":
    uvicorn.run("app:app", host="127.0.0.1", port=8090, reload=True, app_dir=str(WEB_DIR))