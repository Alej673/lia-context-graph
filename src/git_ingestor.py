import subprocess
import sys
from pathlib import Path

SRC_DIR = Path(__file__).resolve().parent
if str(SRC_DIR) not in sys.path:
    sys.path.insert(0, str(SRC_DIR))

from graph_engine import ContextGraphEngine

IGNORED_DIR_PARTS = {
    "__pycache__",
    "lia_chroma_db",
    "piper",
    "vosk",
    "node_modules",
    ".git",
    "venv",
    ".venv",
    "temp_audio",
    "temp_rag",
    "sfx_colapso",
    "dist",
    "build",
}

IGNORED_DIR_SUBSTRINGS = (
    "vosk",
    "piper",
    "temp_rag",
    "sfx_colapso",
    "lia_chroma_db",
)

IGNORED_EXTENSIONS = {
    ".pyc",
    ".pyo",
    ".bin",
    ".onnx",
    ".wav",
    ".mp3",
    ".mp4",
    ".ogg",
    ".png",
    ".jpg",
    ".jpeg",
    ".ico",
    ".lock",
    ".sqlite3",
    ".db",
    ".rl",
    ".exe",
    ".pdf",
    ".docx",
    ".mdl",
    ".fst",
}

IGNORED_SUFFIXES = (".onnx.json", ".exe~")


def is_clean_source_file(file_path: str) -> bool:
    if not file_path or '"' in file_path:
        return False
    lower_path = file_path.lower()
    if lower_path.endswith(IGNORED_SUFFIXES):
        return False
    p = Path(file_path)
    if p.suffix.lower() in IGNORED_EXTENSIONS:
        return False
    for part in p.parts:
        lp = part.lower()
        if lp in IGNORED_DIR_PARTS or any(sub in lp for sub in IGNORED_DIR_SUBSTRINGS):
            return False
    return True


def ingest_git_repo(
    repo_path: str,
    engine: ContextGraphEngine,
    session_id: str,
    session_title: str,
    max_commits: int = 15,
) -> int:
    repo_dir = Path(repo_path).resolve()
    if not (repo_dir / ".git").exists():
        raise ValueError(f"No valid Git repository found at: {repo_dir}")

    repo_name = repo_dir.name
    branch_res = subprocess.run(
        ["git", "-C", str(repo_dir), "rev-parse", "--abbrev-ref", "HEAD"],
        capture_output=True,
        text=True,
        check=True,
    )
    branch = branch_res.stdout.strip() or "main"

    engine.register_session(session_id, session_title, f"Ingested real Git history for {repo_name}")
    engine.link_session_repo(session_id, repo_name, branch=branch)

    log_res = subprocess.run(
        [
            "git",
            "-C",
            str(repo_dir),
            "log",
            f"-n{max_commits}",
            "--pretty=format:%H|%ad|%s",
            "--date=iso-strict",
        ],
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
        check=True,
    )

    ingested = 0
    for line in log_res.stdout.splitlines():
        if not line.strip():
            continue
        parts = line.split("|", 2)
        if len(parts) < 3:
            continue
        full_hash, timestamp, message = parts
        short_hash = full_hash[:7]

        files_res = subprocess.run(
            ["git", "-C", str(repo_dir), "show", "--pretty=format:", "--name-only", full_hash],
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            check=True,
        )
        files = [
            f.strip()
            for f in files_res.stdout.splitlines()
            if f.strip() and is_clean_source_file(f.strip())
        ]
        if not files:
            continue

        engine.record_commit(session_id, repo_name, short_hash, message, timestamp, files)
        ingested += 1

    return ingested

if __name__ == "__main__":
    engine = ContextGraphEngine("data/lia_graph.rl")
    # If you already have another public repo cloned in Documents, you can pass its path here as well
    count = ingest_git_repo(
        ".",
        engine,
        session_id="sess_hackathon_01",
        session_title="Relate by Neo4j Hackathon Sprint",
        max_commits=10,
    )
    print(f"Real commits ingested: {count}")
    print("\n--- GENERATED LLM CONTEXT ---")
    print(engine.build_prompt_context("lia-context-graph"))
    engine.close()