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
  SETTLE_SECONDS,
  LINK_MATERIALS,
  animatedNodes,
  heartbeat,
  createConstellationNode,
  updateNodeSelectionVisuals,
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
let isHovering = false;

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

function getLinkMaterial(l) {
  if (selectedNodeId !== null) {
    return isConnected(l, selectedNodeId) ? LINK_MATERIALS.active : LINK_MATERIALS.dimmed;
  }
  return l.lateral ? LINK_MATERIALS.lateral : LINK_MATERIALS.idle;
}

function updateSelectionVisuals() {
  updateNodeSelectionVisuals(selectedNodeId);
  if (graph3D) {
    graph3D.linkMaterial(graph3D.linkMaterial());
    graph3D.linkWidth(graph3D.linkWidth());
  }
}

// ---- Smooth camera: position and look-at point travel together ----
const CAMERA_SECONDS = 1.4;
let cameraTween = null;

function flyTo(position, target) {
  if (!graph3D) return;
  const camera = graph3D.camera();
  const controls = graph3D.controls();
  const fromTarget = controls.target.clone();
  const fromOffset = camera.position.clone().sub(fromTarget);
  const toOffset = position.clone().sub(target);
  cameraTween = {
    elapsed: 0,
    fromTarget,
    toTarget: target.clone(),
    fromDir: fromOffset.clone().normalize(),
    turn: new THREE.Quaternion().setFromUnitVectors(
      fromOffset.clone().normalize(), toOffset.clone().normalize()
    ),
    fromDistance: fromOffset.length(),
    toDistance: toOffset.length(),
    fromUp: camera.up.clone()
  };
  controls.enabled = false;
}

function stopCameraTween() {
  if (!cameraTween) return;
  cameraTween = null;
  graph3D.controls().enabled = true;
}

function animateCamera(delta) {
  if (!cameraTween) return;
  const c = cameraTween;
  c.elapsed += delta;
  const t = Math.min(1, c.elapsed / CAMERA_SECONDS);
  const e = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; // ease in and out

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

function worldPositionOf(node) {
  const pos = new THREE.Vector3(node.x || 0, node.y || 0, node.z || 0);
  if (graphObject) {
    graphObject.updateMatrixWorld(true);
    graphObject.localToWorld(pos);
  }
  return pos;
}

// Centers the node and backs off enough to keep its connections on screen
function focusCameraOnNode(node) {
  if (!graph3D || !node || node.x === undefined) return;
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
  const distance = THREE.MathUtils.clamp(fit * 1.15, 120, 260);

  const dir = camera.position.clone().sub(graph3D.controls().target).normalize();
  flyTo(target.clone().addScaledVector(dir, distance), target);
}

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
}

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
  flyTo(new THREE.Vector3(0, 0, OVERVIEW_DISTANCE), new THREE.Vector3(0, 0, 0));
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

  repoFilesMap = buildRepoFilesIndex(rawGraphData);
  const constellation = buildLevel0Constellation(rawGraphData, repoFilesMap);
  level0Nodes = constellation.nodes;
  level0Links = constellation.links;

  const rect = container.getBoundingClientRect();

  graph3D = ForceGraph3D()(container)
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
    .linkWidth(l => {
      if (isConnected(l, selectedNodeId)) return 1.2;
      return l.lateral ? 0.35 : 0.4;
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

  spatialBackdrop = buildSpatialEnvironment(graph3D.scene());
  graphObject = graph3D.scene().children.find(o => typeof o.graphData === 'function') || null;
  initCommsGroup(graphObject || graph3D.scene());
  graph3D.cameraPosition({ z: OVERVIEW_DISTANCE });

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

    if (graphObject && !isHovering && selectedNodeId === null) {
      graphObject.rotation.y += SPIN_SPEED * delta;
    }
    if (time > SETTLE_SECONDS && !isHovering && selectedNodeId === null) {
      animateOrbits(graph3D, delta);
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
