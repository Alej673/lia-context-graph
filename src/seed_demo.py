import os
import sys
from pathlib import Path

# Allow running both as `python src/seed_demo.py` and `python -m src.seed_demo`
SRC_DIR = Path(__file__).resolve().parent
if str(SRC_DIR) not in sys.path:
    sys.path.insert(0, str(SRC_DIR))

from graph_engine import ContextGraphEngine
from git_ingestor import ingest_git_repo


def discover_local_repos(project_root: Path) -> list[dict]:
    """
    Finds available local Git repositories to ingest real commit history.
    Always includes the current hackathon repository and safely skips missing external paths.
    """
    parent_dir = project_root.parent
    custom_lia = os.getenv("LIA_REPO_PATH")

    candidates = [
        {
            "path": project_root,
            "session_id": "sess_hackathon_core",
            "session_title": "Relate by Neo4j Hackathon Core Sprint",
            "max_commits": 20,
        },
        {
            "path": Path(custom_lia) if custom_lia else parent_dir / "Proyecto de IA" / "L-IA",
            "session_id": "sess_lia_architecture",
            "session_title": "L-IA Hybrid Local-Cloud Assistant Evolution",
            "max_commits": 25,
        },
        {
            "path": Path(os.getenv("BASTONES_REPO_PATH", parent_dir / "sistema-bastones")),
            "session_id": "sess_titi_val_erp",
            "session_title": "Arte Titi_Val Built-to-Order MiniERP (Laravel 13)",
            "max_commits": 20,
        },
        {
            "path": Path(os.getenv("UE5_REPO_PATH", parent_dir / "UE5-Tactical-AI-Combat-Demo")),
            "session_id": "sess_ue5_tactical_ai",
            "session_title": "UE5.7 C++ Tactical AI & EQS Combat",
            "max_commits": 15,
        },
        {
            "path": Path(os.getenv("PORTFOLIO_REPO_PATH", parent_dir / "Alej673.github.io")),
            "session_id": "sess_portfolio_site",
            "session_title": "Developer Portfolio & Case Studies",
            "max_commits": 15,
        },
        {
            "path": Path(os.getenv("NOTAS_REPO_PATH", parent_dir / "generador-notas-venta")),
            "session_id": "sess_sales_notes",
            "session_title": "Automated Sales Notes Generator",
            "max_commits": 15,
        },
    ]

    found = []
    for item in candidates:
        repo_path = item["path"].resolve()
        if (repo_path / ".git").exists():
            found.append({**item, "path": str(repo_path)})
    return found


def seed_architectural_decisions(engine: ContextGraphEngine) -> int:
    """
    Records real engineering decisions and links them to key source files
    so Blast Radius queries surface active architectural guardrails.
    """
    decisions = [
        {
            "decision_id": "dec_01_single_file_relate",
            "session_id": "sess_hackathon_core",
            "title": "Single-file Relate DB persistence (data/lia_graph.rl)",
            "rationale": (
                "Use embedded single-file storage instead of external Docker/server instances "
                "for zero-friction reproducibility and portable local state."
            ),
            "target_files": ["src/graph_engine.py", "src/git_ingestor.py"],
        },
        {
            "decision_id": "dec_02_idempotent_merge",
            "session_id": "sess_hackathon_core",
            "title": "Strict MERGE idempotency with thread-safe locking",
            "rationale": (
                "Prevent duplicate nodes/edges across repeated Git ingestions and protect "
                "concurrent FastAPI reads using threading.Lock."
            ),
            "target_files": ["src/graph_engine.py", "web/app.py"],
        },
        {
            "decision_id": "dec_03_port_isolation_8090",
            "session_id": "sess_hackathon_core",
            "title": "Isolate HUD visualizer on port 8090",
            "rationale": (
                "Avoid port 8000 collisions with local Laravel/FastAPI services running "
                "on the same workstation."
            ),
            "target_files": ["web/app.py", "web/index.html"],
        },
        {
            "decision_id": "dec_04_token_budget_guardrail",
            "session_id": "sess_hackathon_core",
            "title": "Compact <200-token context serialization for local LLMs",
            "rationale": (
                "Cap graph prompt injection under 200 tokens to preserve num_ctx=4096 "
                "headroom on local 6GB VRAM models (Gemma 2 9B)."
            ),
            "target_files": ["src/graph_engine.py"],
        },
        {
            "decision_id": "dec_05_read_only_cypher_api",
            "session_id": "sess_hackathon_core",
            "title": "Restrict live web Cypher endpoint to read-only MATCH queries",
            "rationale": (
                "Allow judges to run live graph queries in the HUD without risking "
                "accidental mutation or deletion of persisted nodes."
            ),
            "target_files": ["web/app.py", "web/static/app.js"],
        },
        {
            "decision_id": "dec_06_lia_semaforo_routing",
            "session_id": "sess_lia_architecture",
            "title": "Hybrid Semaforo task routing (Local Ollama vs Cloud Gemini)",
            "rationale": (
                "Route routine OS and quick queries to local models while delegating "
                "heavy reasoning workloads to cloud APIs."
            ),
            "target_files": ["api.py", "core/intenciones.py"],
        },
    ]

    for dec in decisions:
        engine.record_decision(
            decision_id=dec["decision_id"],
            session_id=dec["session_id"],
            title=dec["title"],
            rationale=dec["rationale"],
            target_files=dec["target_files"],
        )
    return len(decisions)


def main() -> None:
    project_root = SRC_DIR.parent
    db_path = project_root / "data" / "lia_graph.rl"

    engine = ContextGraphEngine(str(db_path))
    repos = discover_local_repos(project_root)

    total_commits = 0
    for repo in repos:
        count = ingest_git_repo(
            repo_path=repo["path"],
            engine=engine,
            session_id=repo["session_id"],
            session_title=repo["session_title"],
            max_commits=repo["max_commits"],
        )
        total_commits += count
        print(f"[OK] Ingested {count} commits from {Path(repo['path']).name}")

    dec_count = seed_architectural_decisions(engine)
    print(f"[OK] Recorded {dec_count} architectural decisions")

    graph = engine.export_full_graph()
    print(f"\n=== GRAPH SUMMARY ({db_path.name}) ===")
    print(f"Total Nodes: {len(graph['nodes'])} | Total Edges: {len(graph['links'])}")

    print("\n=== SAMPLE BLAST RADIUS: src/graph_engine.py ===")
    blast = engine.get_blast_radius("src/graph_engine.py")
    print("Coupled files:", [f["file"] for f in blast["coupled_files"]])
    print("Active decisions:", [d["title"] for d in blast["active_decisions"]])

    print("\n=== SAMPLE LLM PROMPT CONTEXT (EN) ===")
    print(engine.build_prompt_context("lia-context-graph", focus_file="src/graph_engine.py", lang="en"))

    engine.close()


if __name__ == "__main__":
    main()