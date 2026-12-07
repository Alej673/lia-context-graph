"""
Read-only ingestor for L-IA persistent memory and subsystem telemetry.

Reads SQLite (`data/lia_memory.db`) and ChromaDB (`data/lia_chroma_db/chroma.sqlite3`)
strictly in read-only URI mode (`?mode=ro`) to preserve Single Source of Truth (SSOT)
and avoid locking active L-IA desktop sessions.
"""

from __future__ import annotations

import os
import sqlite3
from pathlib import Path
from typing import Any
from urllib.parse import quote


DEFAULT_LIA_PATH = r"C:\Users\ACER\Desktop\Documentos\Proyecto de IA\L-IA"


def resolve_lia_root(lia_path: str | Path | None = None) -> Path:
    """Resolve the L-IA root directory from argument, env var, or default path."""
    raw = lia_path or os.getenv("LIA_REPO_PATH") or DEFAULT_LIA_PATH
    return Path(raw).resolve()


def _connect_readonly(db_path: Path) -> sqlite3.Connection | None:
    """Open an SQLite database in strict read-only URI mode. Returns None if missing."""
    if not db_path.is_file():
        return None
    uri = f"file:{quote(db_path.as_posix())}?mode=ro"
    conn = sqlite3.connect(uri, uri=True)
    conn.row_factory = sqlite3.Row
    return conn


def _count_chroma_chunks(chroma_dir: Path) -> int:
    """Count total embedded chunks directly from ChromaDB's internal SQLite store."""
    chroma_db = chroma_dir / "chroma.sqlite3"
    conn = _connect_readonly(chroma_db)
    if conn is None:
        return 0
    try:
        row = conn.execute("SELECT COUNT(*) AS total FROM embeddings").fetchone()
        return int(row["total"]) if row else 0
    except sqlite3.Error:
        return 0
    finally:
        conn.close()


def _extract_rag_subsystem(conn: sqlite3.Connection, chroma_dir: Path) -> dict[str, Any]:
    """Build the ChromaDB Vector RAG subsystem from `documentos_memoria`."""
    rows = conn.execute(
        """
        SELECT doc_id, titulo, grupo, tipo, total_chunks, veces_consultado, fecha_creacion
        FROM documentos_memoria
        ORDER BY total_chunks DESC, titulo ASC
        """
    ).fetchall()

    chroma_chunks = _count_chroma_chunks(chroma_dir)
    doc_chunks_sum = sum(int(r["total_chunks"] or 0) for r in rows)
    effective_chunks = chroma_chunks or doc_chunks_sum

    children: list[dict[str, Any]] = []
    for r in rows:
        doc_id = str(r["doc_id"])
        title = str(r["titulo"] or doc_id)
        group_tag = str(r["grupo"] or "general")
        doc_type = str(r["tipo"] or "documento")
        chunks = int(r["total_chunks"] or 0)
        queries = int(r["veces_consultado"] or 0)
        created = str(r["fecha_creacion"] or "")

        children.append(
            {
                "id": f"rag:{doc_id}",
                "label": title,
                "group": "Artifact",
                "item_count": chunks,
                "meta": f"Group: {group_tag} | {chunks} chunks | {queries} queries",
                "description_en": (
                    f"Indexed {doc_type} in collection 'memoria_largo_plazo' "
                    f"({chunks} CPU-embedded chunks, group '{group_tag}', queried {queries} times, added {created})."
                ),
                "description_es": (
                    f"Documento ({doc_type}) indexado en 'memoria_largo_plazo' "
                    f"({chunks} chunks en CPU, grupo '{group_tag}', {queries} consultas, fecha {created})."
                ),
                "status": "active",
            }
        )

    return {
        "id": "RAG-Memory",
        "label": "ChromaDB Vector RAG",
        "relation": "RECALLS",
        "description_en": (
            f"CPU-embedded semantic retrieval (MiniLM-L12-v2, 600-char chunks, L2 threshold 0.85) "
            f"holding {len(rows)} documents and {effective_chunks} vector chunks."
        ),
        "description_es": (
            f"Recuperación semántica en CPU (MiniLM-L12-v2, chunks de 600 chars, umbral 0.85) "
            f"con {len(rows)} documentos y {effective_chunks} chunks vectoriales."
        ),
        "children": children,
    }


def _extract_sqlite_subsystem(conn: sqlite3.Connection) -> dict[str, Any]:
    """Build the SQLite Session & Episodic Store subsystem from `sesiones_chat`."""
    total_sessions_row = conn.execute("SELECT COUNT(*) AS total FROM sesiones_chat").fetchone()
    total_msgs_row = conn.execute("SELECT COUNT(*) AS total FROM historial_conversacion").fetchone()
    total_sessions = int(total_sessions_row["total"]) if total_sessions_row else 0
    total_msgs = int(total_msgs_row["total"]) if total_msgs_row else 0

    rows = conn.execute(
        """
        SELECT
            s.id,
            s.titulo,
            s.workspace_activo,
            s.proyecto_git_activo,
            s.ultima_actualizacion,
            COUNT(h.id) AS msg_count
        FROM sesiones_chat s
        LEFT JOIN historial_conversacion h ON h.sesion_id = s.id
        WHERE s.id = 'default'
           OR (s.workspace_activo IS NOT NULL AND TRIM(s.workspace_activo) != '')
           OR (s.proyecto_git_activo IS NOT NULL AND TRIM(s.proyecto_git_activo) != '')
        GROUP BY s.id
        ORDER BY msg_count DESC, s.ultima_actualizacion DESC
        LIMIT 12
        """
    ).fetchall()

    children: list[dict[str, Any]] = []
    for r in rows:
        sid = str(r["id"])
        title = str(r["titulo"] or sid)
        ws = Path(r["workspace_activo"]).name if r["workspace_activo"] else "none"
        git_proj = Path(r["proyecto_git_activo"]).name if r["proyecto_git_activo"] else "none"
        msg_count = int(r["msg_count"] or 0)

        children.append(
            {
                "id": f"sqlite:session:{sid}",
                "label": title[:42],
                "group": "Artifact",
                "item_count": msg_count,
                "meta": f"{msg_count} msgs | Workspace: {ws} | Git: {git_proj}",
                "description_en": (
                    f"Persistent SQLite session '{sid}' with {msg_count} messages. "
                    f"Active workspace: {ws}. Bound Git repository: {git_proj}."
                ),
                "description_es": (
                    f"Sesión SQLite '{sid}' con {msg_count} mensajes. "
                    f"Workspace activo: {ws}. Repositorio Git vinculado: {git_proj}."
                ),
                "status": "active",
            }
        )

    return {
        "id": "SQLite-Memory",
        "label": "SQLite Session Store",
        "relation": "STORES",
        "description_en": (
            f"WAL-mode relational store (data/lia_memory.db) persisting {total_sessions} chat sessions, "
            f"{total_msgs} conversation turns, active workspaces, and self-state telemetry."
        ),
        "description_es": (
            f"Almacén relacional en modo WAL (data/lia_memory.db) con {total_sessions} sesiones, "
            f"{total_msgs} mensajes, workspaces activos y estado del sistema."
        ),
        "children": children,
    }


def _build_router_subsystem() -> dict[str, Any]:
    """Build the Hybrid Semaforo Router subsystem reflecting core/cerebro.py & core/tools.py."""
    rules = [
        (
            "router:gemini-pro",
            "Cloud Route: gemini-3.1-pro",
            "Deep analysis, heavy code, or >30k tokens (cap 250k).",
            "Análisis profundo, código pesado o >30k tokens (tope 250k).",
        ),
        (
            "router:gemini-flash",
            "Cloud Route: gemini-3.7-flash",
            "Vision, web search, or context exceeding local 3k/4k token thresholds.",
            "Visión, búsqueda web o contexto que supera el umbral local de 3k/4k tokens.",
        ),
        (
            "router:dolphin-local",
            "Local Uncensored: dolphin-mistral",
            "Unfiltered local execution (<=4k tokens) with mutual VRAM unload (keep_alive=0).",
            "Ejecución local sin filtros (<=4k tokens) descargando Gemma2 de VRAM (keep_alive=0).",
        ),
        (
            "router:gemma2-local",
            "Local Default: gemma2 (6GB VRAM)",
            "Default conversational & IoT route pinned to GPU (num_gpu=31, num_ctx=4096).",
            "Ruta local por defecto e IoT fijada en GPU (num_gpu=31, num_ctx=4096).",
        ),
        (
            "router:tool-guardrails",
            "Tool Firewall: Levels 0 / 1 / 2",
            "Auto-allows Level 0/1 read/local ops; blocks Level 2 (git push, shell) until human approval.",
            "Auto-permite lectura/local Nivel 0/1; bloquea Nivel 2 (git push, consola) hasta aprobación humana.",
        ),
    ]

    children = [
        {
            "id": rid,
            "label": label,
            "group": "Decision",
            "file_count": 0,
            "meta": desc_en,
            "description_en": desc_en,
            "description_es": desc_es,
            "status": "active",
        }
        for rid, label, desc_en, desc_es in rules
    ]

    return {
        "id": "Hybrid-Router",
        "label": "Hybrid Semáforo Router",
        "relation": "COMPLEMENTS",
        "description_en": (
            "Regex intent & token-budget traffic light routing between local Ollama models "
            "(Gemma 2 / Dolphin on 6GB VRAM) and Gemini cloud APIs with Level 0-2 human-in-the-loop safety."
        ),
        "description_es": (
            "Enrutador semáforo por regex y presupuesto de tokens entre Ollama local "
            "(Gemma 2 / Dolphin en 6GB VRAM) y APIs Gemini con cortafuegos humano Nivel 0-2."
        ),
        "children": children,
    }


def _build_go_sensors_subsystem() -> dict[str, Any]:
    """Build the Go System Sensors subsystem reflecting microservicios/sensor.exe (:10510)."""
    endpoints = [
        ("go:sistema", "GET /sistema", "gopsutil CPU, RAM, and top 3 processes telemetry."),
        ("go:git-estado", "POST /git/estado", "Fast repository branch & status inspection."),
        ("go:git-cambios", "POST /git/cambios", "Compacted git diff -U1 output capped at 6,500 chars."),
        ("go:archivos-buscar", "POST /archivos/buscar", "Concurrent goroutine file scanner across safe zones (max 20 hits)."),
    ]

    children = [
        {
            "id": eid,
            "label": label,
            "group": "Artifact",
            "item_count": 1,
            "meta": desc,
            "description_en": desc,
            "description_es": desc,
            "status": "active",
        }
        for eid, label, desc in endpoints
    ]

    return {
        "id": "Go-Sensors",
        "label": "Go System Sensors (:10510)",
        "relation": "COMPLEMENTS",
        "description_en": (
            "Compiled Go microservice (127.0.0.1:10510) offloading low-latency hardware metrics, "
            "compacted Git diffs, and concurrent file search from Python."
        ),
        "description_es": (
            "Microservicio compilado en Go (127.0.0.1:10510) para métricas de hardware, "
            "diffs compactados de Git y búsqueda concurrente de archivos."
        ),
        "children": children,
    }


def collect_lia_subsystems(lia_path: str | Path | None = None) -> list[dict[str, Any]]:
    """
    Collect all real L-IA subsystems and their child items in read-only mode.

    Returns an empty list if `data/lia_memory.db` is not found on disk.
    """
    root = resolve_lia_root(lia_path)
    sqlite_path = root / "data" / "lia_memory.db"
    chroma_dir = root / "data" / "lia_chroma_db"

    conn = _connect_readonly(sqlite_path)
    if conn is None:
        return []

    try:
        return [
            _extract_rag_subsystem(conn, chroma_dir),
            _extract_sqlite_subsystem(conn),
            _build_router_subsystem(),
            _build_go_sensors_subsystem(),
        ]
    finally:
        conn.close()