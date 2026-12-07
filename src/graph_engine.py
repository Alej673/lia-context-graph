import threading
from datetime import datetime, timezone
from pathlib import Path
import relate


class ContextGraphEngine:
    """Embedded episodic and relational memory engine built on Relate (Neo4j)."""

    def __init__(self, db_path: str = "data/lia_graph.rl"):
        self.db_path = Path(db_path)
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        self._lock = threading.Lock()
        self.db = relate.connect(str(self.db_path))

    def _run(self, query: str, params: dict | None = None) -> list[dict]:
        with self._lock:
            cursor = self.db.execute(query, params or {})
            rows = list(cursor)
            if hasattr(self.db, "commit"):
                self.db.commit()
            return rows

    def register_session(self, session_id: str, title: str, goal: str = "") -> dict:
        now = datetime.now(timezone.utc).isoformat()
        rows = self._run(
            """
            MERGE (s:Session {id: $id})
            ON CREATE SET s.title = $title, s.goal = $goal, s.started_at = $now
            ON MATCH SET s.title = $title, s.goal = $goal
            RETURN s.id AS id, s.title AS title
            """,
            {"id": session_id, "title": title, "goal": goal, "now": now},
        )
        return rows[0] if rows else {}

    def link_session_repo(self, session_id: str, repo_name: str, branch: str = "main") -> None:
        self._run(
            """
            MERGE (s:Session {id: $session_id})
            MERGE (r:Repository {name: $repo_name})
            ON CREATE SET r.branch = $branch
            MERGE (s)-[:WORKS_ON]->(r)
            """,
            {"session_id": session_id, "repo_name": repo_name, "branch": branch},
        )

    def record_commit(
        self,
        session_id: str,
        repo_name: str,
        commit_hash: str,
        message: str,
        timestamp: str,
        files: list[str],
    ) -> None:
        self._run(
            """
            MERGE (s:Session {id: $session_id})
            MERGE (r:Repository {name: $repo_name})
            MERGE (c:Commit {hash: $hash})
            ON CREATE SET c.message = $message, c.timestamp = $timestamp
            MERGE (s)-[:RECORDED]->(c)
            MERGE (c)-[:IN_REPO]->(r)
            """,
            {
                "session_id": session_id,
                "repo_name": repo_name,
                "hash": commit_hash,
                "message": message,
                "timestamp": timestamp,
            },
        )
        for file_path in files:
            ext = Path(file_path).suffix.lstrip(".") or "plain"
            parent_dir = Path(file_path).parent.as_posix()
            folder_path = "." if parent_dir in ("", ".") else parent_dir
            folder_id = f"{repo_name}:{folder_path}"
            folder_name = repo_name if folder_path == "." else folder_path

            self._run(
                """
                MERGE (c:Commit {hash: $hash})
                MERGE (r:Repository {name: $repo_name})
                MERGE (fld:Folder {id: $folder_id})
                ON CREATE SET fld.name = $folder_name, fld.path = $folder_path, fld.repo = $repo_name
                MERGE (f:File {path: $path})
                ON CREATE SET f.extension = $ext
                MERGE (c)-[:MODIFIED]->(f)
                MERGE (f)-[:IN_FOLDER]->(fld)
                MERGE (fld)-[:BELONGS_TO]->(r)
                MERGE (f)-[:BELONGS_TO]->(r)
                """,
                {
                    "hash": commit_hash,
                    "repo_name": repo_name,
                    "folder_id": folder_id,
                    "folder_name": folder_name,
                    "folder_path": folder_path,
                    "path": file_path,
                    "ext": ext,
                },
            )

    def record_decision(
        self,
        decision_id: str,
        session_id: str,
        title: str,
        rationale: str,
        target_files: list[str],
    ) -> None:
        now = datetime.now(timezone.utc).isoformat()
        self._run(
            """
            MERGE (s:Session {id: $session_id})
            MERGE (d:Decision {id: $decision_id})
            ON CREATE SET d.title = $title, d.rationale = $rationale, d.status = 'active', d.created_at = $now
            ON MATCH SET d.title = $title, d.rationale = $rationale, d.status = coalesce(d.status, 'active')
            MERGE (s)-[:MADE_DECISION]->(d)
            """,
            {
                "session_id": session_id,
                "decision_id": decision_id,
                "title": title,
                "rationale": rationale,
                "now": now,
            },
        )
        for file_path in target_files:
            self._run(
                """
                MERGE (d:Decision {id: $decision_id})
                MERGE (f:File {path: $path})
                MERGE (d)-[:APPLIES_TO]->(f)
                """,
                {"decision_id": decision_id, "path": file_path},
            )

    def supersede_decision(
        self,
        old_decision_id: str,
        new_decision_id: str,
        session_id: str,
        title: str,
        rationale: str,
        reason: str,
        target_files: list[str],
    ) -> dict:
        """
        Evolves an architectural decision without losing historical provenance:
        marks `old_decision_id` as 'superseded', creates/updates `new_decision_id` as 'active',
        and creates `(new)-[:SUPERSEDES {reason, created_at}]->(old)`.
        """
        now = datetime.now(timezone.utc).isoformat()

        self._run(
            """
            MATCH (old:Decision {id: $old_id})
            SET old.status = 'superseded',
                old.superseded_by = $new_id,
                old.superseded_reason = $reason,
                old.superseded_at = $now
            """,
            {
                "old_id": old_decision_id,
                "new_id": new_decision_id,
                "reason": reason,
                "now": now,
            },
        )

        self._run(
            """
            MERGE (s:Session {id: $session_id})
            MERGE (new:Decision {id: $new_id})
            ON CREATE SET new.title = $title, new.rationale = $rationale, new.status = 'active', new.created_at = $now
            ON MATCH SET new.title = $title, new.rationale = $rationale, new.status = 'active'
            MERGE (s)-[:MADE_DECISION]->(new)
            """,
            {
                "session_id": session_id,
                "new_id": new_decision_id,
                "title": title,
                "rationale": rationale,
                "now": now,
            },
        )

        self._run(
            """
            MATCH (new:Decision {id: $new_id}), (old:Decision {id: $old_id})
            MERGE (new)-[r:SUPERSEDES]->(old)
            SET r.reason = $reason,
                r.created_at = coalesce(r.created_at, $now)
            """,
            {
                "new_id": new_decision_id,
                "old_id": old_decision_id,
                "reason": reason,
                "now": now,
            },
        )

        for file_path in target_files:
            self._run(
                """
                MERGE (new:Decision {id: $new_id})
                MERGE (f:File {path: $path})
                MERGE (new)-[:APPLIES_TO]->(f)
                """,
                {"new_id": new_decision_id, "path": file_path},
            )

        return {
            "old_decision_id": old_decision_id,
            "new_decision_id": new_decision_id,
            "status": "active",
            "reason": reason,
        }

    def get_file_impact(self, file_path: str) -> list[dict]:
        """Retrieves commits and active technical decisions linked to a file."""
        return self._run(
            """
            MATCH (f:File {path: $path})
            OPTIONAL MATCH (c:Commit)-[:MODIFIED]->(f)
            OPTIONAL MATCH (d:Decision)-[:APPLIES_TO]->(f)
            WHERE d IS NULL OR coalesce(d.status, 'active') = 'active'
            RETURN f.path AS file,
                   collect(DISTINCT c.message) AS commits,
                   collect(DISTINCT d.title) AS decisions
            """,
            {"path": file_path},
        )

    def get_file_hotspots(self, repo_name: str, limit: int = 8) -> list[dict]:
        """Returns the most frequently modified files and those with the most active decisions in a repo."""
        return self._run(
            """
            MATCH (f:File)-[:BELONGS_TO]->(r:Repository {name: $repo_name})
            OPTIONAL MATCH (c:Commit)-[:MODIFIED]->(f)
            OPTIONAL MATCH (d:Decision)-[:APPLIES_TO]->(f)
            WHERE d IS NULL OR coalesce(d.status, 'active') = 'active'
            RETURN f.path AS file,
                   f.extension AS ext,
                   count(DISTINCT c) AS commit_count,
                   count(DISTINCT d) AS decision_count
            ORDER BY commit_count DESC, decision_count DESC
            LIMIT $limit
            """,
            {"repo_name": repo_name, "limit": limit},
        )

    def get_blast_radius(self, file_path: str, limit: int = 5) -> dict:
        """
        Computes the 2-hop blast radius of a file:
        1) Other files historically modified in the same commits (co-occurrence).
        2) Active architectural decisions that apply directly to the file (excluding superseded ones).
        """
        coupled = self._run(
            """
            MATCH (target:File {path: $path})<-[:MODIFIED]-(c:Commit)-[:MODIFIED]->(other:File)
            WHERE other.path <> $path
            RETURN other.path AS file,
                   other.extension AS ext,
                   count(DISTINCT c) AS co_commits
            ORDER BY co_commits DESC
            LIMIT $limit
            """,
            {"path": file_path, "limit": limit},
        )

        decisions = self._run(
            """
            MATCH (d:Decision)-[:APPLIES_TO]->(target:File {path: $path})
            WHERE coalesce(d.status, 'active') = 'active'
            OPTIONAL MATCH (s:Session)-[:MADE_DECISION]->(d)
            RETURN d.id AS id,
                   d.title AS title,
                   d.rationale AS rationale,
                   s.title AS session
            """,
            {"path": file_path},
        )

        return {
            "target_file": file_path,
            "coupled_files": coupled,
            "active_decisions": decisions,
        }

    def build_prompt_context(
        self,
        repo_name: str,
        focus_file: str | None = None,
        limit: int = 5,
        lang: str = "en",
    ) -> str:
        """Generates a compact (<200 tokens) relational context block for an LLM."""
        hotspots = self.get_file_hotspots(repo_name, limit=limit)
        decisions = self._run(
            """
            MATCH (s:Session)-[:WORKS_ON]->(r:Repository {name: $repo_name})
            MATCH (s)-[:MADE_DECISION]->(d:Decision)
            WHERE coalesce(d.status, 'active') = 'active'
            RETURN DISTINCT d.title AS title, d.rationale AS rationale
            LIMIT $limit
            """,
            {"repo_name": repo_name, "limit": limit},
        )

        is_es = lang.lower().startswith("es")
        lines = [f"[CONTEXTO CONECTADO DE GRAFO | Repo: {repo_name}]" if is_es else f"[CONNECTED GRAPH CONTEXT | Repo: {repo_name}]"]

        if decisions:
            lines.append("Decisiones Arquitectónicas:" if is_es else "Architectural Decisions:")
            for d in decisions:
                lines.append(f"- {d['title']}: {d['rationale']}")

        if hotspots:
            lines.append("Archivos Críticos (Hotspots):" if is_es else "Active Code Hotspots:")
            for h in hotspots:
                label = (
                    f"- {h['file']} ({h['commit_count']} commits, {h['decision_count']} decisiones)"
                    if is_es
                    else f"- {h['file']} ({h['commit_count']} commits, {h['decision_count']} decisions)"
                )
                lines.append(label)

        if focus_file:
            blast = self.get_blast_radius(focus_file, limit=limit)
            lines.append(
                f"Radio de Impacto para [{focus_file}]:" if is_es else f"Blast Radius for [{focus_file}]:"
            )
            if blast["coupled_files"]:
                for cf in blast["coupled_files"]:
                    lines.append(
                        f"- Acoplado con {cf['file']} ({cf['co_commits']} commits compartidos)"
                        if is_es
                        else f"- Coupled with {cf['file']} ({cf['co_commits']} shared commits)"
                    )
            else:
                lines.append(
                    "- Sin archivos co-modificados registrados aún."
                    if is_es
                    else "- No co-modified files recorded yet."
                )
            if blast["active_decisions"]:
                for ad in blast["active_decisions"]:
                    lines.append(f"- Guardrail [{ad['id']}]: {ad['title']}")

        return "\n".join(lines)

    def upsert_subsystem(
        self,
        subsystem: dict,
        repo_name: str = "L-IA",
    ) -> int:
        """
        Idempotently persists a :Subsystem node, links it to :Repository,
        and attaches its child nodes (:Artifact, :Folder, or :Decision) via [:CONTAINS].
        """
        sub_id = subsystem["id"]
        sub_label = subsystem.get("label", sub_id)
        relation = subsystem.get("relation", "COMPLEMENTS")
        if relation not in {"RECALLS", "STORES", "COMPLEMENTS"}:
            relation = "COMPLEMENTS"

        desc_en = subsystem.get("description_en", "")
        desc_es = subsystem.get("description_es", "")
        children = subsystem.get("children", [])

        self._run(
            """
            MERGE (s:Subsystem {id: $id})
            SET s.label = $label,
                s.description_en = $desc_en,
                s.description_es = $desc_es,
                s.repo = $repo
            """,
            {
                "id": sub_id,
                "label": sub_label,
                "desc_en": desc_en,
                "desc_es": desc_es,
                "repo": repo_name,
            },
        )

        self._run(
            f"""
            MATCH (s:Subsystem {{id: $sub_id}}), (r:Repository {{name: $repo}})
            MERGE (s)-[:{relation}]->(r)
            """,
            {"sub_id": sub_id, "repo": repo_name},
        )

        if not any(c.get("group", "Folder") == "Folder" for c in children):
            self._run(
                """
                MATCH (s:Subsystem {id: $sub_id})-[:CONTAINS]->(old:Folder)
                DETACH DELETE old
                """,
                {"sub_id": sub_id},
            )

        count = 0
        for child in children:
            cid = child["id"]
            clabel = child.get("label", cid)
            cgroup = child.get("group", "Folder")
            cmeta = child.get("meta", "")
            cdesc_en = child.get("description_en", cmeta)
            cdesc_es = child.get("description_es", cmeta)
            file_count = int(child.get("file_count", 0))
            item_count = int(child.get("item_count", child.get("file_count", 0)))
            status = child.get("status", "active")

            if cgroup == "Decision":
                self._run(
                    """
                    MERGE (d:Decision {id: $id})
                    SET d.title = $label,
                        d.rationale = $meta,
                        d.description_en = $desc_en,
                        d.description_es = $desc_es,
                        d.status = coalesce(d.status, $status)
                    """,
                    {
                        "id": cid,
                        "label": clabel,
                        "meta": cmeta,
                        "desc_en": cdesc_en,
                        "desc_es": cdesc_es,
                        "status": status,
                    },
                )
                self._run(
                    """
                    MATCH (s:Subsystem {id: $sub_id}), (d:Decision {id: $id})
                    MERGE (s)-[:CONTAINS]->(d)
                    """,
                    {"sub_id": sub_id, "id": cid},
                )
            elif cgroup == "Artifact":
                self._run(
                    """
                    MERGE (a:Artifact {id: $id})
                    SET a.name = $label,
                        a.repo = $repo,
                        a.meta = $meta,
                        a.description_en = $desc_en,
                        a.description_es = $desc_es,
                        a.item_count = $item_count
                    """,
                    {
                        "id": cid,
                        "label": clabel,
                        "repo": repo_name,
                        "meta": cmeta,
                        "desc_en": cdesc_en,
                        "desc_es": cdesc_es,
                        "item_count": item_count,
                    },
                )
                self._run(
                    """
                    MATCH (s:Subsystem {id: $sub_id}), (a:Artifact {id: $id})
                    MERGE (s)-[:CONTAINS]->(a)
                    """,
                    {"sub_id": sub_id, "id": cid},
                )
            else:
                self._run(
                    """
                    MERGE (f:Folder {id: $id})
                    SET f.name = $label,
                        f.path = $id,
                        f.repo = $repo,
                        f.meta = $meta,
                        f.description_en = $desc_en,
                        f.description_es = $desc_es,
                        f.file_count = $file_count
                    """,
                    {
                        "id": cid,
                        "label": clabel,
                        "repo": repo_name,
                        "meta": cmeta,
                        "desc_en": cdesc_en,
                        "desc_es": cdesc_es,
                        "file_count": file_count,
                    },
                )
                self._run(
                    """
                    MATCH (s:Subsystem {id: $sub_id}), (f:Folder {id: $id})
                    MERGE (s)-[:CONTAINS]->(f)
                    """,
                    {"sub_id": sub_id, "id": cid},
                )
            count += 1

        return count

    def export_full_graph(self) -> dict:
        """Serializes nodes and edges for web visualization, preserving decision lifecycle history."""
        nodes = []
        seen_ids = set()

        queries = [
            ("Session", "MATCH (n:Session) RETURN n.id AS id, n.title AS label, n.goal AS meta"),
            ("Repository", "MATCH (n:Repository) RETURN n.name AS id, n.name AS label, n.branch AS meta"),
            (
                "Subsystem",
                """
                MATCH (n:Subsystem)
                RETURN n.id AS id,
                       coalesce(n.label, n.id) AS label,
                       coalesce(n.description_en, '') AS meta,
                       coalesce(n.description_en, '') AS description_en,
                       coalesce(n.description_es, '') AS description_es
                """,
            ),
            (
                "Folder",
                """
                MATCH (n:Folder)
                RETURN n.id AS id,
                       n.name AS label,
                       coalesce(n.meta, n.repo) AS meta,
                       coalesce(n.description_en, '') AS description_en,
                       coalesce(n.description_es, '') AS description_es,
                       coalesce(n.file_count, 0) AS file_count
                """,
            ),
            (
                "Artifact",
                """
                MATCH (n:Artifact)
                RETURN n.id AS id,
                       coalesce(n.name, n.id) AS label,
                       coalesce(n.meta, '') AS meta,
                       coalesce(n.description_en, '') AS description_en,
                       coalesce(n.description_es, '') AS description_es,
                       coalesce(n.item_count, 0) AS item_count
                """,
            ),
            ("Commit", "MATCH (n:Commit) RETURN n.hash AS id, n.message AS label, n.timestamp AS meta"),
            ("File", "MATCH (n:File) RETURN n.path AS id, n.path AS label, n.extension AS meta"),
            (
                "Decision",
                """
                MATCH (n:Decision)
                RETURN n.id AS id,
                       n.title AS label,
                       n.rationale AS meta,
                       coalesce(n.description_en, '') AS description_en,
                       coalesce(n.description_es, '') AS description_es,
                       coalesce(n.status, 'active') AS status,
                       coalesce(n.superseded_reason, '') AS superseded_reason,
                       coalesce(n.superseded_by, '') AS superseded_by
                """,
            ),
        ]

        for group, q in queries:
            for row in self._run(q):
                node_id = f"{group}:{row['id']}"
                if node_id not in seen_ids:
                    seen_ids.add(node_id)
                    node_payload = {
                        "id": node_id,
                        "raw_id": row["id"],
                        "label": row["label"] or row["id"],
                        "group": group,
                        "meta": row.get("meta") or "",
                    }
                    if row.get("description_en"):
                        node_payload["description_en"] = row["description_en"]
                    if row.get("description_es"):
                        node_payload["description_es"] = row["description_es"]
                    if group == "Subsystem":
                        node_payload["enterable"] = True
                    if group == "Folder" and row.get("file_count"):
                        node_payload["fileCount"] = int(row["file_count"])
                    if group == "Artifact":
                        node_payload["enterable"] = False
                        node_payload["itemCount"] = int(row.get("item_count") or 0)
                    if group == "Decision":
                        node_payload["status"] = row.get("status") or "active"
                        if row.get("superseded_reason"):
                            node_payload["superseded_reason"] = row["superseded_reason"]
                        if row.get("superseded_by"):
                            node_payload["superseded_by"] = row["superseded_by"]
                    nodes.append(node_payload)

        edge_queries = [
            ("Session", "Repository", "MATCH (a:Session)-[r:WORKS_ON]->(b:Repository) RETURN a.id AS src, b.name AS dst, type(r) AS rel"),
            ("Session", "Commit", "MATCH (a:Session)-[r:RECORDED]->(b:Commit) RETURN a.id AS src, b.hash AS dst, type(r) AS rel"),
            ("Commit", "File", "MATCH (a:Commit)-[r:MODIFIED]->(b:File) RETURN a.hash AS src, b.path AS dst, type(r) AS rel"),
            ("Session", "Decision", "MATCH (a:Session)-[r:MADE_DECISION]->(b:Decision) RETURN a.id AS src, b.id AS dst, type(r) AS rel"),
            ("Decision", "File", "MATCH (a:Decision)-[r:APPLIES_TO]->(b:File) RETURN a.id AS src, b.path AS dst, type(r) AS rel"),
            ("File", "Folder", "MATCH (a:File)-[r:IN_FOLDER]->(b:Folder) RETURN a.path AS src, b.id AS dst, type(r) AS rel"),
            ("Folder", "Repository", "MATCH (a:Folder)-[r:BELONGS_TO]->(b:Repository) RETURN a.id AS src, b.name AS dst, type(r) AS rel"),
            ("Decision", "Decision", "MATCH (a:Decision)-[r:SUPERSEDES]->(b:Decision) RETURN a.id AS src, b.id AS dst, type(r) AS rel, coalesce(r.reason, '') AS reason"),
            ("Subsystem", "Folder", "MATCH (a:Subsystem)-[r:CONTAINS]->(b:Folder) RETURN a.id AS src, b.id AS dst, type(r) AS rel"),
            ("Subsystem", "Artifact", "MATCH (a:Subsystem)-[r:CONTAINS]->(b:Artifact) RETURN a.id AS src, b.id AS dst, type(r) AS rel"),
            ("Subsystem", "Decision", "MATCH (a:Subsystem)-[r:CONTAINS]->(b:Decision) RETURN a.id AS src, b.id AS dst, type(r) AS rel"),
            ("Subsystem", "Repository", "MATCH (a:Subsystem)-[r]->(b:Repository) RETURN a.id AS src, b.name AS dst, type(r) AS rel"),
        ]

        links = []
        for src_grp, dst_grp, q in edge_queries:
            for row in self._run(q):
                link_payload = {
                    "source": f"{src_grp}:{row['src']}",
                    "target": f"{dst_grp}:{row['dst']}",
                    "type": row["rel"],
                }
                if row.get("reason"):
                    link_payload["reason"] = row["reason"]
                links.append(link_payload)

        return {"nodes": nodes, "links": links}

    def close(self) -> None:
        with self._lock:
            self.db.close()