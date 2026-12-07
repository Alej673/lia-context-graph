/**
 * @fileoverview Static configuration, color palette, virtual L-IA ecosystem definitions,
 * repository metadata, and bilingual (EN/ES) I18N dictionary for the 3D Context Graph HUD.
 */

// Role-based palette avoiding blue saturation against the #080c14 / #22d3ee dome
export const GROUP_COLORS = {
  Core: '#00f2fe',        // L-IA Core (cyan)
  Repository: '#e2e8f0',  // Git Repositories (pearl white)
  Subsystem: '#a855f7',   // Cognitive Subsystems (violet)
  Folder: '#f59e0b',      // Container Folders (amber/gold)
  Artifact: '#4ade80',    // Subsystem Memory / Telemetry Artifacts (neon green)
  File: '#10b981',        // Leaf Source Files (emerald)
  Decision: '#fb7185'     // Architectural Decisions / Guardrails (rose)
};

export const ACCENT = '#22d3ee';
export const ACCENT_RGB = '34, 211, 238';
export const GROUP_ORDER = ['Core', 'Repository', 'Subsystem', 'Folder', 'Artifact', 'File', 'Decision'];
export const GROUP_BADGE_CLASS = {
  Core: 'badge-core',
  Repository: 'badge-repo',
  Subsystem: 'badge-subsystem',
  Folder: 'badge-folder',
  Artifact: 'badge-artifact',
  File: 'badge-file',
  Decision: 'badge-decision'
};
export const ACTIVE_PARENT_ID = 'Core:ActiveParent';

/**
 * Resolves the display hex color for a constellation node based on its group.
 * @param {{group?: string}} node - Graph node object containing a group identifier.
 * @returns {string} Hex color string for the node's group, or a muted slate fallback.
 */
export function getNodeColor(node) {
  return GROUP_COLORS[node.group] || '#94a3b8';
}

export const CORE_NODE = {
  id: 'Core:L-IA',
  raw_id: 'L-IA',
  label: 'L-IA',
  group: 'Core',
  description_en: 'Central AI Orchestrator & Communicator. Coordinates local/cloud inference, episodic graph memory, voice pipelines, and system sensors.',
  description_es: 'Orquestador y Comunicador Central de IA. Coordina inferencia local/nube, memoria episódica en grafo, voz y sensores del sistema.',
  enterable: false
};

// Ecosystem subsystems connected to L-IA so Level 0 feels like a unified living organism
export const ECOSYSTEM_SUBSYSTEMS = [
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

export const REPO_DESCRIPTIONS = {
  'L-IA': {
    en: 'Main hybrid desktop AI assistant codebase (Python FastAPI, voice STT/TTS, Tuya IoT, React/Tauri UI).',
    es: 'Código base principal del asistente de escritorio híbrido L-IA (Python FastAPI, voz STT/TTS, IoT Tuya, interfaz React/Tauri).'
  },
  'lia-context-graph': {
    en: 'Embedded Relate (Neo4j) episodic memory engine, Git commit ingestor, 2-hop Blast Radius analyzer, and 3D HUD.',
    es: 'Motor embebido de memoria episódica sobre Relate (Neo4j), ingestor de commits Git, analizador de Blast Radius y HUD 3D.'
  }
};

export const I18N = {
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
    artifactCountLabel: 'Indexed Units / Records',
    coupledLabel: 'Coupled',
    guardrailsLabel: 'Guardrails',
    blastTitle: '2-Hop Blast Radius',
    ecosystemRoot: 'L-IA Ecosystem',
    levelTag: 'Level',
    none: 'None',
    activeGuardrail: 'ACTIVE GUARDRAIL',
    supersededGuardrail: 'SUPERSEDED',
    replacedBy: 'Replaced by',
    supersedeReason: 'Reason',
    groups: {
      Core: 'L-IA Core',
      Repository: 'Repository',
      Subsystem: 'Subsystem',
      Folder: 'Folder',
      Artifact: 'Artifact',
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
    artifactCountLabel: 'Unidades / Registros Indexados',
    coupledLabel: 'Acoplados',
    guardrailsLabel: 'Guardrails',
    blastTitle: 'Radio de Impacto (2 saltos)',
    ecosystemRoot: 'Ecosistema L-IA',
    levelTag: 'Nivel',
    none: 'Ninguno',
    activeGuardrail: 'GUARDRAIL ACTIVO',
    supersededGuardrail: 'REEMPLAZADA',
    replacedBy: 'Reemplazada por',
    supersedeReason: 'Motivo',
    groups: {
      Core: 'Núcleo L-IA',
      Repository: 'Repositorio',
      Subsystem: 'Subsistema',
      Folder: 'Carpeta',
      Artifact: 'Artefacto',
      File: 'Archivo',
      Decision: 'Decisión'
    }
  }
};
