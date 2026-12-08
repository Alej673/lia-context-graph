import subprocess
import sys
from pathlib import Path
import pytest

ROOT_DIR = Path(__file__).resolve().parents[1]
SRC_DIR = ROOT_DIR / "src"
if str(SRC_DIR) not in sys.path:
    sys.path.insert(0, str(SRC_DIR))

from graph_engine import ContextGraphEngine
from git_ingestor import ingest_git_repo


@pytest.fixture
def engine(tmp_path: Path):
    db_file = tmp_path / "test_graph.rl"
    eng = ContextGraphEngine(str(db_file))
    yield eng
    eng.close()


def test_merge_idempotency(engine: ContextGraphEngine):
    """Recording identical sessions, commits, and files twice must not create duplicates."""
    for _ in range(2):
        engine.register_session("sess_01", "Core Sprint", "Test idempotency")
        engine.link_session_repo("sess_01", "demo-repo", branch="main")
        engine.record_commit(
            session_id="sess_01",
            repo_name="demo-repo",
            commit_hash="abc1234",
            message="feat: initial engine",
            timestamp="2026-12-04T10:00:00+00:00",
            files=["src/engine.py", "src/utils.py"],
        )

    graph = engine.export_full_graph()
    # Expected: 1 Session, 1 Repository, 1 Commit, 1 Folder (src), 2 Files = 6 nodes
    assert len(graph["nodes"]) == 6
    groups = [n["group"] for n in graph["nodes"]]
    assert groups.count("Session") == 1
    assert groups.count("Repository") == 1
    assert groups.count("Commit") == 1
    assert groups.count("Folder") == 1
    assert groups.count("File") == 2


def test_disk_persistence_across_reconnections(tmp_path: Path):
    """Data persisted in single-file .rl mode must survive closing and reopening."""
    db_file = tmp_path / "persisted.rl"

    eng1 = ContextGraphEngine(str(db_file))
    eng1.register_session("sess_persist", "Persistence Check")
    eng1.link_session_repo("sess_persist", "lia-context-graph")
    eng1.record_commit(
        "sess_persist",
        "lia-context-graph",
        "111aaaa",
        "feat: persist graph",
        "2026-12-04T11:00:00+00:00",
        ["src/graph_engine.py"],
    )
    eng1.record_decision(
        "dec_single_file",
        "sess_persist",
        "Single-file Relate mode",
        "Zero-friction portability",
        ["src/graph_engine.py"],
    )
    eng1.close()

    assert db_file.exists()

    eng2 = ContextGraphEngine(str(db_file))
    try:
        impact = eng2.get_file_impact("src/graph_engine.py")
        assert len(impact) == 1
        assert "feat: persist graph" in impact[0]["commits"]
        assert "Single-file Relate mode" in impact[0]["decisions"]
    finally:
        eng2.close()


def test_blast_radius_two_hop_cooccurrence(engine: ContextGraphEngine):
    """2-hop Blast Radius must detect co-modified files and active architectural guardrails."""
    engine.register_session("sess_br", "Blast Radius Test")
    engine.link_session_repo("sess_br", "lia-context-graph")

    engine.record_commit(
        "sess_br",
        "lia-context-graph",
        "c100001",
        "feat: core + api",
        "2026-12-04T12:00:00+00:00",
        ["src/graph_engine.py", "web/app.py"],
    )
    engine.record_commit(
        "sess_br",
        "lia-context-graph",
        "c100002",
        "fix: core + api + ui",
        "2026-12-04T12:30:00+00:00",
        ["src/graph_engine.py", "web/app.py", "web/static/app.js"],
    )
    engine.record_decision(
        "dec_lock",
        "sess_br",
        "Thread-safe lock",
        "Protect concurrent FastAPI requests",
        ["src/graph_engine.py"],
    )

    blast = engine.get_blast_radius("src/graph_engine.py")
    assert blast["target_file"] == "src/graph_engine.py"

    coupled_map = {item["file"]: item["co_commits"] for item in blast["coupled_files"]}
    assert coupled_map["web/app.py"] == 2
    assert coupled_map["web/static/app.js"] == 1

    decision_ids = [d["id"] for d in blast["active_decisions"]]
    assert "dec_lock" in decision_ids


def test_file_hotspots_ranking(engine: ContextGraphEngine):
    """Hotspots query must rank files by commit and decision frequency."""
    engine.register_session("sess_hs", "Hotspot Test")
    engine.link_session_repo("sess_hs", "repo-hs")

    engine.record_commit("sess_hs", "repo-hs", "h1", "c1", "2026-12-04T13:00:00+00:00", ["hot.py", "cold.py"])
    engine.record_commit("sess_hs", "repo-hs", "h2", "c2", "2026-12-04T13:10:00+00:00", ["hot.py"])

    hotspots = engine.get_file_hotspots("repo-hs", limit=5)
    assert hotspots[0]["file"] == "hot.py"
    assert hotspots[0]["commit_count"] == 2
    assert hotspots[1]["file"] == "cold.py"
    assert hotspots[1]["commit_count"] == 1


def test_build_prompt_context_compact_and_bilingual(engine: ContextGraphEngine):
    """Prompt context must stay compact (<200 words) and support both EN and ES."""
    engine.register_session("sess_ctx", "Context Budget Test")
    engine.link_session_repo("sess_ctx", "lia-context-graph")
    engine.record_commit(
        "sess_ctx",
        "lia-context-graph",
        "ctx001",
        "feat: router",
        "2026-12-04T14:00:00+00:00",
        ["core/intenciones.py", "api.py"],
    )
    engine.record_decision(
        "dec_vram",
        "sess_ctx",
        "Cap context budget",
        "Preserve num_ctx=4096 headroom on 6GB VRAM",
        ["core/intenciones.py"],
    )

    ctx_en = engine.build_prompt_context("lia-context-graph", focus_file="core/intenciones.py", lang="en")
    ctx_es = engine.build_prompt_context("lia-context-graph", focus_file="core/intenciones.py", lang="es")

    assert "[CONNECTED GRAPH CONTEXT | Repo: lia-context-graph]" in ctx_en
    assert "Blast Radius for [core/intenciones.py]:" in ctx_en
    assert "[CONTEXTO CONECTADO DE GRAFO | Repo: lia-context-graph]" in ctx_es
    assert "Radio de Impacto para [core/intenciones.py]:" in ctx_es
    # Ensure compact token budget suitable for local 4096-context LLMs
    assert len(ctx_en.split()) < 180


def test_git_ingestor_filters_noise_files(engine: ContextGraphEngine, tmp_path: Path):
    """Real Git ingestion must capture clean source files and ignore .pyc/__pycache__."""
    repo_dir = tmp_path / "mini_repo"
    repo_dir.mkdir()

    subprocess.run(["git", "init"], cwd=repo_dir, check=True, capture_output=True)
    subprocess.run(["git", "config", "user.email", "test@example.com"], cwd=repo_dir, check=True)
    subprocess.run(["git", "config", "user.name", "Test Dev"], cwd=repo_dir, check=True)

    (repo_dir / "main.py").write_text("print('hello relate')", encoding="utf-8")
    cache_dir = repo_dir / "__pycache__"
    cache_dir.mkdir()
    (cache_dir / "main.cpython-310.pyc").write_bytes(b"\x00\x01\x02")

    subprocess.run(["git", "add", "."], cwd=repo_dir, check=True)
    subprocess.run(["git", "commit", "-m", "feat: add main and cache"], cwd=repo_dir, check=True, capture_output=True)

    count = ingest_git_repo(
        repo_path=str(repo_dir),
        engine=engine,
        session_id="sess_git_test",
        session_title="Git Ingestor Unit Test",
        max_commits=5,
    )
    assert count == 1

    graph = engine.export_full_graph()
    file_paths = [n["raw_id"] for n in graph["nodes"] if n["group"] == "File"]
    assert "main.py" in file_paths
    assert not any(p.endswith(".pyc") for p in file_paths)

def test_supersede_decision_lifecycle(engine: ContextGraphEngine):
    """Superseded decisions must be excluded from LLM prompt context & active Blast Radius while remaining traceable in full graph exports."""
    engine.register_session("sess_evo", "Architecture Evolution Test")
    engine.link_session_repo("sess_evo", "L-IA")
    engine.record_commit(
        "sess_evo",
        "L-IA",
        "evo001",
        "feat: router and voice",
        "2026-12-05T10:00:00+00:00",
        ["api.py", "core/intenciones.py"],
    )

    engine.record_decision(
        "dec_old_monolith",
        "sess_evo",
        "Monolithic Python loop",
        "Single-process polling",
        ["api.py", "core/intenciones.py"],
    )

    result = engine.supersede_decision(
        old_decision_id="dec_old_monolith",
        new_decision_id="dec_new_semaforo",
        session_id="sess_evo",
        title="Hybrid Semaforo routing + Go sensors",
        rationale="Offload sensors to Go and split local/cloud inference",
        reason="Eliminated VRAM spikes and filesystem scan latency",
        target_files=["api.py", "core/intenciones.py"],
    )
    assert result["status"] == "active"

    # 1) Blast radius must expose ONLY the active guardrail
    blast = engine.get_blast_radius("api.py")
    active_ids = [d["id"] for d in blast["active_decisions"]]
    assert "dec_new_semaforo" in active_ids
    assert "dec_old_monolith" not in active_ids

    # 2) Prompt context injected into LLMs must never leak superseded decisions
    prompt_ctx = engine.build_prompt_context("L-IA", focus_file="api.py", lang="en")
    assert "Hybrid Semaforo routing + Go sensors" in prompt_ctx
    assert "Monolithic Python loop" not in prompt_ctx

    # 3) Full graph export must preserve both nodes and the [:SUPERSEDES] edge for auditability
    graph = engine.export_full_graph()
    decisions_by_id = {n["raw_id"]: n for n in graph["nodes"] if n["group"] == "Decision"}
    assert decisions_by_id["dec_old_monolith"]["status"] == "superseded"
    assert decisions_by_id["dec_new_semaforo"]["status"] == "active"

    supersedes_edges = [
        l for l in graph["links"]
        if l["type"] == "SUPERSEDES"
        and l["source"] == "Decision:dec_new_semaforo"
        and l["target"] == "Decision:dec_old_monolith"
    ]
    assert len(supersedes_edges) == 1
    assert "VRAM spikes" in supersedes_edges[0]["reason"]


def test_repository_isolation_for_shared_filenames(engine: ContextGraphEngine):
    """Blast radius, hotspots, and prompt context must never leak across repos sharing README.md or index.html."""
    engine.register_session("sess_a", "UE5 Tactical AI")
    engine.link_session_repo("sess_a", "MyProject1")
    engine.record_commit(
        "sess_a",
        "MyProject1",
        "ue5_01",
        "feat: ue5 readme and controller",
        "2026-12-06T10:00:00+00:00",
        ["README.md", "Source/AIController.cpp"],
    )

    engine.register_session("sess_b", "Bastones ERP")
    engine.link_session_repo("sess_b", "sistema-bastones")
    engine.record_commit(
        "sess_b",
        "sistema-bastones",
        "erp_01",
        "feat: erp routes and sitemap",
        "2026-12-06T11:00:00+00:00",
        ["README.md", "routes/web.php", "public/sitemap.xml"],
    )

    engine.register_session("sess_port", "Portfolio")
    engine.link_session_repo("sess_port", "PortfolioSite")
    engine.record_commit(
        "sess_port",
        "PortfolioSite",
        "port_01",
        "feat: portfolio landing",
        "2026-12-06T12:00:00+00:00",
        ["index.html"],
    )
    engine.record_decision(
        "dec_portfolio",
        "sess_port",
        "Static portfolio on GitHub Pages",
        "Serve pure static HTML/JS",
        ["index.html"],
    )

    engine.register_session("sess_inv", "Sales Notes")
    engine.link_session_repo("sess_inv", "Factura VF")
    engine.record_commit(
        "sess_inv",
        "Factura VF",
        "inv_01",
        "feat: invoice renderer",
        "2026-12-06T13:00:00+00:00",
        ["index.html", "invoice.js"],
    )
    engine.record_decision(
        "dec_invoice",
        "sess_inv",
        "Client-side PDF rendering",
        "Keep billing data local",
        ["index.html"],
    )

    blast_ue5 = engine.get_blast_radius("README.md", repo_name="MyProject1")
    coupled_ue5 = [c["file"] for c in blast_ue5["coupled_files"]]
    assert coupled_ue5 == ["Source/AIController.cpp"]
    assert "routes/web.php" not in coupled_ue5
    assert "public/sitemap.xml" not in coupled_ue5

    blast_inv = engine.get_blast_radius("index.html", repo_name="Factura VF")
    inv_dec_ids = [d["id"] for d in blast_inv["active_decisions"]]
    assert inv_dec_ids == ["dec_invoice"]

    hotspots_inv = {h["file"]: h for h in engine.get_file_hotspots("Factura VF")}
    assert hotspots_inv["index.html"]["commit_count"] == 1
    assert hotspots_inv["index.html"]["decision_count"] == 1

    ctx_inv = engine.build_prompt_context("Factura VF", focus_file="index.html", lang="en")
    assert "Client-side PDF rendering" in ctx_inv
    assert "Static portfolio on GitHub Pages" not in ctx_inv


def test_build_subsystem_prompt_context_bilingual(engine: ContextGraphEngine):
    """Subsystem prompt context must render compact EN/ES blocks with connected artifacts and counts."""
    engine.register_session("sess_sub", "Subsystem Test")
    engine.link_session_repo("sess_sub", "L-IA")
    engine.upsert_subsystem(
        {
            "id": "RAG-Memory",
            "label": "ChromaDB Vector RAG",
            "relation": "RECALLS",
            "description_en": "Semantic retrieval holding 2 documents and 42 vector chunks.",
            "description_es": "Recuperación semántica con 2 documentos y 42 chunks vectoriales.",
            "children": [
                {
                    "id": "rag:doc_1",
                    "label": "Architecture.docx",
                    "group": "Artifact",
                    "item_count": 30,
                    "meta": "30 chunks",
                    "description_en": "Core architecture specification (30 chunks).",
                    "description_es": "Especificación de arquitectura (30 chunks).",
                },
                {
                    "id": "rag:rule_1",
                    "label": "L2 Threshold 0.85",
                    "group": "Decision",
                    "item_count": 0,
                    "meta": "Reject low-similarity vector hits.",
                    "description_en": "Reject low-similarity vector hits.",
                    "description_es": "Rechaza resultados vectoriales de baja similitud.",
                },
            ],
        },
        repo_name="L-IA",
    )

    ctx_en = engine.build_subsystem_prompt_context("RAG-Memory", focus_item="rag:doc_1", lang="en")
    ctx_es = engine.build_subsystem_prompt_context("RAG-Memory", focus_item="rag:doc_1", lang="es")

    assert "[CONNECTED SUBSYSTEM CONTEXT | ChromaDB Vector RAG -> L-IA (RECALLS)]" in ctx_en
    assert "Connected Items (2, 30 units):" in ctx_en
    assert "Architecture.docx (30 units)" in ctx_en
    assert "Focused Item [Architecture.docx]:" in ctx_en
    assert "[CONTEXTO DE SUBSISTEMA | ChromaDB Vector RAG -> L-IA (RECALLS)]" in ctx_es
    assert "Nodos Conectados (2, 30 unidades):" in ctx_es
    assert "Foco Activo [Architecture.docx]:" in ctx_es
    assert len(ctx_en.split()) < 180