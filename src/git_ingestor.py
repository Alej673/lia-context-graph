import subprocess
from pathlib import Path
from graph_engine import ContextGraphEngine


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
        files = [f.strip() for f in files_res.stdout.splitlines() if f.strip()]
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