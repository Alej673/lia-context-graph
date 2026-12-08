/**
 * @fileoverview Pure hierarchical graph projection helpers: HTML escaping, repository file
 * indexing, Level 0 ecosystem constellation assembly, and recursive scope expansion.
 */

import {
  CORE_NODE,
  ECOSYSTEM_SUBSYSTEMS,
  REPO_DESCRIPTIONS,
  I18N,
  ACTIVE_PARENT_ID
} from './config.js';

/**
 * Escapes HTML special characters to prevent markup injection when rendering node metadata.
 * @param {*} value - Raw value to convert to a safe HTML string.
 * @returns {string} HTML-escaped string.
 */
export function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c]));
}

/**
 * Extracts the string ID from a force-graph link endpoint (string ID or hydrated node object).
 * @param {string|{id: string}} endpoint - Link source or target reference.
 * @returns {string} Endpoint node ID.
 */
export function getLinkEndpointId(endpoint) {
  return typeof endpoint === 'object' && endpoint !== null ? endpoint.id : endpoint;
}

/**
 * Strips transient 3D force-simulation and orbital properties from a node before cloning it.
 * @param {Object} node - Force-graph node object.
 * @returns {Object} Clean shallow copy of the node without simulation coordinates.
 */
export function stripLayoutProps(node) {
  const { x, y, z, vx, vy, vz, fx, fy, fz, orbit, index, ...clean } = node;
  return clean;
}

/**
 * Checks whether a graph link connects to the specified node ID on either endpoint.
 * @param {{source: string|Object, target: string|Object}} link - Graph link object.
 * @param {string|null} nodeId - Target node ID to test.
 * @returns {boolean} True if either link endpoint matches `nodeId`.
 */
export function isConnected(link, nodeId) {
  const src = getLinkEndpointId(link.source);
  const tgt = getLinkEndpointId(link.target);
  return src === nodeId || tgt === nodeId;
}

/**
 * Indexes all tracked File nodes grouped by their owning repository name.
 * @param {{nodes: Array<Object>, links: Array<Object>}} data - Raw exported graph payload.
 * @returns {Map<string, Array<Object>>} Map from repository name to normalized file node entries.
 */
export function buildRepoFilesIndex(data) {
  const repoFilesMap = new Map();
  const repoNameById = new Map(
    data.nodes.filter(n => n.group === 'Repository').map(r => [r.id, r.raw_id])
  );
  const folderRepoMap = new Map(
    data.nodes.filter(n => n.group === 'Folder' && n.meta).map(f => [f.id, f.meta])
  );
  data.links.forEach(l => {
    if (l.type !== 'BELONGS_TO') return;
    const src = getLinkEndpointId(l.source);
    const tgt = getLinkEndpointId(l.target);
    if (String(src).startsWith('Folder:') && repoNameById.has(tgt) && !folderRepoMap.has(src)) {
      folderRepoMap.set(src, repoNameById.get(tgt));
    }
  });

  const fileNodeById = new Map(
    data.nodes.filter(n => n.group === 'File').map(f => [f.id, f])
  );
  const seenByRepo = new Map();

  /**
   * Adds a file node to the repository index once, computing its normalized POSIX path.
   * @param {string|undefined} repoName - Repository name owning the file.
   * @param {Object|undefined} fileNode - Raw File node object.
   * @returns {void}
   */
  const addFileToRepo = (repoName, fileNode) => {
    if (!repoName || !fileNode) return;
    if (!repoFilesMap.has(repoName)) {
      repoFilesMap.set(repoName, []);
      seenByRepo.set(repoName, new Set());
    }
    const seen = seenByRepo.get(repoName);
    if (seen.has(fileNode.id)) return;
    seen.add(fileNode.id);
    const normPath = String(fileNode.raw_id || '').replace(/\\/g, '/').replace(/^\/+/, '');
    repoFilesMap.get(repoName).push({ ...stripLayoutProps(fileNode), normPath });
  };

  data.links.forEach(l => {
    if (l.type !== 'IN_FOLDER') return;
    const fileId = getLinkEndpointId(l.source);
    const folderId = getLinkEndpointId(l.target);
    addFileToRepo(folderRepoMap.get(folderId), fileNodeById.get(fileId));
  });

  data.links.forEach(l => {
    if (l.type !== 'BELONGS_TO') return;
    const src = getLinkEndpointId(l.source);
    const tgt = getLinkEndpointId(l.target);
    if (String(src).startsWith('File:') && repoNameById.has(tgt)) {
      addFileToRepo(repoNameById.get(tgt), fileNodeById.get(src));
    }
  });

  return repoFilesMap;
}

/**
 * Builds the root (Level 0) L-IA ecosystem constellation combining Core, Repositories, and Subsystems.
 * @param {{nodes: Array<Object>, links: Array<Object>}} data - Raw exported graph payload.
 * @param {Map<string, Array<Object>>} repoFilesMap - Repository-to-files index from `buildRepoFilesIndex`.
 * @returns {{nodes: Array<Object>, links: Array<Object>}} Level 0 constellation nodes and links.
 */
export function buildLevel0Constellation(data, repoFilesMap) {
  const repos = data.nodes.filter(n => n.group === 'Repository').map(repo => {
    const repoFiles = repoFilesMap.get(repo.raw_id) || [];
    const topFolders = new Set(
      repoFiles.filter(f => f.normPath.includes('/')).map(f => f.normPath.split('/')[0])
    );
    const desc = REPO_DESCRIPTIONS[repo.raw_id] || {
      en: `Code repository (${repo.raw_id}) indexed into Relate episodic memory.`,
      es: `Repositorio de código (${repo.raw_id}) indexado en la memoria episódica Relate.`
    };
    return {
      ...repo,
      description_en: desc.en,
      description_es: desc.es,
      folderCount: topFolders.size,
      fileCount: repoFiles.length,
      enterable: repoFiles.length > 0
    };
  });

  const rawNodes = data.nodes || [];
  const rawLinks = data.links || [];
  const persistedSubsystems = rawNodes.filter(n => n.group === 'Subsystem');
  const hasPersistedSubsystems = persistedSubsystems.length > 0;
  const nodeById = new Map(rawNodes.map(n => [n.id, n]));
  const fallbackById = new Map(ECOSYSTEM_SUBSYSTEMS.map(s => [s.id, s]));

  const subsystems = hasPersistedSubsystems
    ? persistedSubsystems.map(sub => {
        const seenChildIds = new Set();
        const realChildren = [];
        rawLinks.forEach(l => {
          if (l.type !== 'CONTAINS' || getLinkEndpointId(l.source) !== sub.id) return;
          const targetId = getLinkEndpointId(l.target);
          if (seenChildIds.has(targetId)) return;
          seenChildIds.add(targetId);
          const childNode = nodeById.get(targetId);
          if (childNode) realChildren.push(stripLayoutProps(childNode));
        });
        const fallbackChildren = fallbackById.get(sub.id)?.virtualChildren || [];
        const resolvedChildren = realChildren.length > 0 ? realChildren : fallbackChildren;
        return {
          ...stripLayoutProps(sub),
          meta: sub.meta || '',
          description_en: sub.description_en || sub.meta || sub.label,
          description_es: sub.description_es || sub.meta || sub.label,
          virtualChildren: resolvedChildren,
          enterable: sub.enterable !== false && resolvedChildren.length > 0
        };
      })
    : ECOSYSTEM_SUBSYSTEMS.map(sub => ({
        ...sub,
        enterable: Boolean(sub.virtualChildren && sub.virtualChildren.length > 0)
      }));

  const nodes = [CORE_NODE, ...repos, ...subsystems];

  const links = [];
  [...repos, ...subsystems].forEach(node => {
    links.push({ source: CORE_NODE.id, target: node.id, type: 'ORCHESTRATES' });
  });

  if (hasPersistedSubsystems) {
    const subsystemIds = new Set(subsystems.map(s => s.id));
    const repoIds = new Set(repos.map(r => r.id));
    const allowedRels = new Set(['RECALLS', 'STORES', 'COMPLEMENTS']);
    const seenLinks = new Set();
    rawLinks.forEach(l => {
      if (!allowedRels.has(l.type)) return;
      const src = getLinkEndpointId(l.source);
      const tgt = getLinkEndpointId(l.target);
      if (!subsystemIds.has(src) || !repoIds.has(tgt)) return;
      const key = `${src}->${tgt}:${l.type}`;
      if (seenLinks.has(key)) return;
      seenLinks.add(key);
      links.push({ source: src, target: tgt, type: l.type });
    });
  } else {
    if (repos.some(r => r.id === 'Repository:L-IA')) {
      links.push({ source: 'Subsystem:Hybrid-Router', target: 'Repository:L-IA', type: 'ROUTES' });
      links.push({ source: 'Subsystem:Go-Sensors', target: 'Repository:L-IA', type: 'MONITORS' });
      links.push({ source: 'Subsystem:RAG-Memory', target: 'Repository:L-IA', type: 'RECALLS' });
    }
    if (repos.some(r => r.id === 'Repository:lia-context-graph')) {
      links.push({ source: 'Subsystem:RAG-Memory', target: 'Repository:lia-context-graph', type: 'COMPLEMENTS' });
      links.push({ source: 'Subsystem:Go-Sensors', target: 'Repository:lia-context-graph', type: 'FEEDS_DIFFS' });
    }
  }
  return { nodes, links };
}

/**
 * Produces a clean Level 0 view snapshot ready to load into the 3D force graph.
 * @param {Array<Object>} level0Nodes - Prebuilt Level 0 constellation nodes.
 * @param {Array<Object>} level0Links - Prebuilt Level 0 constellation links.
 * @param {string} lang - Active UI language code (`'en'` or `'es'`).
 * @returns {{level: number, title: string, repoName: string, nodes: Array<Object>, links: Array<Object>}} Level 0 view descriptor.
 */
export function buildLevel0View(level0Nodes, level0Links, lang) {
  return {
    level: 0,
    title: I18N[lang].ecosystemRoot,
    repoName: 'lia-context-graph',
    nodes: level0Nodes.map(n => ({ ...stripLayoutProps(n) })),
    links: level0Links.map(l => ({
      source: getLinkEndpointId(l.source),
      target: getLinkEndpointId(l.target),
      type: l.type
    }))
  };
}

/**
 * Normalizes a subsystem child node (persisted or virtual fallback) for Level 1 rendering.
 * @param {Object} child - Raw child node object.
 * @returns {Object} Normalized non-enterable child node with localized descriptions.
 */
function normalizeSubsystemChild(child) {
  const cleanChild = stripLayoutProps(child);
  const normalized = {
    ...cleanChild,
    enterable: false,
    meta: cleanChild.meta || '',
    description_en: cleanChild.description_en || cleanChild.desc_en || cleanChild.meta || cleanChild.label,
    description_es: cleanChild.description_es || cleanChild.desc_es || cleanChild.meta || cleanChild.label
  };
  if (normalized.group === 'Decision') {
    normalized.status = normalized.status || 'active';
  }
  return normalized;
}

/**
 * Builds a drill-down view for a persisted or virtual L-IA ecosystem subsystem and its child nodes.
 * @param {{node: Object, label: string}} frame - Navigation frame representing the subsystem.
 * @param {number} level - Current navigation depth.
 * @param {string} activeRepoName - Active repository context name for prompt synchronization.
 * @param {{nodes?: Array<Object>, links?: Array<Object>}} [rawGraphData] - Full exported graph payload.
 * @returns {{level: number, title: string, repoName: string, nodes: Array<Object>, links: Array<Object>}} Subsystem scope view.
 */
function buildSubsystemView(frame, level, activeRepoName, rawGraphData) {
  const cleanParent = stripLayoutProps(frame.node);
  const centerNode = { ...cleanParent, id: ACTIVE_PARENT_ID, group: 'Core', label: frame.label, enterable: false };
  const children = [];
  const links = [];

  const rawNodes = rawGraphData?.nodes || [];
  const rawLinks = rawGraphData?.links || [];
  const nodeById = new Map(rawNodes.map(n => [n.id, n]));
  const seenChildIds = new Set();

  rawLinks.forEach(l => {
    if (l.type !== 'CONTAINS' || getLinkEndpointId(l.source) !== frame.node.id) return;
    const targetId = getLinkEndpointId(l.target);
    if (seenChildIds.has(targetId)) return;
    seenChildIds.add(targetId);
    const child = nodeById.get(targetId);
    if (!child) return;
    const normalized = normalizeSubsystemChild(child);
    children.push(normalized);
    links.push({ source: centerNode.id, target: normalized.id, type: 'CONTAINS' });
  });

  if (children.length === 0) {
    (frame.node.virtualChildren || []).forEach(vc => {
      const normalized = normalizeSubsystemChild(vc);
      children.push(normalized);
      links.push({ source: centerNode.id, target: normalized.id, type: 'CONTAINS' });
    });
  }

  return {
    level,
    title: frame.label,
    repoName: activeRepoName,
    nodes: [centerNode, ...children],
    links
  };
}

/**
 * Projects the visible child folders, files, coupled pairs, decisions, and SUPERSEDES links
 * for the current recursive navigation frame.
 * @param {{type: string, repo: string, prefix?: string, label: string, node: Object}} frame - Current navigation stack frame.
 * @param {{rawGraphData: {nodes: Array<Object>, links: Array<Object>}, repoFilesMap: Map<string, Array<Object>>, level: number, activeRepoName: string}} context - Graph state and scope metadata.
 * @returns {{level: number, title: string, repoName: string, nodes: Array<Object>, links: Array<Object>}} Scoped graph view for the active level.
 */
export function getChildrenForCurrentScope(frame, { rawGraphData, repoFilesMap, level, activeRepoName }) {
  if (frame.type === 'subsystem') {
    return buildSubsystemView(frame, level, activeRepoName, rawGraphData);
  }

  const prefix = frame.prefix || '';
  const repoFiles = repoFilesMap.get(frame.repo) || [];
  const cleanParent = stripLayoutProps(frame.node);
  const centerNode = { ...cleanParent, id: ACTIVE_PARENT_ID, group: 'Core', label: frame.label, enterable: false };

  const folderBuckets = new Map();
  const directFiles = [];
  const fileIdToFolderId = new Map();

  repoFiles.forEach(file => {
    if (!file.normPath.startsWith(prefix)) return;
    const relPath = file.normPath.slice(prefix.length);
    if (!relPath) return;

    if (relPath.includes('/')) {
      const segment = relPath.split('/')[0];
      const rest = relPath.slice(segment.length + 1);
      if (!folderBuckets.has(segment)) {
        folderBuckets.set(segment, {
          id: `Folder:${frame.repo}:${prefix}${segment}`,
          nextPrefix: `${prefix}${segment}/`,
          files: [],
          subfolders: new Set()
        });
      }
      const bucket = folderBuckets.get(segment);
      bucket.files.push(file);
      if (rest.includes('/')) bucket.subfolders.add(rest.split('/')[0]);
      fileIdToFolderId.set(file.id, bucket.id);
    } else {
      directFiles.push({ file, relPath });
    }
  });

  const folderNodes = [...folderBuckets.entries()].map(([segment, bucket]) => {
    const subCount = bucket.subfolders.size;
    const fCount = bucket.files.length;
    return {
      id: bucket.id,
      raw_id: `${prefix}${segment}`,
      label: segment,
      group: 'Folder',
      meta: frame.repo,
      repoName: frame.repo,
      nextPrefix: bucket.nextPrefix,
      fileCount: fCount,
      subfolderCount: subCount,
      enterable: true,
      description_en: subCount > 0
        ? `Module folder '${prefix}${segment}' containing ${subCount} subfolder(s) and ${fCount} tracked file(s).`
        : `Module folder '${prefix}${segment}' containing ${fCount} tracked source file(s).`,
      description_es: subCount > 0
        ? `Carpeta '${prefix}${segment}' con ${subCount} subcarpeta(s) y ${fCount} archivo(s) rastreados.`
        : `Carpeta '${prefix}${segment}' con ${fCount} archivo(s) fuente rastreados.`
    };
  });

  const fileNodes = directFiles.map(({ file, relPath }) => ({
    ...stripLayoutProps(file),
    label: relPath,
    repoName: frame.repo,
    enterable: false,
    description_en: `Source file '${file.raw_id}' (${file.meta || 'plain'}). Click to load 2-hop Blast Radius.`,
    description_es: `Archivo fuente '${file.raw_id}' (${file.meta || 'plain'}). Haz clic para cargar su Blast Radius.`
  }));

  const directFileIds = new Set(fileNodes.map(f => f.id));
  const repoNodeId = `Repository:${frame.repo}`;
  const repoSessionIds = new Set();
  rawGraphData.links.forEach(l => {
    if (l.type === 'WORKS_ON' && getLinkEndpointId(l.target) === repoNodeId) {
      repoSessionIds.add(getLinkEndpointId(l.source));
    }
  });
  const repoCommitIds = new Set();
  const repoDecisionIds = new Set();
  rawGraphData.links.forEach(l => {
    const src = getLinkEndpointId(l.source);
    if (!repoSessionIds.has(src)) return;
    const tgt = getLinkEndpointId(l.target);
    if (l.type === 'RECORDED') repoCommitIds.add(tgt);
    else if (l.type === 'MADE_DECISION') repoDecisionIds.add(tgt);
  });
  const scopeByRepo = repoSessionIds.size > 0;

  const commitToFiles = new Map();
  const decisionToFiles = new Map();

  rawGraphData.links.forEach(l => {
    const src = getLinkEndpointId(l.source);
    const tgt = getLinkEndpointId(l.target);
    if (!directFileIds.has(tgt)) return;
    if (l.type === 'MODIFIED') {
      if (scopeByRepo && !repoCommitIds.has(src)) return;
      if (!commitToFiles.has(src)) commitToFiles.set(src, new Set());
      commitToFiles.get(src).add(tgt);
    } else if (l.type === 'APPLIES_TO') {
      if (scopeByRepo && !repoDecisionIds.has(src)) return;
      if (!decisionToFiles.has(src)) decisionToFiles.set(src, new Set());
      decisionToFiles.get(src).add(tgt);
    }
  });

  const pairMap = new Map();
  /**
   * Accumulates pairwise co-occurrence counts across files sharing a commit or decision.
   * @param {Map<string, Set<string>>} groupMap - Map from commit/decision ID to connected file IDs.
   * @param {'commit'|'decision'} kind - Relationship category being aggregated.
   * @returns {void}
   */
  const addCoupledPairs = (groupMap, kind) => {
    groupMap.forEach(groupFiles => {
      const arr = [...groupFiles].sort();
      for (let i = 0; i < arr.length; i++) {
        for (let j = i + 1; j < arr.length; j++) {
          const key = `${arr[i]}__${arr[j]}`;
          if (!pairMap.has(key)) {
            pairMap.set(key, { source: arr[i], target: arr[j], sharedCommits: 0, sharedDecisions: 0 });
          }
          const entry = pairMap.get(key);
          if (kind === 'commit') entry.sharedCommits += 1;
          else entry.sharedDecisions += 1;
        }
      }
    });
  };
  addCoupledPairs(commitToFiles, 'commit');
  addCoupledPairs(decisionToFiles, 'decision');

  const lateralLinks = [...pairMap.values()].map(p => ({
    source: p.source,
    target: p.target,
    type: 'COUPLED',
    lateral: true,
    sharedCommits: p.sharedCommits,
    sharedDecisions: p.sharedDecisions
  }));

  const scopeFileIds = frame.type === 'repo'
    ? new Set(repoFiles.map(f => f.id))
    : directFileIds;

  const matchedDecisionIds = new Set();
  const decisionEdgePairs = new Set();

  rawGraphData.links.forEach(l => {
    if (l.type !== 'APPLIES_TO') return;
    const decId = getLinkEndpointId(l.source);
    const fileId = getLinkEndpointId(l.target);
    if (scopeByRepo && !repoDecisionIds.has(decId)) return;
    if (!scopeFileIds.has(fileId)) return;

    const targetId = directFileIds.has(fileId)
      ? fileId
      : (frame.type === 'repo' ? fileIdToFolderId.get(fileId) : null);
    if (!targetId) return;

    matchedDecisionIds.add(decId);
    decisionEdgePairs.add(`${decId}__${targetId}`);
  });

  const decisionNodes = rawGraphData.nodes
    .filter(n => n.group === 'Decision' && matchedDecisionIds.has(n.id))
    .map(d => ({
      ...stripLayoutProps(d),
      repoName: frame.repo,
      enterable: false,
      status: d.status || 'active',
      superseded_reason: d.superseded_reason || '',
      superseded_by: d.superseded_by || '',
      description_en: d.meta || d.label,
      description_es: d.meta || d.label
    }));

  const decisionLinks = [...decisionEdgePairs].map(pair => {
    const [decId, targetId] = pair.split('__');
    return { source: decId, target: targetId, type: 'APPLIES_TO' };
  });

  const visibleDecisionIds = new Set(decisionNodes.map(d => d.id));
  const supersedesLinks = rawGraphData.links
    .filter(l => {
      if (l.type !== 'SUPERSEDES') return false;
      const src = getLinkEndpointId(l.source);
      const tgt = getLinkEndpointId(l.target);
      return visibleDecisionIds.has(src) && visibleDecisionIds.has(tgt);
    })
    .map(l => ({
      source: getLinkEndpointId(l.source),
      target: getLinkEndpointId(l.target),
      type: 'SUPERSEDES',
      reason: l.reason || ''
    }));

  const links = [
    ...folderNodes.map(f => ({ source: centerNode.id, target: f.id, type: 'CONTAINS' })),
    ...fileNodes.map(f => ({ source: centerNode.id, target: f.id, type: 'CONTAINS' })),
    ...decisionNodes.map(d => ({ source: centerNode.id, target: d.id, type: 'GUARDRAIL' })),
    ...decisionLinks,
    ...supersedesLinks,
    ...lateralLinks
  ];

  return {
    level,
    title: frame.label,
    repoName: frame.repo,
    nodes: [centerNode, ...folderNodes, ...fileNodes, ...decisionNodes],
    links
  };
}
