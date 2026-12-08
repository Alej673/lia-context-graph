# L-IA Context Graph (`lia-context-graph`)

![Python](https://img.shields.io/badge/Python-3.10%2B-3776AB?logo=python&logoColor=white)
![Relate by Neo4j](https://img.shields.io/badge/Relate%20by%20Neo4j-Embedded%20Graph-008CC1?logo=neo4j&logoColor=white)
![FastAPI](https://img.shields.io/badge/FastAPI-0.115%2B-009688?logo=fastapi&logoColor=white)
![Three.js](https://img.shields.io/badge/3D%20HUD-Three.js%20%2F%203d--force--graph-22D3EE)
![License](https://img.shields.io/badge/License-MIT-10B981)

An embedded **episodic and relational memory** engine built on **Relate by Neo4j** (`relate-db`) in a single portable local file (`data/lia_graph.rl`). It is designed to give the **L-IA** hybrid assistant ecosystem (and multi-repository projects) persistent structural context, impact analysis, and traceability of architectural decisions, and was built for the Relate by Neo4j Hackathon.

---

## Table of Contents

![L-IA Context Graph 3D Spatial HUD](docs/hud_preview.png)
- [Key Features](#key-features)
- [Architecture and Project Structure](#architecture-and-project-structure)
- [Graph Data Model](#graph-data-model)
- [Prerequisites and Tech Stack](#prerequisites-and-tech-stack)
- [Installation and Getting Started](#installation-and-getting-started)
- [Using the 3D HUD and Controls](#using-the-3d-hud-and-controls)
- [REST API Reference](#rest-api-reference)
- [Live Integration with L-IA](#live-integration-with-l-ia-external-ai-assistant-client)
- [Programmatic Usage in Python](#programmatic-usage-in-python)
- [Automated Tests](#automated-tests)
- [License and Author](#license-and-author)

---

## Key Features

- **Single-file embedded persistence (`data/lia_graph.rl`)**: runs without Docker containers or external Neo4j servers. Ensures idempotent writes through Cypher `MERGE` clauses and safe concurrency with `threading.Lock`.
- **Automatic Git history ingestion (`src/git_ingestor.py`)**: extracts branches, commits, timestamps, and modified files from real local repositories, filtering out artifacts and noise (`__pycache__`, `node_modules`, `venv`, `.git`, `.pyc`, `.onnx`, `.rl`, `.sqlite3`, binaries, and media files).
- **Architectural decision lifecycle (`[:SUPERSEDES]`)**: lets technical decisions evolve without losing history or creating contradictions. A replaced decision moves to `status = 'superseded'` and is excluded from active guardrails and LLM context, but keeps the `(:Decision)-[:SUPERSEDES {reason, created_at}]->(:Decision)` relationship in the full graph.
- **2-Hop Blast Radius and Hotspot analysis**: computes, in two hops, which files have historically been modified together in the same commits (*co-occurrence*), along with the active decisions protecting a file. It also ranks the most critical files (*hotspots*) per repository.
- **Compact LLM context (`< 200` tokens)**: `build_prompt_context()` generates concise, bounded bilingual (`en` / `es`) blocks to preserve headroom within `num_ctx=4096` windows on local models with **6 GB of VRAM** (for example, Gemma 2 9B on Ollama).
- **Interactive spatial 3D HUD**: a WebGL visualizer built with Three.js, `3d-force-graph`, and `UnrealBloomPass`, featuring recursive level-based navigation, a side inspector, a quick file selector, **EN/ES** language switching, and a **read-only Cypher Explorer**.

---

## Architecture and Project Structure

```text
lia-context-graph/
├── data/
│   └── lia_graph.rl              # Embedded Relate by Neo4j database (pre-populated)
├── src/
│   ├── graph_engine.py           # ContextGraphEngine (Cypher, Blast Radius, Hotspots, LLM context)
│   ├── git_ingestor.py           # Real Git commit ingestor and source file filter
│   ├── lia_memory_ingestor.py    # Read-only L-IA SQLite/ChromaDB & subsystem telemetry ingestor
│   └── seed_demo.py              # Multi-repo discovery and initial decision seeding + [:SUPERSEDES]
├── web/
│   ├── app.py                    # FastAPI server (port 8090) and REST / Cypher endpoints
│   ├── index.html                # HTML structure of the 3D HUD and inspector panel
│   └── static/
│       ├── app.js                # Main ForceGraph3D controller, orbital camera, HUD, and API calls
│       ├── config.js             # Role palette, fallback L-IA subsystems, and I18N dictionary (EN/ES)
│       ├── graph_tree.js         # Pure hierarchical projection (Level 0 and recursive folder expansion)
│       ├── space_fx.js           # Morphing polyhedral geometries, curved filaments, comets, and space dome
│       └── style.css             # Dark HUD styles, filter badges, accordions, and decision states
├── tests/
│   └── test_graph_engine.py      # Suite of 9 unit and integration tests with pytest
├── requirements.txt              # Project Python dependencies
├── LICENSE                       # MIT License
└── README.md                     # Project documentation
```

### Module Responsibilities

- **`src/graph_engine.py` (`ContextGraphEngine`)**: encapsulates the `relate.connect(...)` connection, thread locking (`threading.Lock`), idempotent creation of sessions, repositories, folders, commits, files, subsystems, artifacts, and decisions (`upsert_subsystem()`), decision evolution with `supersede_decision()`, the `get_file_impact()`, `get_file_hotspots()`, `get_blast_radius()`, `build_prompt_context()`, and `build_subsystem_prompt_context()` queries, and the full `export_full_graph()` export.
- **`src/git_ingestor.py`**: runs local `git` commands (`rev-parse`, `log`, `show --name-only`) to record real commits in the graph, filtering irrelevant paths with `is_clean_source_file()`.
- **`src/lia_memory_ingestor.py`**: reads L-IA's SQLite (`data/lia_memory.db`) and ChromaDB (`data/lia_chroma_db/chroma.sqlite3`) stores strictly in read-only URI mode (`?mode=ro`) to collect the 4 real L-IA subsystems (`ChromaDB Vector RAG`, `SQLite Session Store`, `Hybrid Semáforo Router`, and `Go System Sensors`).
- **`src/seed_demo.py`**: discovers available local repositories, ingests their commit history, seeds real architectural decisions along with a demonstrated case of evolution through `[:SUPERSEDES]`, and persists the collected L-IA subsystems via `collect_lia_subsystems()`.
- **`web/app.py`**: serves the web interface and the REST API on FastAPI at `http://127.0.0.1:8090`.
- **`web/static/*`**: modular JavaScript frontend (ES Modules) with no build step, responsible for the 3D graph, orbits, Bézier filaments clipped to the node radius, synaptic comets, and the inspector.

---

## Graph Data Model

The relational schema stored in Relate models the links between work sessions, repositories, folder hierarchy, commit history, and architectural guardrails:

```mermaid
flowchart LR
    S(["Session"]) -->|WORKS_ON| R(["Repository"])
    S -->|RECORDED| C(["Commit"])
    S -->|MADE_DECISION| D(["Decision"])
    C -->|IN_REPO| R
    C -->|MODIFIED| F(["File"])
    F -->|IN_FOLDER| FLD(["Folder"])
    F -->|BELONGS_TO| R
    FLD -->|BELONGS_TO| R
    D -->|APPLIES_TO| F
    D -->|SUPERSEDES| D2(["Previous Decision"])
    SUB(["Subsystem"]) -->|RECALLS / STORES / COMPLEMENTS| R
    SUB -->|CONTAINS| A(["Artifact"])
    SUB -->|CONTAINS| D
```

### Main Nodes and Properties

| Node | Identifying Key | Key Properties |
| :--- | :--- | :--- |
| `Session` | `id` | `title`, `goal`, `started_at` |
| `Repository` | `name` | `branch` |
| `Subsystem` | `id` | `label`, `repo`, `description_en`, `description_es` |
| `Folder` | `id` (`repo:path`) | `name`, `path`, `repo` |
| `Artifact` | `id` | `name`, `repo`, `meta`, `description_en`, `description_es`, `item_count` |
| `Commit` | `hash` | `message`, `timestamp` |
| `File` | `path` | `extension` |
| `Decision` | `id` | `title`, `rationale`, `status` (`active` \| `superseded`), `created_at`, `superseded_by`, `superseded_reason`, `superseded_at` |

### Included Pre-populated Graph (`data/lia_graph.rl`)

The repository already includes a `data/lia_graph.rl` file, ready for exploring the HUD with no extra steps:

- **657 nodes**: `329` `File`, `190` `Folder`, `83` `Commit`, `19` `Artifact`, `18` `Decision` (`17` active, `1` superseded), `8` `Session`, `6` `Repository`, and `4` `Subsystem`.
- **1,621 relationships**: `524` `BELONGS_TO`, `518` `MODIFIED`, `334` `IN_FOLDER`, `83` `RECORDED`, `83` `IN_REPO`, `26` `CONTAINS`, `25` `APPLIES_TO`, `13` `MADE_DECISION`, `6` `WORKS_ON`, `4` `TOUCHED`, `2` `COMPLEMENTS`, `1` `SUPERSEDES`, `1` `RECALLS`, and `1` `STORES`.
- **6 indexed repositories**: `lia-context-graph`, `L-IA`, `sistema-bastones`, `MyProject1`, `Landig Page Profesional`, and `Factura VF`.
- **4 persisted L-IA subsystems**: `ChromaDB Vector RAG`, `SQLite Session Store`, `Hybrid Semáforo Router`, and `Go System Sensors (:10510)`.

---

## Prerequisites and Tech Stack

- **Python 3.10 or higher** (the code uses PEP 604 union annotations such as `dict | None` and `str | None`; verified with Python 3.10.6).
- **Git** installed and available on `PATH` (required to run `src/git_ingestor.py` or `src/seed_demo.py`).
- **A modern browser with WebGL** and internet access when opening the 3D HUD, since the frontend imports `three@0.187.0` and `3d-force-graph@1.76.0` from `https://esm.sh` and the `Inter` and `JetBrains Mono` fonts from Google Fonts (no Node.js or bundler required).

### Python Dependencies (`requirements.txt`)

- `fastapi>=0.115.0` — REST API server and static file delivery.
- `uvicorn>=0.30.0` — ASGI server for running FastAPI.
- `pytest>=8.0.0` — Automated test runner.
- `relate-db>=0.1.0` — Relate by Neo4j embedded graph engine (installed directly from PyPI via `pip install -r requirements.txt`).

---

## Installation and Getting Started

### 1. Clone the repository

```bash
git clone https://github.com/Alej673/lia-context-graph.git
cd lia-context-graph
```

> [!NOTE]
> The repository already includes the pre-populated `data/lia_graph.rl` file, ready to use out of the box without running `src/seed_demo.py`.

### 2. Create and activate a virtual environment

**On Windows (PowerShell):**

```powershell
python -m venv venv
.\venv\Scripts\Activate.ps1
```

> [!TIP]
> On Windows PowerShell, if `Activate.ps1` is blocked by `ExecutionPolicy` (`PSSecurityException`), you can enable local scripts for your user with:
> ```powershell
> Set-ExecutionPolicy -ExecutionPolicy RemoteSigned -Scope CurrentUser
> ```
> Alternatively, you can skip activation and run the virtual environment binaries directly from `.\venv\Scripts\` (for example, `.\venv\Scripts\pip.exe` and `.\venv\Scripts\pytest.exe`).

**On Linux / macOS:**

```bash
python3 -m venv venv
source venv/bin/activate
```

### 3. Install dependencies and run the validation suite

```bash
pip install -r requirements.txt
pytest -v
```

This installs all dependencies (including `relate-db` from PyPI) and runs the **9 automated tests** against isolated temporary Relate databases.

### 4. Start the web server and open the 3D HUD

```bash
python web/app.py
```

You can also start it directly with `uvicorn`:

```bash
uvicorn app:app --app-dir web --host 127.0.0.1 --port 8090 --reload
```

Open your browser at:

```text
http://127.0.0.1:8090
```

> [!TIP]
> The server is intentionally isolated on port **`8090`** to avoid collisions with other local FastAPI or Laravel services that usually run on port `8000`.

### Optional: Re-populate or update `data/lia_graph.rl`

- **Run the full seeder (`src/seed_demo.py`)**:

  ```bash
  python src/seed_demo.py
  ```

  This script automatically ingests the current repository (`lia-context-graph`) and tries to discover other local repositories if they exist on your machine (safely skipping any that are missing). You can provide custom paths through environment variables:

  | Environment Variable | Associated Repository |
  | :--- | :--- |
  | `LIA_REPO_PATH` | Main L-IA repository |
  | `BASTONES_REPO_PATH` | `sistema-bastones` |
  | `UE5_REPO_PATH` | `MyProject1` (UE5.7 C++) |
  | `PORTFOLIO_REPO_PATH` | `Landig Page Profesional` |
  | `NOTAS_REPO_PATH` | `Factura VF` |

- **Ingest only the current repository (`src/git_ingestor.py`)**:

  ```bash
  python src/git_ingestor.py
  ```

---

## Using the 3D HUD and Controls

The visualizer organizes the graph into a hierarchical constellation that you navigate level by level:

1. **Level 0 (`L-IA Ecosystem`)**: shows the central `L-IA` node, the indexed repositories, and the ecosystem's 4 real persisted cognitive subsystems (`ChromaDB Vector RAG`, `SQLite Session Store`, `Hybrid Semáforo Router`, and `Go System Sensors`).
2. **Level 1 (Repository or Subsystem)**: entering a repository shows its top-level folders, root files, lateral `COUPLED` links (co-occurrence by commit or decision), `Decision` nodes, and `SUPERSEDES` evolution links.
3. **Level N (Recursive folders)**: lets you drill down through any depth of subfolders, inspecting individual files and their guardrails.

### Available Controls

| Action / Control | Behavior |
| :--- | :--- |
| **Click a node** | Selects the node, fires synaptic pulses along its connections, focuses the camera, and loads its information (or the **2-Hop Blast Radius** for a `File`, or the `ACTIVE GUARDRAIL` / `SUPERSEDED` state for a `Decision`). |
| **Double-click a navigable node** | Descends to the next level (`Repository`, `Subsystem`, or `Folder` with an orbital icon). |
| **Double-click the background / `← Back` / `Esc`** | Goes up one level in the navigation stack; you can also jump directly using the **breadcrumbs** bar. |
| **`Fit` button** | Reframes the camera to an overview of the current constellation. |
| **`EN` / `ES` button** | Dynamically switches the language of the HUD, the inspector, and the generated LLM context block. |
| **Top badges** | Filter by the node types (`Core`, `Repository`, `Subsystem`, `Folder`, `Artifact`, `File`, `Decision`) present in the active level. |
| **Quick file selector** | Appears in the right panel when `File` nodes are visible, to jump straight to their Blast Radius and LLM context. |
| **`LLM Prompt Context Output` accordion** | Shows the compact context generated in real time by `/api/context/{repo_name}` or `/api/context/subsystem/{subsystem_id}`. |
| **`Live Cypher Explorer` accordion** | Includes 3 predefined queries and lets you run custom read-only Cypher queries against `data/lia_graph.rl`. |

---

## REST API Reference

All endpoints run at `http://127.0.0.1:8090` by default:

| Method | Route | Description |
| :--- | :--- | :--- |
| `GET` | `/` | Serves the 3D HUD web interface, `web/index.html`. |
| `GET` | `/api/graph` | Exports all graph nodes and relationships (`{ "nodes": [...], "links": [...] }`), including status and `SUPERSEDES` history. |
| `GET` | `/api/context/subsystem/{subsystem_id}` | Optional parameters: `focus_item` and `lang` (`en` \| `es`). Returns compact subsystem `prompt_context` with connected `:Artifact` / `:Decision` nodes and real unit counts. |
| `GET` | `/api/context/{repo_name}` | Optional parameters: `focus_file` and `lang` (`en` \| `es`). Returns `prompt_context`, `hotspots`, and `blast_radius`. |
| `POST` | `/api/context/batch` | Accepts `{ "repo_name": "L-IA", "files": [...], "lang": "es" }`. Queries up to 4 unique files and returns the combined context (truncated to 1050 characters). |
| `POST` | `/api/session/trace` | Records a session and links touched files (`TOUCHED` / `CONTAINS`) from an external client. Body: `{ "session_id", "title", "repo_name", "files", "decision_id", "decision_title", "decision_rationale", "supersedes_id" }`. |
| `POST` | `/api/cypher` | Runs a **read-only** Cypher query (`{ "query": "MATCH ..." }`). Blocks `CREATE`, `MERGE`, `DELETE`, `DETACH`, `SET`, `REMOVE`, and `DROP` with HTTP `400`. |

### Quick `curl` Examples

```bash
# Get compact context and Blast Radius for a file
curl "http://127.0.0.1:8090/api/context/lia-context-graph?focus_file=src/graph_engine.py&lang=es"

# Get batch context for several files
curl -X POST "http://127.0.0.1:8090/api/context/batch" \
  -H "Content-Type: application/json" \
  -d "{\"repo_name\":\"lia-context-graph\",\"files\":[\"src/graph_engine.py\",\"web/app.py\"],\"lang\":\"es\"}"

# Run a read-only Cypher query
curl -X POST "http://127.0.0.1:8090/api/cypher" \
  -H "Content-Type: application/json" \
  -d "{\"query\":\"MATCH (d:Decision)-[:APPLIES_TO]->(f:File) RETURN d.title AS decision, f.path AS file LIMIT 5\"}"
```

---

## Live Integration with L-IA (External AI Assistant Client)

`lia-context-graph` is completely standalone and **requires zero third-party API keys** to run the graph engine, Cypher explorer, or 3D HUD. In addition, it serves as the embedded structural memory layer for **[L-IA](https://github.com/Alej673/L-IA)**, a pre-existing hybrid local/cloud desktop AI assistant (started in May 2026) used here as a live integration client.

### How the Decoupled HTTP Bridge Works

1. **Zero-Dependency Isolation:** `L-IA` never imports `relate-db` directly into its own virtual environment (preventing single-file lock contention on Windows and keeping CI lightweight). Instead, `L-IA` spawns `lia-context-graph` on `127.0.0.1:8090` at startup and communicates over localhost HTTP.
2. **Sub-Second Structural Retrieval (`POST /api/context/batch`):** Whenever the user prompt or Git status/diff references source file paths, `L-IA` queries `/api/context/batch` with a strict `1.0s` timeout, a `15s` in-memory circuit breaker, and a `1,100`-character budget (`< 250` tokens). This preserves local inference on **Gemma 2 (Ollama, 6 GB VRAM)** without unnecessary cloud escalation.
3. **Non-Blocking Episodic Memory (`POST /api/session/trace`):** After generating a response, `L-IA` dispatches a background daemon thread to record `(:Session)-[:TOUCHED]->(:File)` traces inside `data/lia_graph.rl` without adding latency to token streaming.

### Bridge Payload Contracts

| Endpoint | Request Body (JSON) | Response / Behavior |
| :--- | :--- | :--- |
| `POST /api/context/batch` | `{"repo_name": "L-IA", "files": ["core/cerebro.py"], "lang": "es"}` | Returns combined 2-hop blast radius, active decisions (`status = 'active'`), and a compact `< 250`-token prompt block (`prompt_context`). |
| `POST /api/session/trace` | `{"session_id": "lia_<uuid>", "title": "...", "repo_name": "L-IA", "files": ["core/cerebro.py"]}` | Idempotently merges `(:Session)` and links `[:TOUCHED]` to each `(:File)` (and `[:CONTAINS]` to `(:Repository)`). |

---

## Programmatic Usage in Python

```python
import sys
from pathlib import Path

sys.path.insert(0, str(Path("src").resolve()))
from graph_engine import ContextGraphEngine

engine = ContextGraphEngine("data/lia_graph.rl")

engine.register_session("sess_demo", "Architecture refactor", "Validate guardrails")
engine.link_session_repo("sess_demo", "my-repo", branch="main")

engine.record_commit(
    session_id="sess_demo",
    repo_name="my-repo",
    commit_hash="a1b2c3d",
    message="feat: separate router and engine",
    timestamp="2026-12-05T12:00:00+00:00",
    files=["src/router.py", "src/engine.py"],
)

engine.record_decision(
    decision_id="dec_v1",
    session_id="sess_demo",
    title="Synchronous local routing",
    rationale="Initial monolithic version",
    target_files=["src/router.py"],
)

engine.supersede_decision(
    old_decision_id="dec_v1",
    new_decision_id="dec_v2",
    session_id="sess_demo",
    title="Hybrid Semáforo routing",
    rationale="Balances local and cloud inference without saturating VRAM",
    reason="Avoids bottlenecks in local inference",
    target_files=["src/router.py", "src/engine.py"],
)

print(engine.get_blast_radius("src/router.py"))
print(engine.build_prompt_context("my-repo", focus_file="src/router.py", lang="en"))

engine.close()
```

---

## Automated Tests

The suite in [`tests/test_graph_engine.py`](tests/test_graph_engine.py) validates the engine against isolated temporary databases with `pytest`:

```bash
pytest -v
```

On Windows (without activating the virtual environment):

```powershell
.\venv\Scripts\pytest.exe -v
```

Covered cases (9 tests):

1. `test_merge_idempotency`: verifies that re-ingesting identical sessions, commits, and files does not duplicate nodes.
2. `test_disk_persistence_across_reconnections`: validates on-disk persistence of `.rl` files after closing and reopening the connection.
3. `test_blast_radius_two_hop_cooccurrence`: checks the 2-hop computation of co-modified files and active guardrails.
4. `test_file_hotspots_ranking`: verifies the ordering of critical files by commit and decision frequency.
5. `test_build_prompt_context_compact_and_bilingual`: ensures the bilingual (`en` / `es`) format and the compact word budget for local LLMs.
6. `test_git_ingestor_filters_noise_files`: confirms ingestion of real Git repositories while ignoring `.pyc` and `__pycache__`.
7. `test_supersede_decision_lifecycle`: validates that superseded decisions are excluded from the Blast Radius and LLM context while remaining auditable through `[:SUPERSEDES]` in `export_full_graph()`.
8. `test_repository_isolation_for_shared_filenames`: verifies that `get_blast_radius()`, `get_file_hotspots()`, and `build_prompt_context()` strictly scope results to the active repository without leaking coupled files or decisions across shared filenames (`README.md`, `index.html`).
9. `test_build_subsystem_prompt_context_bilingual`: verifies compact bilingual (`en` / `es`) context generation for `:Subsystem` nodes, including connected `:Artifact`/`:Decision` items, unit counts, and optional `focus_item` focus.

---

## License and Author

Distributed under the **MIT** License. See the [`LICENSE`](LICENSE) file for more information.

Copyright © 2026 **Alejandro Larco**.