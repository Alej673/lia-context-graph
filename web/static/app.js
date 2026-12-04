import * as THREE from 'https://esm.sh/three@0.187.0';
import ForceGraph3D from 'https://esm.sh/3d-force-graph@1.76.0?deps=three@0.187.0';
import { UnrealBloomPass } from 'https://esm.sh/three@0.187.0/examples/jsm/postprocessing/UnrealBloomPass.js';

// Role-based palette avoiding blue saturation against the #080c14 / #22d3ee dome
const GROUP_COLORS = {
  Core: '#00f2fe',        // L-IA Core (cyan)
  Repository: '#e2e8f0',  // Git Repositories (pearl white)
  Subsystem: '#a855f7',   // Cognitive Subsystems (violet)
  Folder: '#f59e0b',      // Container Folders (amber/gold)
  File: '#10b981',        // Leaf Source Files (emerald)
  Decision: '#fb7185'     // Architectural Decisions / Guardrails (rose)
};
const ACCENT = '#22d3ee';
const ACCENT_RGB = '34, 211, 238';
const GROUP_ORDER = ['Core', 'Repository', 'Subsystem', 'Folder', 'File', 'Decision'];
const GROUP_BADGE_CLASS = {
  Core: 'badge-core',
  Repository: 'badge-repo',
  Subsystem: 'badge-subsystem',
  Folder: 'badge-folder',
  File: 'badge-file',
  Decision: 'badge-decision'
};

function getNodeColor(node) {
  return GROUP_COLORS[node.group] || '#94a3b8';
}

const CORE_NODE = {
  id: 'Core:L-IA',
  raw_id: 'L-IA',
  label: 'L-IA',
  group: 'Core',
  description_en: 'Central AI Orchestrator & Communicator. Coordinates local/cloud inference, episodic graph memory, voice pipelines, and system sensors.',
  description_es: 'Orquestador y Comunicador Central de IA. Coordina inferencia local/nube, memoria episódica en grafo, voz y sensores del sistema.',
  enterable: false
};

// Ecosystem subsystems connected to L-IA so Level 0 feels like a unified living organism
const ECOSYSTEM_SUBSYSTEMS = [
  {
    id: 'Subsystem:RAG-Memory',
    raw_id: 'RAG-Memory',
    label: 'ChromaDB Vector RAG',
    group: 'Subsystem',
    description_en: 'Semantic vector store for unstructured documents and conversational recall. Complements the Relate structural graph.',
    description_es: 'Almacén vectorial semántico para documentos y recuerdo conversacional. Complementa el grafo estructural de Relate.',
    enterable: true,
    virtualChildren: [
      { id: 'Virt:Chroma-Store', raw_id: 'chroma_db', label: 'Vector Embeddings Store', group: 'Folder', meta: 'RAG-Memory', desc_en: 'Persistent semantic chunks indexed for similarity retrieval.', desc_es: 'Fragmentos semánticos persistentes indexados por similitud.' },
      { id: 'Virt:Context-Merger', raw_id: 'context_fusion', label: 'Hybrid Context Fusion', group: 'Decision', meta: 'RAG-Memory', desc_en: 'Merges top-K vector hits with 2-hop Relate graph guardrails.', desc_es: 'Combina resultados vectoriales con guardrails de 2 saltos de Relate.' }
    ]
  },
  {
    id: 'Subsystem:Hybrid-Router',
    raw_id: 'Hybrid-Router',
    label: 'Hybrid Semáforo Router',
    group: 'Subsystem',
    description_en: 'Task complexity router balancing local Ollama models (Gemma 2 9B, 6GB VRAM) with cloud Gemini APIs.',
    description_es: 'Enrutador por complejidad que balancea modelos locales Ollama (Gemma 2 9B, 6GB VRAM) con APIs cloud Gemini.',
    enterable: true,
    virtualChildren: [
      { id: 'Virt:Regex-FastPath', raw_id: 'intenciones_regex', label: 'Deterministic Regex Guard', group: 'Decision', meta: 'Hybrid-Router', desc_en: 'Zero-latency local intent routing for OS & IoT commands.', desc_es: 'Enrutamiento determinista de cero latencia para comandos de SO e IoT.' },
      { id: 'Virt:VRAM-Budget', raw_id: 'num_ctx_4096', label: '6GB VRAM Context Cap', group: 'Folder', meta: 'Hybrid-Router', desc_en: 'Enforces <200-token graph blocks inside num_ctx=4096.', desc_es: 'Asegura bloques de grafo <200 tokens dentro de num_ctx=4096.' }
    ]
  },
  {
    id: 'Subsystem:Go-Sensors',
    raw_id: 'Go-Sensors',
    label: 'Go System Sensors',
    group: 'Subsystem',
    description_en: 'Compiled low-latency Go microservices (sensor.exe) monitoring file indexing, workspace changes, and Git diffs.',
    description_es: 'Microservicios compilados en Go (sensor.exe) de baja latencia para indexación de archivos y diffs de Git.',
    enterable: true,
    virtualChildren: [
      { id: 'Virt:Git-Watcher', raw_id: 'git_diff_sensor', label: 'Git Diff & Commit Watcher', group: 'Folder', meta: 'Go-Sensors', desc_en: 'Streams workspace file mutations to the Relate ingestor.', desc_es: 'Envía mutaciones de archivos del workspace al ingestor Relate.' },
      { id: 'Virt:File-Indexer', raw_id: 'fast_file_index', label: 'Compiled File Indexer', group: 'Decision', meta: 'Go-Sensors', desc_en: 'Native Go binary replacing heavy Python filesystem scans.', desc_es: 'Binario nativo en Go que reemplaza escaneos pesados en Python.' }
    ]
  }
];

const REPO_DESCRIPTIONS = {
  'L-IA': {
    en: 'Main hybrid desktop AI assistant codebase (Python FastAPI, voice STT/TTS, Tuya IoT, React/Tauri UI).',
    es: 'Código base principal del asistente de escritorio híbrido L-IA (Python FastAPI, voz STT/TTS, IoT Tuya, interfaz React/Tauri).'
  },
  'lia-context-graph': {
    en: 'Embedded Relate (Neo4j) episodic memory engine, Git commit ingestor, 2-hop Blast Radius analyzer, and 3D HUD.',
    es: 'Motor embebido de memoria episódica sobre Relate (Neo4j), ingestor de commits Git, analizador de Blast Radius y HUD 3D.'
  }
};

const I18N = {
  en: {
    subtitle: 'Single-file embedded graph powered by <strong>Relate by Neo4j</strong> (<code>data/lia_graph.rl</code>)',
    inspector: 'Selected Constellation Node',
    prompt: 'LLM Prompt Context Output',
    cypher: 'Live Cypher Explorer',
    cypherResultLabel: 'JSON Result',
    clearBtn: 'Close / Clear',
    runBtn: 'Execute Cypher Query',
    backBtn: '← Back',
    backTitle: 'Go back one level',
    rootBadge: 'ROOT',
    rootToast: 'Root level reached: L-IA Ecosystem',
    placeholder: 'Click a node to inspect it, double-click a module to enter, or double-click empty space / press Esc to go back.',
    pickFile: 'Inspect file...',
    dblClickHint: 'Double-click node to enter · Double-click canvas or Esc to return',
    modulesLabel: 'Subfolders',
    filesLabel: 'Tracked Files',
    coupledLabel: 'Coupled',
    guardrailsLabel: 'Guardrails',
    blastTitle: '2-Hop Blast Radius',
    ecosystemRoot: 'L-IA Ecosystem',
    levelTag: 'Level',
    none: 'None',
    groups: {
      Core: 'L-IA Core',
      Repository: 'Repository',
      Subsystem: 'Subsystem',
      Folder: 'Folder',
      File: 'File',
      Decision: 'Decision'
    }
  },
  es: {
    subtitle: 'Grafo embebido en archivo único sobre <strong>Relate by Neo4j</strong> (<code>data/lia_graph.rl</code>)',
    inspector: 'Nodo de Constelación Seleccionado',
    prompt: 'Contexto Generado para el LLM',
    cypher: 'Explorador Cypher en Vivo',
    cypherResultLabel: 'Resultado JSON',
    clearBtn: 'Cerrar / Limpiar',
    runBtn: 'Ejecutar Consulta Cypher',
    backBtn: '← Volver',
    backTitle: 'Regresar un nivel',
    rootBadge: 'ROOT',
    rootToast: 'Nivel raíz alcanzado: Ecosistema L-IA',
    placeholder: 'Haz clic en un nodo para inspeccionarlo, doble clic para entrar o doble clic en el fondo / Esc para regresar.',
    pickFile: 'Inspeccionar archivo...',
    dblClickHint: 'Doble clic en el nodo para entrar · Doble clic al fondo o Esc para volver',
    modulesLabel: 'Subcarpetas',
    filesLabel: 'Archivos Rastreados',
    coupledLabel: 'Acoplados',
    guardrailsLabel: 'Guardrails',
    blastTitle: 'Radio de Impacto (2 saltos)',
    ecosystemRoot: 'Ecosistema L-IA',
    levelTag: 'Nivel',
    none: 'Ninguno',
    groups: {
      Core: 'Núcleo L-IA',
      Repository: 'Repositorio',
      Subsystem: 'Subsistema',
      Folder: 'Carpeta',
      File: 'Archivo',
      Decision: 'Decisión'
    }
  }
};

let currentLang = 'en';
let selectedNodeId = null;
let rawGraphData = { nodes: [], links: [] };
let repoFilesMap = new Map();
let level0Nodes = [];
let level0Links = [];
let graph3D = null;

// Recursive navigation stack: [] => Level 0, [frame1, frame2, ...] => Level N
let navStack = [];
let currentLevelNodes = [];
let currentLevelLinks = [];
let activeRepoName = 'lia-context-graph';
const activeGroups = new Set(GROUP_ORDER);

const ACTIVE_PARENT_ID = 'Core:ActiveParent';
const DOUBLE_CLICK_MS = 320;
let lastNodeClick = { id: null, time: 0 };
let lastBgClickTime = 0;

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c]));
}

function getLinkEndpointId(endpoint) {
  return typeof endpoint === 'object' && endpoint !== null ? endpoint.id : endpoint;
}

function stripLayoutProps(node) {
  const { x, y, z, vx, vy, vz, fx, fy, fz, orbit, index, ...clean } = node;
  return clean;
}

function buildRepoFilesIndex(data) {
  repoFilesMap = new Map();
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
}

function buildLevel0Constellation(data) {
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

  const subsystems = ECOSYSTEM_SUBSYSTEMS.map(sub => ({
    ...sub,
    enterable: Boolean(sub.virtualChildren && sub.virtualChildren.length > 0)
  }));

  level0Nodes = [CORE_NODE, ...repos, ...subsystems];

  const links = [];
  [...repos, ...subsystems].forEach(node => {
    links.push({ source: CORE_NODE.id, target: node.id, type: 'ORCHESTRATES' });
  });
  if (repos.some(r => r.id === 'Repository:L-IA')) {
    links.push({ source: 'Subsystem:Hybrid-Router', target: 'Repository:L-IA', type: 'ROUTES' });
    links.push({ source: 'Subsystem:Go-Sensors', target: 'Repository:L-IA', type: 'MONITORS' });
    links.push({ source: 'Subsystem:RAG-Memory', target: 'Repository:L-IA', type: 'RECALLS' });
  }
  if (repos.some(r => r.id === 'Repository:lia-context-graph')) {
    links.push({ source: 'Subsystem:RAG-Memory', target: 'Repository:lia-context-graph', type: 'COMPLEMENTS' });
    links.push({ source: 'Subsystem:Go-Sensors', target: 'Repository:lia-context-graph', type: 'FEEDS_DIFFS' });
  }
  level0Links = links;
}

function buildLevel0View() {
  return {
    level: 0,
    title: I18N[currentLang].ecosystemRoot,
    repoName: 'lia-context-graph',
    nodes: level0Nodes.map(n => ({ ...stripLayoutProps(n) })),
    links: level0Links.map(l => ({
      source: getLinkEndpointId(l.source),
      target: getLinkEndpointId(l.target),
      type: l.type
    }))
  };
}

function buildSubsystemView(frame) {
  const cleanParent = stripLayoutProps(frame.node);
  const centerNode = { ...cleanParent, id: ACTIVE_PARENT_ID, group: 'Core', label: frame.label, enterable: false };
  const children = [];
  const links = [];

  (frame.node.virtualChildren || []).forEach(vc => {
    children.push({
      ...vc,
      enterable: false,
      description_en: vc.desc_en,
      description_es: vc.desc_es
    });
    links.push({ source: centerNode.id, target: vc.id, type: 'CONTAINS' });
  });

  return {
    level: navStack.length,
    title: frame.label,
    repoName: activeRepoName,
    nodes: [centerNode, ...children],
    links
  };
}

function getChildrenForCurrentScope(frame) {
  if (frame.type === 'subsystem') {
    return buildSubsystemView(frame);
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
  const commitToFiles = new Map();
  const decisionToFiles = new Map();

  rawGraphData.links.forEach(l => {
    const src = getLinkEndpointId(l.source);
    const tgt = getLinkEndpointId(l.target);
    if (!directFileIds.has(tgt)) return;
    if (l.type === 'MODIFIED') {
      if (!commitToFiles.has(src)) commitToFiles.set(src, new Set());
      commitToFiles.get(src).add(tgt);
    } else if (l.type === 'APPLIES_TO') {
      if (!decisionToFiles.has(src)) decisionToFiles.set(src, new Set());
      decisionToFiles.get(src).add(tgt);
    }
  });

  const pairMap = new Map();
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
      description_en: d.meta || d.label,
      description_es: d.meta || d.label
    }));

  const decisionLinks = [...decisionEdgePairs].map(pair => {
    const [decId, targetId] = pair.split('__');
    return { source: decId, target: targetId, type: 'APPLIES_TO' };
  });

  const links = [
    ...folderNodes.map(f => ({ source: centerNode.id, target: f.id, type: 'CONTAINS' })),
    ...fileNodes.map(f => ({ source: centerNode.id, target: f.id, type: 'CONTAINS' })),
    ...decisionNodes.map(d => ({ source: centerNode.id, target: d.id, type: 'GUARDRAIL' })),
    ...decisionLinks,
    ...lateralLinks
  ];

  return {
    level: navStack.length,
    title: frame.label,
    repoName: frame.repo,
    nodes: [centerNode, ...folderNodes, ...fileNodes, ...decisionNodes],
    links
  };
}

// ---- Glow & Procedural Geometry ----
const glowTextureCache = {};

function getGlowTexture(hexColor) {
  if (glowTextureCache[hexColor]) return glowTextureCache[hexColor];
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  const gradient = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  gradient.addColorStop(0.0, hexColor + '99');
  gradient.addColorStop(0.30, hexColor + '40');
  gradient.addColorStop(0.65, hexColor + '10');
  gradient.addColorStop(1.0, 'rgba(0, 0, 0, 0)');

  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, size, size);

  const texture = new THREE.CanvasTexture(canvas);
  glowTextureCache[hexColor] = texture;
  return texture;
}

const animatedNodes = new Map();
let spatialBackdrop = null;

const BEAT_PERIOD = 2.4;
const SHAPE_HOLD = 6.0;
const SHAPE_MORPH = 2.4;

function heartbeat(time) {
  const x = (((time / BEAT_PERIOD) % 1) + 1) % 1;
  const bump = (center, width) => Math.exp(-(((x - center) / width) ** 2));
  return Math.min(1, bump(0.18, 0.07) + 0.6 * bump(0.40, 0.09));
}

const EDGE_COUNT = 30;
const CORE_TEMPLATE = new THREE.IcosahedronGeometry(1, 3);

function describeShape(solid) {
  const raw = new THREE.EdgesGeometry(solid).attributes.position.array;
  const segments = [];
  for (let i = 0; i < raw.length; i += 6) {
    let a = [raw[i], raw[i + 1], raw[i + 2]];
    let b = [raw[i + 3], raw[i + 4], raw[i + 5]];
    if (a[1] > b[1]) [a, b] = [b, a];
    segments.push([...a, ...b]);
  }
  const key = e => Math.round((e[1] + e[4]) * 2) * 10 + Math.atan2(e[2] + e[5], e[0] + e[3]);
  segments.sort((m, n) => key(m) - key(n));
  const edges = new Float32Array(EDGE_COUNT * 6);
  for (let i = 0; i < EDGE_COUNT; i++) {
    edges.set(segments[Math.floor(i * segments.length / EDGE_COUNT)], i * 6);
  }

  const flat = solid.index ? solid.toNonIndexed() : solid;
  const p = flat.attributes.position;
  const planes = [];
  for (let i = 0; i < p.count; i += 3) {
    const triangle = new THREE.Triangle(
      new THREE.Vector3().fromBufferAttribute(p, i),
      new THREE.Vector3().fromBufferAttribute(p, i + 1),
      new THREE.Vector3().fromBufferAttribute(p, i + 2)
    );
    const plane = triangle.getPlane(new THREE.Plane());
    planes.push({ normal: plane.normal, distance: -plane.constant });
  }
  const sphere = CORE_TEMPLATE.attributes.position;
  const core = new Float32Array(sphere.count * 3);
  const dir = new THREE.Vector3();
  for (let i = 0; i < sphere.count; i++) {
    dir.fromBufferAttribute(sphere, i).normalize();
    let radius = Infinity;
    planes.forEach(f => {
      const facing = dir.dot(f.normal);
      if (facing > 1e-6) radius = Math.min(radius, f.distance / facing);
    });
    core.set([dir.x * radius, dir.y * radius, dir.z * radius], i * 3);
  }
  return { edges, core };
}

const SHAPES = [
  new THREE.IcosahedronGeometry(1, 0),
  new THREE.OctahedronGeometry(1.1, 0),
  new THREE.BoxGeometry(1.3, 1.3, 1.3),
  new THREE.TetrahedronGeometry(1.25, 0),
  new THREE.DodecahedronGeometry(1, 0)
].map(describeShape);

function morphInto(attribute, from, to, mix) {
  const out = attribute.array;
  for (let i = 0; i < out.length; i++) out[i] = from[i] + (to[i] - from[i]) * mix;
  attribute.needsUpdate = true;
}

function createConstellationNode(node) {
  const isSelected = node.id === selectedNodeId;
  const color = getNodeColor(node);
  const group = new THREE.Group();

  const baseRadius = node.group === 'Core' ? 7.5 : (node.group === 'Repository' ? 5.2 : 4.2);
  const radius = baseRadius * (isSelected ? 1.25 : 1);

  const wireGeo = new THREE.BufferGeometry();
  wireGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(EDGE_COUNT * 6), 3));
  const coreGeo = new THREE.BufferGeometry();
  coreGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(SHAPES[0].core.length), 3));

  const wireMat = new THREE.LineBasicMaterial({ color, transparent: true, depthFunc: THREE.LessDepth });
  const coreMat = new THREE.MeshBasicMaterial({ color, transparent: true, depthWrite: false });
  const wire = new THREE.LineSegments(wireGeo, wireMat);
  const core = new THREE.Mesh(coreGeo, coreMat);
  wire.frustumCulled = false;
  core.frustumCulled = false;
  const body = new THREE.Group();
  body.add(wire, core);
  group.add(body);

  const spriteMat = new THREE.SpriteMaterial({
    map: getGlowTexture(color),
    transparent: true,
    opacity: node.group === 'Core' ? 0.55 : 0.25,
    blending: THREE.AdditiveBlending,
    depthWrite: false
  });
  const sprite = new THREE.Sprite(spriteMat);
  group.add(sprite);

  let miniOrbit = null;
  if (node.enterable || node.group === 'Repository' || node.group === 'Subsystem' || node.group === 'Folder') {
    miniOrbit = new THREE.Group();
    const ringGeo = new THREE.RingGeometry(baseRadius * 1.45, baseRadius * 1.55, 48);
    const ringMat = new THREE.MeshBasicMaterial({
      color, transparent: true, opacity: 0.22, side: THREE.DoubleSide, depthWrite: false
    });
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.rotation.x = Math.PI * 0.35;
    miniOrbit.add(ring);

    const moonGeo = new THREE.SphereGeometry(0.45, 8, 8);
    const moonMat = new THREE.MeshBasicMaterial({ color });
    [0, Math.PI].forEach(ang => {
      const moon = new THREE.Mesh(moonGeo, moonMat);
      moon.position.set(Math.cos(ang) * baseRadius * 1.5, 0, Math.sin(ang) * baseRadius * 1.5);
      miniOrbit.add(moon);
    });
    group.add(miniOrbit);
  }

  const seed = [...String(node.id)].reduce((acc, c) => acc + c.charCodeAt(0), 0);

  animatedNodes.set(node.id, {
    node,
    body,
    wireGeo,
    coreGeo,
    wireMat,
    coreMat,
    sprite,
    spriteMat,
    baseRadius,
    radius,
    baseHalo: radius * (node.group === 'Core' ? 4.8 : 3.8),
    isSelected,
    seed,
    flash: 0,
    miniOrbit,
    firstShape: node.group === 'Core' ? 4 : (node.group === 'Repository' ? 0 : 2)
  });

  return group;
}

function updateSelectionVisuals() {
  animatedNodes.forEach((item, id) => {
    const selected = id === selectedNodeId;
    item.isSelected = selected;
    item.radius = item.baseRadius * (selected ? 1.25 : 1);
    item.baseHalo = item.radius * (item.node.group === 'Core' ? 4.8 : 3.8);
    if (selected) item.flash = 0.8;
  });
  if (graph3D) {
    graph3D.linkColor(graph3D.linkColor());
    graph3D.linkWidth(graph3D.linkWidth());
  }
}

function animateNode(item, time, delta) {
  const dist = Math.hypot(item.node.x || 0, item.node.y || 0, item.node.z || 0);
  const beat = heartbeat(time - dist * 0.006);
  item.flash = Math.max(0, item.flash - delta * 1.8);

  const local = time + (item.seed % 17) * 0.37;
  const cycle = Math.floor(local / SHAPE_HOLD);
  const into = local - cycle * SHAPE_HOLD;
  let mix = Math.max(0, (into - (SHAPE_HOLD - SHAPE_MORPH)) / SHAPE_MORPH);
  mix = mix * mix * mix * (mix * (mix * 6 - 15) + 10);

  const from = SHAPES[(item.firstShape + cycle) % SHAPES.length];
  const to = SHAPES[(item.firstShape + cycle + 1) % SHAPES.length];
  morphInto(item.wireGeo.attributes.position, from.edges, to.edges, mix);
  morphInto(item.coreGeo.attributes.position, from.core, to.core, mix);

  item.body.scale.setScalar(item.radius * (1 + beat * 0.14 + item.flash * 0.18));
  item.body.rotation.set(time * 0.12, time * 0.24 + item.seed, 0);
  item.wireMat.opacity = (item.isSelected || item.node.group === 'Core') ? 0.95 : Math.min(1, 0.55 + beat * 0.3 + item.flash * 0.4);
  item.coreMat.opacity = (item.isSelected ? 0.25 : 0.08 + beat * 0.08) + item.flash * 0.18;

  item.spriteMat.opacity = Math.min(0.85, (item.node.group === 'Core' ? 0.36 : (item.isSelected ? 0.36 : 0.14)) + beat * 0.22 + item.flash * 0.30);
  const halo = item.baseHalo * (0.92 + beat * 0.22 + item.flash * 0.35);
  item.sprite.scale.set(halo, halo, 1);

  if (item.miniOrbit) item.miniOrbit.rotation.y = time * 0.9 + item.seed;
}

// ---- Comets ----
const TRAVEL_TIME = 2.0;
const COMET_SIZE = 2.2;
const TRAIL_LENGTH = 5;
let commsGroup = null;
let comets = [];
let bursts = [];

function createComet(link, offset, color) {
  const dots = [];
  for (let i = 0; i < TRAIL_LENGTH; i++) {
    const fade = 1 - i / TRAIL_LENGTH;
    const dot = new THREE.Sprite(new THREE.SpriteMaterial({
      map: getGlowTexture(color), transparent: true, opacity: fade * 0.6,
      blending: THREE.AdditiveBlending, depthWrite: false
    }));
    dot.scale.setScalar(i === 0 ? COMET_SIZE : COMET_SIZE * 0.65 * fade);
    dot.raycast = () => {};
    commsGroup.add(dot);
    dots.push(dot);
  }
  return { link, dots, progress: -offset };
}

function removeComet(comet) {
  comet.dots.forEach(d => { commsGroup.remove(d); d.material.dispose(); });
}

function resetComets(links) {
  if (!commsGroup) return;
  [...comets, ...bursts].forEach(removeComet);
  bursts = [];
  comets = links
    .filter(l => !l.lateral)
    .map((link, i) => createComet(link, (i * 0.29) % 1, ACCENT));
}

function moveComet(comet, step) {
  const before = comet.progress;
  comet.progress += step;
  const { source, target } = comet.link;
  const ready = typeof source === 'object' && source.x !== undefined && target.x !== undefined;
  comet.dots.forEach((dot, i) => {
    const t = comet.progress - i * 0.024;
    dot.visible = ready && t > 0 && t < 1;
    if (!dot.visible) return;
    const e = t * t * (3 - 2 * t);
    dot.position.set(
      source.x + (target.x - source.x) * e,
      source.y + (target.y - source.y) * e,
      source.z + (target.z - source.z) * e
    );
  });
  const arrived = ready && before < 1 && comet.progress >= 1;
  if (arrived) {
    const item = animatedNodes.get(target.id);
    if (item) item.flash = 1;
  }
  return arrived;
}

function animateComets(delta) {
  const step = delta / TRAVEL_TIME;
  comets.forEach(c => {
    moveComet(c, step);
    if (c.progress > 1.5) c.progress = -0.3;
  });
  bursts = bursts.filter(c => {
    moveComet(c, step * 1.8);
    if (c.progress < 1.3) return true;
    removeComet(c);
    return false;
  });
}

// ---- Orbits: Unified constellation around active center ----
const ORBIT_SPEED = 0.16;
const SETTLE_SECONDS = 2.2;

function animateOrbits(delta) {
  const nodes = graph3D.graphData().nodes;
  const primaryNodes = nodes.filter(n => n.id !== CORE_NODE.id && n.id !== ACTIVE_PARENT_ID && n.group !== 'Decision');
  const decisionNodes = nodes.filter(n => n.group === 'Decision');

  nodes.forEach(n => {
    if (n.x === undefined) return;
    if (n.id === CORE_NODE.id || n.id === ACTIVE_PARENT_ID) {
      n.fx = 0;
      n.fy = 0;
      n.fz = 0;
      return;
    }
    if (!n.orbit) {
      const seed = [...String(n.id)].reduce((acc, c) => acc + c.charCodeAt(0), 0);
      const isOuterDecision = n.group === 'Decision' && primaryNodes.length > 0;
      const ringList = isOuterDecision ? decisionNodes : primaryNodes;
      const ringIdx = Math.max(0, ringList.indexOf(n));
      const angle0 = (ringIdx / Math.max(1, ringList.length)) * Math.PI * 2 + (isOuterDecision ? Math.PI / 6 : 0);
      const radius = isOuterDecision ? 78 : 56;
      const offset = new THREE.Vector3(
        Math.cos(angle0) * radius,
        Math.sin(seed) * (isOuterDecision ? 22 : 18),
        Math.sin(angle0) * radius
      );
      n.orbit = {
        offset,
        axis: new THREE.Vector3(Math.sin(seed) * 0.25, 1, Math.cos(seed) * 0.25).normalize(),
        speed: isOuterDecision ? ORBIT_SPEED * 0.75 : ORBIT_SPEED
      };
    }
    n.orbit.angle = (n.orbit.angle || 0) + n.orbit.speed * delta;
    const p = n.orbit.offset.clone().applyAxisAngle(n.orbit.axis, n.orbit.angle);
    n.fx = p.x;
    n.fy = p.y;
    n.fz = p.z;
  });
}

// ---- Spatial Dome & Halo ----
const SPIN_SPEED = 0.04;
const HALO_RADIUS = 128;
const OVERVIEW_DISTANCE = 390;
let isHovering = false;
let graphObject = null;

function createRimTexture() {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  const c = size / 2;
  const g = ctx.createRadialGradient(c, c, 0, c, c, c);
  g.addColorStop(0.0, `rgba(${ACCENT_RGB}, 0)`);
  g.addColorStop(0.50, `rgba(${ACCENT_RGB}, 0.02)`);
  g.addColorStop(0.72, `rgba(${ACCENT_RGB}, 0.30)`);
  g.addColorStop(0.82, `rgba(${ACCENT_RGB}, 0.10)`);
  g.addColorStop(1.0, `rgba(${ACCENT_RGB}, 0)`);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  return new THREE.CanvasTexture(canvas);
}

function buildHalo() {
  const halo = new THREE.Group();
  const flat = opacity => new THREE.MeshBasicMaterial({
    color: ACCENT, transparent: true, opacity, side: THREE.DoubleSide, depthWrite: false
  });
  const arc = (radius, width, start, length, material) => new THREE.Mesh(
    new THREE.RingGeometry(radius - width / 2, radius + width / 2, 96, 1, start, length),
    material
  );

  const rim = new THREE.Sprite(new THREE.SpriteMaterial({
    map: createRimTexture(), transparent: true, opacity: 0.5,
    blending: THREE.AdditiveBlending, depthWrite: false
  }));
  rim.scale.setScalar((115 / 0.72) * 2);
  halo.add(rim);

  const thick = new THREE.Group();
  const thickMat = flat(0.50);
  thick.add(arc(HALO_RADIUS, 3.2, Math.PI * 0.22, Math.PI * 0.56, thickMat));
  thick.add(arc(HALO_RADIUS, 3.2, Math.PI * 1.22, Math.PI * 0.56, thickMat));

  const thin = new THREE.Group();
  const thinMat = flat(0.42);
  thin.add(arc(HALO_RADIUS + 8, 0.9, Math.PI * 0.80, Math.PI * 0.55, thinMat));
  thin.add(arc(HALO_RADIUS + 8, 0.9, Math.PI * 1.80, Math.PI * 0.55, thinMat));

  const dashed = new THREE.Group();
  const dashMat = flat(0.38);
  const dashes = 48;
  for (let i = 0; i < dashes; i++) {
    const step = (Math.PI * 2) / dashes;
    dashed.add(arc(HALO_RADIUS + 18, 0.9, i * step, step * 0.55, dashMat));
  }

  const dots = new THREE.Group();
  const dotGeo = new THREE.CircleGeometry(2.4, 20);
  const dotMat = flat(0.80);
  for (let i = 0; i < 6; i++) {
    const angle = (i / 6) * Math.PI * 2 + 0.3;
    const dot = new THREE.Mesh(dotGeo, dotMat);
    dot.position.set(Math.cos(angle) * (HALO_RADIUS + 27), Math.sin(angle) * (HALO_RADIUS + 27), 0);
    dots.add(dot);
  }

  halo.add(thick, thin, dashed, dots);
  halo.userData = { rim, thick, thin, dashed, dots };
  return halo;
}

function animateHalo(halo, camera, time, beat) {
  halo.quaternion.copy(camera.quaternion);
  halo.scale.setScalar(1 + beat * 0.025);
  const { rim, thick, thin, dashed, dots } = halo.userData;
  rim.material.opacity = 0.20 + beat * 0.24;
  thick.rotation.z = time * 0.35;
  thin.rotation.z = -time * 0.55;
  dashed.rotation.z = time * 0.08;
  dots.rotation.z = -time * 0.18;
}

function buildSpatialEnvironment(scene) {
  if (spatialBackdrop) return;
  spatialBackdrop = new THREE.Group();

  const starCount = 500;
  const positions = new Float32Array(starCount * 3);
  for (let i = 0; i < starCount * 3; i++) {
    positions[i] = (Math.random() - 0.5) * 650;
  }
  const starGeo = new THREE.BufferGeometry();
  starGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  const starMat = new THREE.PointsMaterial({
    color: 0x52aee0,
    size: 1.0,
    transparent: true,
    opacity: 0.3
  });
  spatialBackdrop.add(new THREE.Points(starGeo, starMat));

  const domeGeo = new THREE.IcosahedronGeometry(115, 2);
  const domeWire = new THREE.EdgesGeometry(domeGeo);
  const domeMat = new THREE.LineBasicMaterial({
    color: 0x24688a,
    transparent: true,
    opacity: 0.18
  });
  const dome = new THREE.LineSegments(domeWire, domeMat);
  spatialBackdrop.add(dome);
  spatialBackdrop.userData.dome = dome;

  const ringConfigs = [
    { radius: 56, tiltX: 1.35, tiltY: 0.20, color: 0x2fb8cc, opacity: 0.20 },
    { radius: 90, tiltX: 0.72, tiltY: -0.45, color: 0x6d6fe0, opacity: 0.14 }
  ];

  spatialBackdrop.userData.rings = ringConfigs.map(cfg => {
    const ringGeo = new THREE.RingGeometry(cfg.radius - 0.25, cfg.radius + 0.25, 128);
    const ringMat = new THREE.MeshBasicMaterial({
      color: cfg.color,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: cfg.opacity
    });
    const mesh = new THREE.Mesh(ringGeo, ringMat);
    mesh.rotation.set(cfg.tiltX, cfg.tiltY, 0);
    spatialBackdrop.add(mesh);
    return mesh;
  });

  spatialBackdrop.userData.halo = buildHalo();
  spatialBackdrop.add(spatialBackdrop.userData.halo);

  scene.add(spatialBackdrop);
}

function isConnected(link, nodeId) {
  const src = getLinkEndpointId(link.source);
  const tgt = getLinkEndpointId(link.target);
  return src === nodeId || tgt === nodeId;
}

function fireSynapticBurst(nodeId) {
  if (!commsGroup || !graph3D) return;
  graph3D.graphData().links
    .filter(l => isConnected(l, nodeId))
    .forEach(l => {
      const [source, target] = l.source.id === nodeId ? [l.source, l.target] : [l.target, l.source];
      [0, 0.18, 0.36].forEach(offset => bursts.push(createComet({ source, target }, offset, '#c4f4fa')));
    });
}

function applyLanguage() {
  const t = I18N[currentLang];
  document.getElementById('btn-lang').textContent = currentLang.toUpperCase();
  document.getElementById('hud-subtitle').innerHTML = t.subtitle;
  document.getElementById('lbl-inspector').textContent = t.inspector;
  document.getElementById('lbl-prompt').textContent = t.prompt;
  document.getElementById('lbl-cypher').textContent = t.cypher;
  document.getElementById('lbl-cypher-result').textContent = t.cypherResultLabel;
  document.getElementById('btn-clear-cypher').textContent = t.clearBtn;
  document.getElementById('btn-run-cypher').textContent = t.runBtn;
  const firstOpt = document.querySelector('#file-selector option[value=""]');
  if (firstOpt) firstOpt.textContent = t.pickFile;
  syncBackControl();
  renderBreadcrumb();
  syncFilterBar();
}

let toastTimer = null;

function showHudToast(message, durationMs = 2200) {
  const el = document.getElementById('hud-toast');
  if (!el) return;
  el.textContent = message;
  el.classList.add('visible');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    el.classList.remove('visible');
  }, durationMs);
}

function syncBackControl() {
  const btn = document.getElementById('btn-back');
  if (!btn) return;
  const t = I18N[currentLang];
  if (navStack.length === 0) {
    btn.disabled = true;
    btn.classList.add('is-root');
    btn.textContent = t.rootBadge;
    btn.title = t.rootToast;
  } else {
    btn.disabled = false;
    btn.classList.remove('is-root');
    btn.textContent = t.backBtn;
    btn.title = t.backTitle;
  }
}

function syncUnloadProtection() {
  if (navStack.length > 0) {
    window.onbeforeunload = e => {
      e.preventDefault();
      e.returnValue = '';
      return '';
    };
  } else {
    window.onbeforeunload = null;
  }
}

async function refreshContext(focusFile = null, repoName = activeRepoName) {
  const params = new URLSearchParams({ lang: currentLang });
  if (focusFile) params.set('focus_file', focusFile);
  const res = await fetch(`/api/context/${encodeURIComponent(repoName)}?${params.toString()}`);
  if (!res.ok) throw new Error(`Context request failed: ${res.status}`);
  const data = await res.json();
  document.getElementById('prompt-box').textContent = data.prompt_context;
  return data;
}

function renderBlastRadiusDetails(filePath, blastRadius) {
  const t = I18N[currentLang];
  const br = blastRadius || { coupled_files: [], active_decisions: [] };
  const coupled = br.coupled_files?.map(c => `${escapeHtml(c.file)} (${c.co_commits}x)`).join(', ') || t.none;
  const decs = br.active_decisions?.map(d => escapeHtml(d.title)).join(', ') || t.none;
  document.getElementById('node-details').innerHTML = `
    <strong>${escapeHtml(t.blastTitle)}:</strong> <code>${escapeHtml(filePath)}</code>
    <hr style="border-color:#1a273b;margin:8px 0"/>
    <strong>${escapeHtml(t.coupledLabel)}:</strong> ${coupled}<br/>
    <strong>${escapeHtml(t.guardrailsLabel)}:</strong> ${decs}
  `;
}

async function inspectNode(node) {
  const t = I18N[currentLang];
  selectedNodeId = node.id;
  updateSelectionVisuals();
  fireSynapticBurst(node.id);

  if (node.group === 'File') {
    const selector = document.getElementById('file-selector');
    if (!selector.hidden) selector.value = node.raw_id;
    document.getElementById('accordion-prompt').open = true;
    try {
      const ctx = await refreshContext(node.raw_id, node.repoName || activeRepoName);
      if (selectedNodeId === node.id) {
        renderBlastRadiusDetails(node.raw_id, ctx.blast_radius);
      }
    } catch (err) {
      document.getElementById('node-details').innerHTML = `
        <strong>File:</strong> <code>${escapeHtml(node.raw_id)}</code>
        <hr style="border-color:#1a273b;margin:8px 0"/>
        <span>${escapeHtml(err.message)}</span>
      `;
    }
    return;
  }

  const desc = (currentLang === 'es' ? node.description_es : node.description_en) || node.meta || '';
  let metricsHtml = '';
  if (node.group === 'Repository') {
    metricsHtml = `<br/><strong>${t.modulesLabel}:</strong> ${node.folderCount ?? 0} &nbsp;|&nbsp; <strong>${t.filesLabel}:</strong> ${node.fileCount ?? 0}`;
    refreshContext(null, node.raw_id).catch(() => {});
  } else if (node.group === 'Folder' && typeof node.fileCount === 'number') {
    metricsHtml = node.subfolderCount > 0
      ? `<br/><strong>${t.modulesLabel}:</strong> ${node.subfolderCount} &nbsp;|&nbsp; <strong>${t.filesLabel}:</strong> ${node.fileCount}`
      : `<br/><strong>${t.filesLabel}:</strong> ${node.fileCount}`;
  }

  const hintHtml = node.enterable
    ? `<div class="node-hint">${escapeHtml(t.dblClickHint)}</div>`
    : '';

  document.getElementById('node-details').innerHTML = `
    <strong>Type:</strong> ${escapeHtml(node.group)}<br/>
    <strong>Node:</strong> <code>${escapeHtml(node.label)}</code>
    ${metricsHtml}
    <hr style="border-color:#1a273b;margin:8px 0"/>
    <span>${escapeHtml(desc)}</span>
    ${hintHtml}
  `;
}

function renderBreadcrumb() {
  const t = I18N[currentLang];
  const crumbBar = document.getElementById('breadcrumb-bar');
  if (navStack.length === 0) {
    crumbBar.innerHTML = `<span class="crumb active">${escapeHtml(t.ecosystemRoot)} (${t.levelTag} 0)</span>`;
    return;
  }

  const parts = [`<span class="crumb clickable" data-depth="0">${escapeHtml(t.ecosystemRoot)}</span>`];
  navStack.forEach((frame, idx) => {
    const depth = idx + 1;
    const isLast = idx === navStack.length - 1;
    const label = escapeHtml(frame.label || frame.node?.label || '');
    if (isLast) {
      parts.push(`<span>&rsaquo;</span><span class="crumb active">${label} (${t.levelTag} ${depth})</span>`);
    } else {
      parts.push(`<span>&rsaquo;</span><span class="crumb clickable" data-depth="${depth}">${label}</span>`);
    }
  });

  crumbBar.innerHTML = parts.join(' ');
  crumbBar.querySelectorAll('.crumb.clickable').forEach(el => {
    el.addEventListener('click', () => navigateToDepth(Number(el.dataset.depth)));
  });
}

function syncFilterBar() {
  const filterBar = document.getElementById('filter-bar');
  const presentGroups = GROUP_ORDER.filter(g => currentLevelNodes.some(n => n.group === g));
  const labels = I18N[currentLang].groups;

  filterBar.innerHTML = '';
  presentGroups.forEach(grp => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.dataset.group = grp;
    btn.className = `badge ${GROUP_BADGE_CLASS[grp] || ''} ${activeGroups.has(grp) ? 'active' : ''}`.trim();
    btn.textContent = labels[grp] || grp;
    btn.addEventListener('click', () => {
      if (!graph3D) return;
      if (activeGroups.has(grp)) {
        activeGroups.delete(grp);
        btn.classList.remove('active');
      } else {
        activeGroups.add(grp);
        btn.classList.add('active');
      }
      renderActiveLevelGraph();
    });
    filterBar.appendChild(btn);
  });
}

function syncFileSelector(visibleNodes) {
  const selector = document.getElementById('file-selector');
  const visibleFiles = visibleNodes.filter(n => n.group === 'File');

  if (navStack.length === 0 || visibleFiles.length === 0) {
    selector.hidden = true;
    selector.value = '';
    return;
  }

  const prevValue = selector.value;
  selector.innerHTML = '';
  const defaultOpt = document.createElement('option');
  defaultOpt.value = '';
  defaultOpt.textContent = I18N[currentLang].pickFile;
  selector.appendChild(defaultOpt);

  visibleFiles.forEach(f => {
    const opt = document.createElement('option');
    opt.value = f.raw_id;
    opt.textContent = f.raw_id;
    selector.appendChild(opt);
  });

  const selectedNode = visibleFiles.find(f => f.id === selectedNodeId);
  if (selectedNode) {
    selector.value = selectedNode.raw_id;
  } else if (visibleFiles.some(f => f.raw_id === prevValue)) {
    selector.value = prevValue;
  } else {
    selector.value = '';
  }

  selector.hidden = false;
}

function renderActiveLevelGraph() {
  if (!graph3D) return;
  const visibleNodes = currentLevelNodes.filter(n => activeGroups.has(n.group));
  const visibleIds = new Set(visibleNodes.map(n => n.id));
  const visibleLinks = currentLevelLinks
    .filter(l => visibleIds.has(getLinkEndpointId(l.source)) && visibleIds.has(getLinkEndpointId(l.target)))
    .map(l => ({
      source: getLinkEndpointId(l.source),
      target: getLinkEndpointId(l.target),
      type: l.type,
      lateral: Boolean(l.lateral),
      sharedCommits: l.sharedCommits || 0,
      sharedDecisions: l.sharedDecisions || 0
    }));

  if (selectedNodeId && !visibleIds.has(selectedNodeId)) {
    selectedNodeId = null;
    document.getElementById('node-details').innerHTML = I18N[currentLang].placeholder;
  }

  animatedNodes.clear();
  graph3D.graphData({ nodes: visibleNodes, links: visibleLinks });
  resetComets(visibleLinks);
  syncFileSelector(visibleNodes);

  const levelLabel = navStack.length === 0
    ? 'LEVEL 0: ECOSYSTEM'
    : `LEVEL ${navStack.length}: ${navStack.map(f => f.label).join('/').toUpperCase()}`;

  document.getElementById('stats-bar').textContent =
    `[${levelLabel}]  NODES: ${visibleNodes.length}/${currentLevelNodes.length}  |  SYNAPSES: ${visibleLinks.length}`;
}

function activateCurrentView() {
  const view = navStack.length === 0
    ? buildLevel0View()
    : getChildrenForCurrentScope(navStack[navStack.length - 1]);

  currentLevelNodes = view.nodes.map(n => ({ ...stripLayoutProps(n) }));
  currentLevelLinks = view.links;
  activeRepoName = view.repoName || 'lia-context-graph';
  selectedNodeId = null;
  isHovering = false;

  // Enable all groups present in the newly entered level
  activeGroups.clear();
  currentLevelNodes.forEach(n => activeGroups.add(n.group));

  syncBackControl();
  syncUnloadProtection();
  renderBreadcrumb();
  syncFilterBar();
  renderActiveLevelGraph();
  showOverview();
  document.getElementById('node-details').innerHTML = I18N[currentLang].placeholder;
}

function enterNode(node) {
  if (!node || !node.enterable) return;
  if (node.group === 'Repository') {
    navStack.push({
      type: 'repo',
      repo: node.raw_id,
      prefix: '',
      label: node.label,
      node: stripLayoutProps(node)
    });
    activateCurrentView();
    refreshContext(null, node.raw_id).catch(() => {});
  } else if (node.group === 'Subsystem' && node.virtualChildren?.length) {
    navStack.push({
      type: 'subsystem',
      repo: activeRepoName,
      prefix: '',
      label: node.label,
      node: stripLayoutProps(node)
    });
    activateCurrentView();
  } else if (node.group === 'Folder' && navStack.length > 0) {
    const current = navStack[navStack.length - 1];
    const repo = node.repoName || current.repo;
    const nextPrefix = node.nextPrefix || `${current.prefix || ''}${node.label}/`;
    navStack.push({
      type: 'folder',
      repo,
      prefix: nextPrefix,
      label: node.label,
      node: stripLayoutProps(node)
    });
    activateCurrentView();
  }
}

function navigateToDepth(depth) {
  const targetDepth = Math.max(0, Math.min(depth, navStack.length));
  if (targetDepth === navStack.length) return;
  navStack = navStack.slice(0, targetDepth);
  if (targetDepth === 0) {
    document.getElementById('accordion-prompt').open = false;
    refreshContext(null, 'lia-context-graph').catch(() => {});
  }
  activateCurrentView();
}

function goBackLevel() {
  if (navStack.length === 0) return;
  navStack.pop();
  if (navStack.length === 0) {
    document.getElementById('accordion-prompt').open = false;
    refreshContext(null, 'lia-context-graph').catch(() => {});
  }
  activateCurrentView();
}

function showOverview() {
  if (!graph3D) return;
  graph3D.cameraPosition({ x: 0, y: 0, z: OVERVIEW_DISTANCE }, { x: 0, y: 0, z: 0 }, 900);
}

function clearSelection() {
  if (selectedNodeId === null) return;
  selectedNodeId = null;
  updateSelectionVisuals();
  document.getElementById('node-details').innerHTML = I18N[currentLang].placeholder;
  const selector = document.getElementById('file-selector');
  if (selector) selector.value = '';
  showOverview();
}

async function initGraph() {
  const container = document.getElementById('network');
  const res = await fetch('/api/graph');
  if (!res.ok) throw new Error(`Graph request failed: ${res.status}`);
  rawGraphData = await res.json();

  buildRepoFilesIndex(rawGraphData);
  buildLevel0Constellation(rawGraphData);

  const rect = container.getBoundingClientRect();

  graph3D = ForceGraph3D()(container)
    .width(rect.width)
    .height(rect.height)
    .backgroundColor('rgba(0,0,0,0)')
    .nodeThreeObject(createConstellationNode)
    .nodeLabel(n => {
      const color = getNodeColor(n);
      return `<div style="background:rgba(8,12,20,0.92);border:1px solid ${color};padding:6px 10px;border-radius:6px;font-size:12px;font-family:Consolas,monospace;">
        <strong style="color:${color}">[${escapeHtml(n.group)}]</strong> ${escapeHtml(n.label)}
      </div>`;
    })
    .linkColor(l => {
      const connected = isConnected(l, selectedNodeId);
      const isLateral = Boolean(l.lateral || l.type === 'COUPLED');
      if (connected && isLateral) return 'rgba(0, 242, 254, 0.95)';
      if (connected) return 'rgba(63, 208, 224, 0.75)';
      if (isLateral) return 'rgba(34, 211, 238, 0.20)';
      return 'rgba(70, 175, 225, 0.28)';
    })
    .linkWidth(l => {
      const connected = isConnected(l, selectedNodeId);
      const isLateral = Boolean(l.lateral || l.type === 'COUPLED');
      if (connected && isLateral) return 1.5;
      if (connected) return 0.9;
      if (isLateral) return 0.35;
      return 0.4;
    })
    .cooldownTime(Infinity)
    .enableNodeDrag(false)
    .onNodeClick(node => {
      const now = performance.now();
      if (lastNodeClick.id === node.id && (now - lastNodeClick.time) <= DOUBLE_CLICK_MS) {
        lastNodeClick = { id: null, time: 0 };
        if (node.enterable) {
          enterNode(node);
          return;
        }
      } else {
        lastNodeClick = { id: node.id, time: now };
      }
      inspectNode(node);
    })
    .onNodeHover(node => { isHovering = Boolean(node); })
    .onBackgroundClick(() => {
      const now = performance.now();
      if ((now - lastBgClickTime) <= DOUBLE_CLICK_MS) {
        lastBgClickTime = 0;
        if (navStack.length > 0) {
          goBackLevel();
          return;
        }
        showHudToast(I18N[currentLang].rootToast);
      } else {
        lastBgClickTime = now;
      }
      clearSelection();
    });

  graph3D.d3Force('charge').strength(-45);
  graph3D.d3Force('link').distance(56);
  graph3D.d3Force('center').strength(1.2);

  buildSpatialEnvironment(graph3D.scene());
  graphObject = graph3D.scene().children.find(o => typeof o.graphData === 'function') || null;
  commsGroup = new THREE.Group();
  (graphObject || graph3D.scene()).add(commsGroup);
  graph3D.cameraPosition({ z: OVERVIEW_DISTANCE });

  const bloomPass = new UnrealBloomPass(
    new THREE.Vector2(rect.width, rect.height),
    0.30,   // bloom strength
    0.50,   // radius
    0.32    // threshold
  );
  graph3D.postProcessingComposer().addPass(bloomPass);

  const clock = new THREE.Clock();
  let previous = 0;
  function animateSpace() {
    requestAnimationFrame(animateSpace);
    const time = clock.getElapsedTime();
    const delta = Math.min(time - previous, 0.1);
    previous = time;
    const beat = heartbeat(time);

    animatedNodes.forEach(item => animateNode(item, time, delta));
    animateComets(delta);
    bloomPass.strength = 0.22 + beat * 0.20;

    if (graphObject && !isHovering && selectedNodeId === null) {
      graphObject.rotation.y += SPIN_SPEED * delta;
    }
    if (time > SETTLE_SECONDS && !isHovering && selectedNodeId === null) {
      animateOrbits(delta);
    }
    if (spatialBackdrop) {
      spatialBackdrop.userData.dome.rotation.y += 0.05 * delta;
      animateHalo(spatialBackdrop.userData.halo, graph3D.camera(), time, beat);
    }

    spatialBackdrop?.userData?.rings?.forEach((ring, idx) => {
      ring.rotation.z += 0.0008 * (idx % 2 === 0 ? 1 : -1);
      const echo = heartbeat(time - 0.25 - idx * 0.18);
      ring.material.opacity = 0.07 + echo * 0.09;
    });
  }
  animateSpace();

  window.addEventListener('resize', () => {
    const r = container.getBoundingClientRect();
    graph3D.width(r.width).height(r.height);
  });

  activateCurrentView();
  applyLanguage();
  await refreshContext(null, 'lia-context-graph');
}

window.addEventListener('keydown', e => {
  if (e.key !== 'Escape') return;
  const activeTag = document.activeElement?.tagName;
  if (activeTag === 'TEXTAREA' || activeTag === 'INPUT' || activeTag === 'SELECT') {
    document.activeElement.blur();
    return;
  }
  e.preventDefault();
  if (navStack.length > 0) {
    goBackLevel();
  } else {
    if (selectedNodeId !== null) clearSelection();
    showHudToast(I18N[currentLang].rootToast);
  }
});

document.getElementById('file-selector').addEventListener('change', async e => {
  const filePath = e.target.value;
  if (!filePath) return;

  const matchingNode = currentLevelNodes.find(n => n.group === 'File' && n.raw_id === filePath);
  if (matchingNode) {
    selectedNodeId = matchingNode.id;
    updateSelectionVisuals();
    fireSynapticBurst(matchingNode.id);
  }

  document.getElementById('accordion-prompt').open = true;
  const ctx = await refreshContext(filePath, matchingNode?.repoName || activeRepoName);
  renderBlastRadiusDetails(filePath, ctx.blast_radius);
});

document.getElementById('btn-lang').addEventListener('click', () => {
  currentLang = currentLang === 'en' ? 'es' : 'en';
  applyLanguage();
  const selected = graph3D?.graphData().nodes.find(n => n.id === selectedNodeId);
  if (selected) {
    inspectNode(selected);
  } else {
    document.getElementById('node-details').innerHTML = I18N[currentLang].placeholder;
    refreshContext(null, activeRepoName).catch(() => {});
  }
});

document.getElementById('btn-back').addEventListener('click', () => {
  goBackLevel();
});

document.getElementById('btn-fit').addEventListener('click', () => {
  if (graph3D) showOverview();
});

document.getElementById('cypher-presets').addEventListener('change', e => {
  document.getElementById('cypher-input').value = e.target.value;
  runCypher();
});

async function runCypher() {
  const query = document.getElementById('cypher-input').value;
  const accordion = document.getElementById('accordion-cypher');
  const wrapper = document.getElementById('cypher-result-wrapper');
  const out = document.getElementById('cypher-output');

  accordion.open = true;
  wrapper.hidden = false;

  try {
    const res = await fetch('/api/cypher', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ query })
    });
    const data = await res.json();
    out.textContent = JSON.stringify(data, null, 2);
  } catch (err) {
    out.textContent = `Error: ${err.message}`;
  }
}

document.getElementById('btn-run-cypher').addEventListener('click', runCypher);
document.getElementById('btn-clear-cypher').addEventListener('click', () => {
  document.getElementById('cypher-output').textContent = '';
  document.getElementById('cypher-result-wrapper').hidden = true;
});

initGraph().catch(err => console.error(err));
