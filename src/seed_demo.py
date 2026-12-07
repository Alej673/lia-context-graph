import os
import sys
from pathlib import Path
from lia_memory_ingestor import collect_lia_subsystems  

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
            "path": Path(custom_lia) if custom_lia else Path(r"C:\Users\ACER\Desktop\Documentos\Proyecto de IA\L-IA"),
            "session_id": "sess_lia_architecture",
            "session_title": "L-IA Hybrid Local-Cloud Assistant Evolution",
            "max_commits": 25,
        },
        {
            "path": Path(os.getenv("BASTONES_REPO_PATH", r"C:\laragon\www\sistema-bastones")),
            "session_id": "sess_titi_val_erp",
            "session_title": "Arte Titi_Val Built-to-Order MiniERP (Laravel 13)",
            "max_commits": 20,
        },
        {
            "path": Path(os.getenv("UE5_REPO_PATH", r"C:\Users\ACER\Documents\Unreal Projects\MyProject1")),
            "session_id": "sess_ue5_tactical_ai",
            "session_title": "UE5.7 C++ Tactical AI & Memory Perception Demo",
            "max_commits": 15,
        },
        {
            "path": Path(os.getenv("PORTFOLIO_REPO_PATH", r"C:\Users\ACER\Desktop\programar\Landig Page Profesional")),
            "session_id": "sess_portfolio_site",
            "session_title": "Developer Portfolio & Case Studies",
            "max_commits": 15,
        },
        {
            "path": Path(os.getenv("NOTAS_REPO_PATH", r"C:\Users\ACER\Desktop\programar\Nueva carpeta\Factura VF")),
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


def _pick_real_repo_files(
    engine: ContextGraphEngine,
    repo_name: str,
    preferred_substrings: list[str],
    limit: int = 2,
) -> list[str]:
    """
    Resolves real ingested file paths inside `repo_name` matching preferred substrings,
    falling back to the top hotspots of that repo so no orphan File nodes are ever created.
    """
    rows = engine._run(
        """
        MATCH (f:File)-[:BELONGS_TO]->(r:Repository {name: $repo_name})
        RETURN f.path AS path
        """,
        {"repo_name": repo_name},
    )
    all_paths = [r["path"] for r in rows]
    if not all_paths:
        return []

    matched: list[str] = []
    for needle in preferred_substrings:
        needle_low = needle.lower()
        for p in all_paths:
            if needle_low in p.lower() and p not in matched:
                matched.append(p)
                if len(matched) >= limit:
                    return matched

    # Fallback to top hotspots if specific substrings weren't found
    for h in engine.get_file_hotspots(repo_name, limit=limit):
        if h["file"] not in matched:
            matched.append(h["file"])
            if len(matched) >= limit:
                break
    return matched


def seed_architectural_decisions(engine: ContextGraphEngine) -> int:
    """
    Records real engineering decisions across all ingested repositories and demonstrates
    non-contradictory decision evolution via [:SUPERSEDES].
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
    ]

    # Dynamic repo-grounded decisions (only anchored if the repo was ingested)
    repo_specs = [
        # Arte Titi_Val (sistema-bastones)
        {
            "repo": "sistema-bastones",
            "decision_id": "dec_07_single_profit_margin",
            "session_id": "sess_titi_val_erp",
            "title": "Unified single profit-margin pricing engine",
            "rationale": (
                "Compute custom baton quotes using a single unified profit margin and "
                "fractional Kardex raw-material tracking rather than split wholesale/retail tiers."
            ),
            "hints": ["cotizacion", "producto", "insumo", "kardex", "controller", "model"],
        },
        {
            "repo": "sistema-bastones",
            "decision_id": "dec_08_built_to_order_showcase",
            "session_id": "sess_titi_val_erp",
            "title": "Built-to-order quoting workflow (no public checkout gateway)",
            "rationale": (
                "Public showcase submits custom manufacturing quotes directly into the "
                "internal workshop pipeline instead of an automated shopping cart."
            ),
            "hints": ["web.php", "contacto", "home", "vitrina", "blade.php"],
        },
        # Unreal Engine 5.7 C++ Tactical AI (MyProject1)
        {
            "repo": "MyProject1",
            "decision_id": "dec_09_ue5_cpp_damage_perception",
            "session_id": "sess_ue5_tactical_ai",
            "title": "Native C++ UAIPerception & damage stimulus pipeline",
            "rationale": (
                "Bind sight and damage stimuli inside AAIController C++ to feed the "
                "6-branch Behavior Tree Blackboard without Blueprint tick overhead."
            ),
            "hints": ["AICharacter", "AIController", "MyProject1.cpp", ".cpp", ".h"],
        },
        {
            "repo": "MyProject1",
            "decision_id": "dec_10_ue5_memory_tracking_no_eqs",
            "session_id": "sess_ue5_tactical_ai",
            "title": "Last-known coordinate memory pursuit (EQS disabled)",
            "rationale": (
                "Use perception memory decay to dispatch AI units to the player's last "
                "sighted coordinate instead of running expensive runtime EQS queries."
            ),
            "hints": ["Behavior", "Controller", "Character", ".uproject"],
        },
        # Portfolio Site (Landig Page Profesional / Alej673.github.io)
        {
            "repo": "Landig Page Profesional",
            "decision_id": "dec_11_static_case_study_architecture",
            "session_id": "sess_portfolio_site",
            "title": "Zero-backend static portfolio hosted on GitHub Pages",
            "rationale": (
                "Serve interactive technical case studies and architecture diagrams as "
                "pure static HTML/CSS/JS assets with zero server maintenance."
            ),
            "hints": ["index.html", "proyecto-", ".js", ".css"],
        },
        # Automated Sales Notes Generator (Factura VF / generador-notas-venta)
        {
            "repo": "Factura VF",
            "decision_id": "dec_12_client_side_pdf_generation",
            "session_id": "sess_sales_notes",
            "title": "100% client-side sales note & invoice PDF rendering",
            "rationale": (
                "Generate itemized receipts and tax totals locally in the browser so "
                "sensitive merchant billing data never leaves the client machine."
            ),
            "hints": ["index.html", ".js", ".css"],
        },
    ]

    for spec in repo_specs:
        files = _pick_real_repo_files(engine, spec["repo"], spec["hints"], limit=2)
        if files:
            decisions.append(
                {
                    "decision_id": spec["decision_id"],
                    "session_id": spec["session_id"],
                    "title": spec["title"],
                    "rationale": spec["rationale"],
                    "target_files": files,
                }
            )

    for dec in decisions:
        engine.record_decision(
            decision_id=dec["decision_id"],
            session_id=dec["session_id"],
            title=dec["title"],
            rationale=dec["rationale"],
            target_files=dec["target_files"],
        )

    total_recorded = len(decisions)

    # Demonstrate non-contradictory decision evolution on L-IA via [:SUPERSEDES]
    lia_files = _pick_real_repo_files(
        engine, "L-IA", ["api.py", "core/intenciones.py", "cerebro.py"], limit=2
    )
    if lia_files:
        engine.record_decision(
            decision_id="dec_06a_lia_monolithic_python_loop",
            session_id="sess_lia_architecture",
            title="Monolithic Python-only inference and filesystem polling",
            rationale=(
                "Initial prototype handled all model calls and workspace file scans "
                "synchronously inside a single Python process."
            ),
            target_files=lia_files,
        )
        engine.supersede_decision(
            old_decision_id="dec_06a_lia_monolithic_python_loop",
            new_decision_id="dec_06_lia_semaforo_routing",
            session_id="sess_lia_architecture",
            title="Hybrid Semaforo task routing (Local Ollama vs Cloud Gemini)",
            rationale=(
                "Route routine OS/regex intents to local Ollama (6GB VRAM) and delegate "
                "heavy reasoning to Gemini cloud APIs while offloading Git/file sensors to Go."
            ),
            reason="Replaced monolithic Python loop to eliminate VRAM spikes and filesystem scan latency",
            target_files=lia_files,
        )
        total_recorded += 2

    return total_recorded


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
    print(f"[OK] Recorded {dec_count} architectural decisions (including [:SUPERSEDES] history)")

    lia_subsystems = collect_lia_subsystems()
    sub_items = sum(engine.upsert_subsystem(sub, repo_name="L-IA") for sub in lia_subsystems)
    print(f"[OK] Persisted {len(lia_subsystems)} L-IA subsystems ({sub_items} subsystem items)")

    graph = engine.export_full_graph()
    print(f"\n=== GRAPH SUMMARY ({db_path.name}) ===")
    print(f"Total Nodes: {len(graph['nodes'])} | Total Edges: {len(graph['links'])}")

    print("\n=== SAMPLE BLAST RADIUS: api.py (L-IA) ===")
    blast_lia = engine.get_blast_radius("api.py")
    print("Coupled files:", [f["file"] for f in blast_lia["coupled_files"]])
    print("Active decisions (superseded excluded):", [d["title"] for d in blast_lia["active_decisions"]])

    print("\n=== SAMPLE LLM PROMPT CONTEXT (ES - L-IA) ===")
    print(engine.build_prompt_context("L-IA", focus_file="api.py", lang="es"))

    engine.close()


if __name__ == "__main__":
    main()