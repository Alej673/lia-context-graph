/**
 * @fileoverview Main frontend controller for the L-IA 3D Context Graph HUD: manages ForceGraph3D
 * initialization, recursive scope navigation, smooth arc camera tweening, inspector and
 * decision lifecycle UI rendering, bilingual switching, and backend API queries.
 */

import * as THREE from 'https://esm.sh/three@0.187.0';
import ForceGraph3D from 'https://esm.sh/3d-force-graph@1.76.0?deps=three@0.187.0';
import { UnrealBloomPass } from 'https://esm.sh/three@0.187.0/examples/jsm/postprocessing/UnrealBloomPass.js';

import {
  GROUP_ORDER,
  GROUP_BADGE_CLASS,
  I18N,
  getNodeColor
} from './config.js';
import {
  escapeHtml,
  getLinkEndpointId,
  stripLayoutProps,
  isConnected,
  buildRepoFilesIndex,
  buildLevel0Constellation,
  buildLevel0View,
  getChildrenForCurrentScope
} from './graph_tree.js';
import {
  OVERVIEW_DISTANCE,
  SPIN_SPEED,
  LINK_MATERIALS,
  animatedNodes,
  heartbeat,
  createConstellationNode,
  createCurvedLinkMesh,
  updateCurvedLinkMesh,
  updateNodeSelectionVisuals,
  updateNodeHoverVisuals,
  animateNode,
  initCommsGroup,
  resetComets,
  animateComets,
  fireSynapticBurst,
  animateOrbits,
  buildSpatialEnvironment,
  animateHalo
} from './space_fx.js';

let currentLang = 'en';
let selectedNodeId = null;
let rawGraphData = { nodes: [], links: [] };
let repoFilesMap = new Map();
let level0Nodes = [];
let level0Links = [];
let graph3D = null;
let graphObject = null;
let spatialBackdrop = null;
let hoveredNodeId = null;
let currentSpinSpeed = SPIN_SPEED;

// Recursive navigation stack: [] => Level 0, [frame1, frame2, ...] => Level N
let navStack = [];
let currentLevelNodes = [];
let currentLevelLinks = [];
let activeRepoName = 'lia-context-graph';
const activeGroups = new Set(GROUP_ORDER);

const DOUBLE_CLICK_MS = 320;
let lastNodeClick = { id: null, time: 0 };
let lastBgClickTime = 0;
let toastTimer = null;

/**
 * Selects the Three.js filament material for a link based on link type and node selection state.
 * Styles `SUPERSEDES` edges in translucent coral (`rgba(251, 113, 133, 0.50)`) to distinguish
 * historical decision evolution from structural dependencies.
 * @param {{source: string|Object, target: string|Object, type?: string, lateral?: boolean}} l - Graph link object.
 * @returns {THREE.MeshBasicMaterial} Material instance from `LINK_MATERIALS`.
 */
function getLinkMaterial(l) {
  if (l.type === 'SUPERSEDES') {
    if (selectedNodeId !== null) {
      return isConnected(l, selectedNodeId)
        ? LINK_MATERIALS.supersedesActive
        : LINK_MATERIALS.supersedesDimmed;
    }
    return LINK_MATERIALS.supersedes;
  }
  if (selectedNodeId !== null) {
    return isConnected(l, selectedNodeId) ? LINK_MATERIALS.active : LINK_MATERIALS.dimmed;
  }
  return l.lateral ? LINK_MATERIALS.lateral : LINK_MATERIALS.idle;
}

/**
 * Computes the world-space thickness of a link filament based on link type and selection focus.
 * @param {{source: string|Object, target: string|Object, type?: string, lateral?: boolean}} l - Graph link object.
 * @returns {number} Filament diameter in world units.
 */
function getLinkWidth(l) {
  if (selectedNodeId !== null) {
    return isConnected(l, selectedNodeId) ? 0.38 : 0.08;
  }
  if (l.type === 'SUPERSEDES') return 0.28;
  return l.lateral ? 0.12 : 0.16;
}

/**
 * Computes the quadratic Bézier curvature amplitude for a link filament.
 * @param {{type?: string, lateral?: boolean}} l - Graph link object.
 * @returns {number} Curvature ratio relative to link span.
 */
function getLinkCurvature(l) {
  if (l.type === 'SUPERSEDES') return 0.26;
  return l.lateral ? 0.22 : 0.14;
}

/**
 * Computes a deterministic arc rotation angle in `[0, 2π)` so parallel links fan out in 3D space.
 * @param {{source: string|Object, target: string|Object, type?: string}} l - Graph link object.
 * @returns {number} Plane rotation angle in radians.
 */
function getLinkCurveRotation(l) {
  const key = `${getLinkEndpointId(l.source)}->${getLinkEndpointId(l.target)}:${l.type || ''}`;
  let hash = 0;
  for (let i = 0; i < key.length; i++) {
    hash = (hash * 31 + key.charCodeAt(i)) >>> 0;
  }
  return ((hash % 360) * Math.PI) / 180;
}

/**
 * Refreshes node selection scaling and forces ForceGraph3D to re-evaluate link materials and widths.
 * @returns {void}
 */
function updateSelectionVisuals() {
  updateNodeSelectionVisuals(selectedNodeId);
  if (graph3D) {
    graph3D.graphData().links.forEach(l => {
      if (l.__filamentMesh) {
        l.__filamentMesh.material = getLinkMaterial(l);
      }
    });
    graph3D.linkMaterial(graph3D.linkMaterial());
    graph3D.linkWidth(graph3D.linkWidth());
  }
}

// ---- Smooth camera: position and look-at point travel together ----
const CAMERA_SECONDS = 1.4;
let cameraTween = null;

/**
 * Offsets the camera view frustum slightly so the constellation and focused nodes sit
 * centered inside the unobstructed viewport area outside `.hud-header`.
 * @returns {void}
 */
function syncCameraOpticalCenter() {
  if (!graph3D) return;
  const container = document.getElementById('network');
  if (!container) return;
  const netRect = container.getBoundingClientRect();
  const w = netRect.width;
  const h = netRect.height;
  if (w <= 0 || h <= 0) return;

  const hud = document.querySelector('.hud-header');
  const hudRect = hud ? hud.getBoundingClientRect() : null;
  const hudBottom = hudRect ? Math.max(0, hudRect.bottom - netRect.top) : 0;
  const hudWidth = hudRect ? hudRect.width : 0;

  const shiftDown = Math.min(h * 0.09, hudBottom * 0.24);
  const shiftRight = w > 640 ? Math.min(w * 0.06, hudWidth * 0.12) : 0;

  const camera = graph3D.camera();
  camera.setViewOffset(w, h, -shiftRight, -shiftDown, w, h);
  camera.updateProjectionMatrix();
}

/**
 * Starts a smooth spherical-arc camera tween toward a new eye position and look-at target.
 * @param {THREE.Vector3} position - Destination camera position in world coordinates.
 * @param {THREE.Vector3} target - Destination orbit-controls look-at target.
 * @param {Object|null} [targetNode=null] - Optional tracked node to keep locked during the tween.
 * @returns {void}
 */
function flyTo(position, target, targetNode = null) {
  if (!graph3D) return;
  const camera = graph3D.camera();
  const controls = graph3D.controls();
  const fromTarget = controls.target.clone();
  const fromOffset = camera.position.clone().sub(fromTarget);
  const toOffset = position.clone().sub(target);
  const fromDir = fromOffset.lengthSq() > 1e-6 ? fromOffset.clone().normalize() : new THREE.Vector3(0, 0, 1);
  const toDir = toOffset.lengthSq() > 1e-6 ? toOffset.clone().normalize() : new THREE.Vector3(0, 0, 1);
  const turn = new THREE.Quaternion();
  if (fromDir.dot(toDir) < -0.999) {
    turn.setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI);
  } else {
    turn.setFromUnitVectors(fromDir, toDir);
  }

  cameraTween = {
    elapsed: 0,
    fromTarget,
    toTarget: target.clone(),
    targetNode,
    fromDir,
    turn,
    fromDistance: fromOffset.length(),
    toDistance: toOffset.length(),
    fromUp: camera.up.clone()
  };
  controls.enabled = false;
}

/**
 * Cancels any active camera tween and restores interactive orbit controls.
 * @returns {void}
 */
function stopCameraTween() {
  if (!cameraTween) return;
  cameraTween = null;
  const controls = graph3D.controls();
  controls.enabled = true;
  controls.update();
}

/**
 * Advances the active camera arc tween for the current animation frame.
 * @param {number} delta - Frame delta time in seconds.
 * @returns {void}
 */
function animateCamera(delta) {
  if (!cameraTween) return;
  const c = cameraTween;
  c.elapsed += delta;
  const t = Math.min(1, c.elapsed / CAMERA_SECONDS);
  const e = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; // ease in and out

  if (c.targetNode && c.targetNode.x !== undefined) {
    c.toTarget.copy(worldPositionOf(c.targetNode));
  }

  const camera = graph3D.camera();
  const controls = graph3D.controls();
  controls.target.lerpVectors(c.fromTarget, c.toTarget, e);
  // Travel on an arc around the target, so it never cuts through the graph
  const dir = c.fromDir.clone().applyQuaternion(new THREE.Quaternion().slerp(c.turn, e));
  const distance = c.fromDistance + (c.toDistance - c.fromDistance) * e;
  camera.position.copy(controls.target).addScaledVector(dir, distance);
  camera.up.lerpVectors(c.fromUp, new THREE.Vector3(0, 1, 0), e).normalize();
  camera.lookAt(controls.target);

  if (t === 1) stopCameraTween();
}

/**
 * Converts a node's simulation coordinates into world space accounting for graph rotation.
 * @param {{x?: number, y?: number, z?: number}} node - Graph node object.
 * @returns {THREE.Vector3} Node world-space position vector.
 */
function worldPositionOf(node) {
  const pos = new THREE.Vector3(node.x || 0, node.y || 0, node.z || 0);
  if (graphObject) {
    graphObject.updateMatrixWorld(true);
    graphObject.localToWorld(pos);
  }
  return pos;
}

/**
 * Pins the focused node and any unpinned connected neighbors in simulation space
 * so `d3-force` cannot drift their positions during or after the camera flight.
 * @param {Object} node - Focused graph node.
 * @returns {void}
 */
function freezeNodeCoordinates(node) {
  if (!graph3D || !node || node.x === undefined) return;
  node.fx = node.x;
  node.fy = node.y;
  node.fz = node.z;
  graph3D.graphData().links.forEach(l => {
    if (!isConnected(l, node.id)) return;
    const other = l.source.id === node.id ? l.target : l.source;
    if (other && other.x !== undefined && other.fx === undefined) {
      other.fx = other.x;
      other.fy = other.y;
      other.fz = other.z;
    }
  });
}

/**
 * Frames the selected node from a clear exterior radial angle and zooms closely enough
 * to inspect both the node and its immediate perimeter-trimmed connections.
 * @param {Object} node - Selected graph node with populated coordinates.
 * @returns {void}
 */
// Centers the node and backs off enough to keep its connections on screen
function focusCameraOnNode(node) {
  if (!graph3D || !node || node.x === undefined) return;
  freezeNodeCoordinates(node);
  const target = worldPositionOf(node);
  const camera = graph3D.camera();

  let reach = 0;
  graph3D.graphData().links.forEach(l => {
    if (!isConnected(l, node.id)) return;
    const other = l.source.id === node.id ? l.target : l.source;
    if (other.x !== undefined) reach = Math.max(reach, target.distanceTo(worldPositionOf(other)));
  });

  const halfFov = THREE.MathUtils.degToRad(camera.fov / 2);
  const fit = reach / (Math.tan(halfFov) * Math.min(1, camera.aspect));
  const distance = THREE.MathUtils.clamp(fit * 1.05, 85, 220);

  let dir;
  if (target.lengthSq() > 1) {
    dir = target.clone().normalize();
    dir.y = THREE.MathUtils.clamp(dir.y * 0.5 + 0.22, -0.35, 0.45);
  } else {
    dir = camera.position.clone().sub(graph3D.controls().target);
    if (dir.lengthSq() < 1e-4) dir.set(0, 0.22, 1);
    dir.normalize();
    dir.y = THREE.MathUtils.clamp(dir.y, 0.12, 0.40);
  }
  dir.normalize();

  flyTo(target.clone().addScaledVector(dir, distance), target, node);
}

/**
 * Applies the active `I18N` language strings to static HUD labels, controls, breadcrumbs, and filter pills.
 * @returns {void}
 */
// ---- HUD & Inspection ----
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
  requestAnimationFrame(syncCameraOpticalCenter);
}

/**
 * Displays a temporary status toast banner at the bottom of the graph viewport.
 * @param {string} message - Localized message text to display.
 * @param {number} [durationMs=2200] - Visibility duration in milliseconds.
 * @returns {void}
 */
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

/**
 * Synchronizes the header Back/ROOT button state and label with `navStack.length`.
 * @returns {void}
 */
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

/**
 * Enables a browser unload confirmation prompt while drilled below Level 0 to protect navigation state.
 * @returns {void}
 */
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

/**
 * Returns the active `:Subsystem` raw_id when the navigation stack is currently inside a subsystem scope.
 * @returns {string|null} Active subsystem ID or `null`.
 */
function getActiveSubsystemId() {
  const top = navStack[navStack.length - 1];
  return top && top.type === 'subsystem' ? top.node?.raw_id || null : null;
}

/**
 * Fetches LLM prompt context and optional file blast-radius details from `/api/context/{repoName}`.
 * @param {string|null} [focusFile=null] - Optional repository-relative file path to analyze.
 * @param {string} [repoName=activeRepoName] - Target repository name.
 * @returns {Promise<Object>} Parsed JSON response containing `prompt_context`, `hotspots`, and `blast_radius`.
 */
async function refreshContext(focusFile = null, repoName = activeRepoName) {
  const params = new URLSearchParams({ lang: currentLang });
  if (focusFile) params.set('focus_file', focusFile);
  const res = await fetch(`/api/context/${encodeURIComponent(repoName)}?${params.toString()}`);
  if (!res.ok) throw new Error(`Context request failed: ${res.status}`);
  const data = await res.json();
  document.getElementById('prompt-box').textContent = data.prompt_context;
  return data;
}

/**
 * Fetches LLM prompt context for a `:Subsystem` and optional connected `:Artifact`/`:Decision` item.
 * @param {string} subsystemId - Target subsystem raw ID (e.g. `'RAG-Memory'`).
 * @param {string|null} [focusItem=null] - Optional connected child raw ID or label.
 * @returns {Promise<Object>} Parsed JSON response containing `prompt_context`.
 */
async function refreshSubsystemContext(subsystemId, focusItem = null) {
  const params = new URLSearchParams({ lang: currentLang });
  if (focusItem) params.set('focus_item', focusItem);
  const res = await fetch(`/api/context/subsystem/${encodeURIComponent(subsystemId)}?${params.toString()}`);
  if (!res.ok) throw new Error(`Subsystem context request failed: ${res.status}`);
  const data = await res.json();
  document.getElementById('prompt-box').textContent = data.prompt_context;
  return data;
}

/**
 * Renders 2-hop blast radius details (co-modified files and active guardrails) in the inspector card.
 * @param {string} filePath - Inspected file path.
 * @param {{coupled_files?: Array<Object>, active_decisions?: Array<Object>}|null} blastRadius - Blast radius payload.
 * @returns {void}
 */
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

/**
 * Selects and focuses a node, triggers a synaptic burst, and populates the inspector card
 * including file blast radius or decision lifecycle status (`ACTIVE GUARDRAIL` vs `SUPERSEDED`).
 * @param {Object} node - Clicked or selected graph node object.
 * @returns {Promise<void>}
 */
async function inspectNode(node) {
  const t = I18N[currentLang];
  selectedNodeId = node.id;
  updateSelectionVisuals();
  fireSynapticBurst(graph3D, node.id);
  focusCameraOnNode(node);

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
  const activeSubId = getActiveSubsystemId();
  let metricsHtml = '';
  if (node.group === 'Repository') {
    metricsHtml = `<br/><strong>${t.modulesLabel}:</strong> ${node.folderCount ?? 0} &nbsp;|&nbsp; <strong>${t.filesLabel}:</strong> ${node.fileCount ?? 0}`;
    refreshContext(null, node.raw_id).catch(() => {});
  } else if (node.group === 'Subsystem') {
    refreshSubsystemContext(node.raw_id).catch(() => {});
  } else if (node.group === 'Folder' && typeof node.fileCount === 'number') {
    metricsHtml = node.subfolderCount > 0
      ? `<br/><strong>${t.modulesLabel}:</strong> ${node.subfolderCount} &nbsp;|&nbsp; <strong>${t.filesLabel}:</strong> ${node.fileCount}`
      : `<br/><strong>${t.filesLabel}:</strong> ${node.fileCount}`;
  } else if (node.group === 'Artifact') {
    const count = typeof node.itemCount === 'number' ? node.itemCount : 0;
    metricsHtml = `<br/><strong>${escapeHtml(t.artifactCountLabel)}:</strong> ${count}`;
    if (activeSubId) {
      document.getElementById('accordion-prompt').open = true;
      refreshSubsystemContext(activeSubId, node.raw_id).catch(() => {});
    }
  } else if (node.group === 'Decision') {
    const isSuperseded = node.status === 'superseded';
    const statusClass = isSuperseded ? 'decision-status-superseded' : 'decision-status-active';
    const statusLabel = isSuperseded ? t.supersededGuardrail : t.activeGuardrail;
    const supersededDetails = isSuperseded
      ? `
        <div class="decision-lifecycle-meta">
          <div><strong>${escapeHtml(t.replacedBy)}:</strong> <code>${escapeHtml(node.superseded_by || t.none)}</code></div>
          <div><strong>${escapeHtml(t.supersedeReason)}:</strong> ${escapeHtml(node.superseded_reason || t.none)}</div>
        </div>
      `
      : '';
    metricsHtml = `
      <div class="decision-status-row">
        <span class="decision-status-badge ${statusClass}">${escapeHtml(statusLabel)}</span>
      </div>
      ${supersededDetails}
    `;
    if (activeSubId) {
      document.getElementById('accordion-prompt').open = true;
      refreshSubsystemContext(activeSubId, node.raw_id).catch(() => {});
    }
  } else if (node.group === 'Core' && activeSubId) {
    refreshSubsystemContext(activeSubId).catch(() => {});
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

/**
 * Renders the interactive navigation breadcrumb trail reflecting `navStack`.
 * @returns {void}
 */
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

/**
 * Rebuilds the group-filter badge bar for node types present at the active scope level.
 * @returns {void}
 */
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

/**
 * Populates and toggles the sidebar file selector dropdown for visible File nodes.
 * @param {Array<Object>} visibleNodes - Filtered nodes currently rendered in the 3D scene.
 * @returns {void}
 */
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

/**
 * Filters `currentLevelNodes` and `currentLevelLinks` by active group toggles and pushes
 * the resulting graph payload into ForceGraph3D, resetting comets and HUD metrics.
 * @returns {void}
 */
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
      reason: l.reason || '',
      lateral: Boolean(l.lateral),
      sharedCommits: l.sharedCommits || 0,
      sharedDecisions: l.sharedDecisions || 0
    }));

  if (selectedNodeId && !visibleIds.has(selectedNodeId)) {
    selectedNodeId = null;
    document.getElementById('node-details').innerHTML = I18N[currentLang].placeholder;
  }

  animatedNodes.clear();
  hoveredNodeId = null;
  updateNodeHoverVisuals(null);
  graph3D.graphData({ nodes: visibleNodes, links: visibleLinks });
  resetComets(visibleLinks);
  syncFileSelector(visibleNodes);

  const levelLabel = navStack.length === 0
    ? 'LEVEL 0: ECOSYSTEM'
    : `LEVEL ${navStack.length}: ${navStack.map(f => f.label).join('/').toUpperCase()}`;

  document.getElementById('stats-bar').textContent =
    `[${levelLabel}]  NODES: ${visibleNodes.length}/${currentLevelNodes.length}  |  SYNAPSES: ${visibleLinks.length}`;
}

/**
 * Projects the active `navStack` level, resets filters and selection, updates HUD controls,
 * renders the 3D graph, and flies the camera to the overview distance.
 * @returns {void}
 */
function activateCurrentView() {
  const view = navStack.length === 0
    ? buildLevel0View(level0Nodes, level0Links, currentLang)
    : getChildrenForCurrentScope(navStack[navStack.length - 1], {
        rawGraphData,
        repoFilesMap,
        level: navStack.length,
        activeRepoName
      });

  currentLevelNodes = view.nodes.map(n => ({ ...stripLayoutProps(n) }));
  currentLevelLinks = view.links;
  activeRepoName = view.repoName || 'lia-context-graph';
  selectedNodeId = null;
  hoveredNodeId = null;
  updateNodeHoverVisuals(null);

  // Enable all groups present in the newly entered level
  activeGroups.clear();
  currentLevelNodes.forEach(n => activeGroups.add(n.group));

  syncBackControl();
  syncUnloadProtection();
  renderBreadcrumb();
  syncFilterBar();
  renderActiveLevelGraph();
  requestAnimationFrame(syncCameraOpticalCenter);
  showOverview();
  document.getElementById('node-details').innerHTML = I18N[currentLang].placeholder;
}

/**
 * Drills down into an enterable Repository, Subsystem, or Folder node by pushing a frame onto `navStack`.
 * @param {Object} node - Target node to enter.
 * @returns {void}
 */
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
    refreshSubsystemContext(node.raw_id).catch(() => {});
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

/**
 * Navigates directly up the breadcrumb hierarchy to the requested stack depth.
 * @param {number} depth - Target `navStack` length (`0` returns to Level 0 ecosystem).
 * @returns {void}
 */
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

/**
 * Pops one level off `navStack` and reactivates the parent scope view.
 * @returns {void}
 */
function goBackLevel() {
  if (navStack.length === 0) return;
  navStack.pop();
  if (navStack.length === 0) {
    document.getElementById('accordion-prompt').open = false;
    refreshContext(null, 'lia-context-graph').catch(() => {});
  }
  activateCurrentView();
}

/**
 * Flies the camera back to the centered constellation overview position.
 * @returns {void}
 */
function showOverview() {
  if (!graph3D) return;
  flyTo(new THREE.Vector3(0, 0, OVERVIEW_DISTANCE), new THREE.Vector3(0, 0, 0));
}

/**
 * Clears the active node selection, restores default inspector text, and returns to overview.
 * @returns {void}
 */
function clearSelection() {
  if (selectedNodeId === null) return;
  selectedNodeId = null;
  updateSelectionVisuals();
  document.getElementById('node-details').innerHTML = I18N[currentLang].placeholder;
  const selector = document.getElementById('file-selector');
  if (selector) selector.value = '';
  showOverview();
}

/**
 * Fetches `/api/graph`, initializes ForceGraph3D, bloom post-processing, spatial backdrop,
 * animation loop, resize observer, and initial Level 0 context.
 * @returns {Promise<void>}
 */
async function initGraph() {
  const container = document.getElementById('network');
  const res = await fetch('/api/graph');
  if (!res.ok) throw new Error(`Graph request failed: ${res.status}`);
  rawGraphData = await res.json();

  repoFilesMap = buildRepoFilesIndex(rawGraphData);
  const constellation = buildLevel0Constellation(rawGraphData, repoFilesMap);
  level0Nodes = constellation.nodes;
  level0Links = constellation.links;

  const rect = container.getBoundingClientRect();

  graph3D = ForceGraph3D({ controlType: 'orbit' })(container)
    .width(rect.width)
    .height(rect.height)
    .backgroundColor('rgba(0,0,0,0)')
    .nodeThreeObject(node => createConstellationNode(node, selectedNodeId))
    .nodeLabel(n => {
      const color = getNodeColor(n);
      return `<div style="background:rgba(8,12,20,0.92);border:1px solid ${color};padding:6px 10px;border-radius:8px;font-size:12px;font-family:'JetBrains Mono',monospace;">
        <strong style="color:${color}">[${escapeHtml(n.group)}]</strong> ${escapeHtml(n.label)}
      </div>`;
    })
    .linkMaterial(getLinkMaterial)
    .linkWidth(getLinkWidth)
    .linkResolution(10)
    .linkCurvature(getLinkCurvature)
    .linkCurveRotation(getLinkCurveRotation)
    .linkThreeObject(l => createCurvedLinkMesh(l, getLinkMaterial(l)))
    .linkPositionUpdate((mesh, coords, l) => updateCurvedLinkMesh(
      mesh,
      coords.start,
      coords.end,
      l,
      {
        radius: getLinkWidth(l) * 0.5,
        material: getLinkMaterial(l),
        curvature: getLinkCurvature(l),
        curveRotation: getLinkCurveRotation(l)
      }
    ))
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
    .onNodeHover(node => {
      hoveredNodeId = node ? node.id : null;
      updateNodeHoverVisuals(hoveredNodeId);
      if (node && node.x !== undefined) {
        node.fx = node.x;
        node.fy = node.y;
        node.fz = node.z;
        node.vx = 0;
        node.vy = 0;
        node.vz = 0;
      }
    })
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

  spatialBackdrop = buildSpatialEnvironment(graph3D.scene());
  graphObject = graph3D.scene().children.find(o => typeof o.graphData === 'function') || null;
  initCommsGroup(graphObject || graph3D.scene());
  graph3D.cameraPosition({ z: OVERVIEW_DISTANCE });

  const controls = graph3D.controls();
  if (controls) {
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
  }
  syncCameraOpticalCenter();

  const bloomPass = new UnrealBloomPass(
    new THREE.Vector2(rect.width, rect.height),
    0.30,   // bloom strength
    0.50,   // radius
    0.32    // threshold
  );
  graph3D.postProcessingComposer().addPass(bloomPass);

  // A click, drag or wheel from the user takes control of the camera back
  ['pointerdown', 'wheel'].forEach(type =>
    container.addEventListener(type, stopCameraTween, { capture: true, passive: true })
  );

  let bloomLevel = 1; // fades the bloom down while a node is selected
  const clock = new THREE.Clock();
  let previous = 0;
  /**
   * Main `requestAnimationFrame` render loop updating nodes, comets, camera tweens,
   * heartbeat bloom, orbital drift, and spatial backdrop rings.
   * @returns {void}
   */
  function animateSpace() {
    requestAnimationFrame(animateSpace);
    const time = clock.getElapsedTime();
    const delta = Math.min(time - previous, 0.1);
    previous = time;
    const beat = heartbeat(time);

    animatedNodes.forEach(item => animateNode(item, time, delta));
    animateComets(delta);
    animateCamera(delta);
    bloomLevel += ((selectedNodeId === null ? 1 : 0.25) - bloomLevel) * Math.min(1, delta * 4);
    bloomPass.strength = (0.22 + beat * 0.20) * bloomLevel;

    const targetSpin = (!hoveredNodeId && selectedNodeId === null) ? SPIN_SPEED : 0;
    currentSpinSpeed += (targetSpin - currentSpinSpeed) * Math.min(1, delta * 8);
    if (graphObject && currentSpinSpeed > 1e-4) {
      graphObject.rotation.y += currentSpinSpeed * delta;
    }
    if (selectedNodeId === null) {
      animateOrbits(graph3D, delta, hoveredNodeId);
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

  new ResizeObserver(() => {
    const r = container.getBoundingClientRect();
    graph3D.width(r.width).height(r.height);
    syncCameraOpticalCenter();
  }).observe(container);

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

  const liveNode = graph3D?.graphData().nodes.find(n => n.group === 'File' && n.raw_id === filePath);
  const matchingNode = liveNode || currentLevelNodes.find(n => n.group === 'File' && n.raw_id === filePath);
  if (matchingNode) {
    selectedNodeId = matchingNode.id;
    updateSelectionVisuals();
    fireSynapticBurst(graph3D, matchingNode.id);
    focusCameraOnNode(matchingNode);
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
    const activeSubId = getActiveSubsystemId();
    if (activeSubId) {
      refreshSubsystemContext(activeSubId).catch(() => {});
    } else {
      refreshContext(null, activeRepoName).catch(() => {});
    }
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

/**
 * Executes a read-only Cypher query against `/api/cypher` and prints the JSON response.
 * @returns {Promise<void>}
 */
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
