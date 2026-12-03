import * as THREE from 'https://esm.sh/three@0.187.0';
import ForceGraph3D from 'https://esm.sh/3d-force-graph@1.76.0?deps=three@0.187.0';
import { UnrealBloomPass } from 'https://esm.sh/three@0.187.0/examples/jsm/postprocessing/UnrealBloomPass.js';

const GROUP_COLORS = {
  Session: '#22d3ee',     // L-IA cyan (session pulse)
  Repository: '#94a3b8',  // Soft slate (central core, no white blowout)
  Commit: '#6366f1',      // Deep indigo (history)
  File: '#38bdf8',        // Ice blue (source code)
  Decision: '#fb7185'     // Alert pink/red (guardrails)
};

const I18N = {
  en: {
    subtitle: 'Single-file embedded graph powered by <strong>Relate by Neo4j</strong> (<code>data/lia_graph.rl</code>)',
    inspector: 'Selected Node & Blast Radius',
    prompt: 'LLM Prompt Context Output',
    cypher: 'Live Cypher Explorer',
    runBtn: 'Execute Cypher Query',
    placeholder: 'Click any 3D node (or pick a <strong>File</strong> above) to fly to it and inspect its 2-hop Blast Radius.',
    pickFile: 'Inspect file...',
    coupled: 'Co-modified Files',
    guardrails: 'Active Guardrails',
    none: 'None'
  },
  es: {
    subtitle: 'Grafo embebido en archivo único sobre <strong>Relate by Neo4j</strong> (<code>data/lia_graph.rl</code>)',
    inspector: 'Nodo Seleccionado y Radio de Impacto',
    prompt: 'Contexto Generado para el LLM',
    cypher: 'Explorador Cypher en Vivo',
    runBtn: 'Ejecutar Consulta Cypher',
    placeholder: 'Haz clic en cualquier nodo 3D (o elige un <strong>Archivo</strong> arriba) para enfocarlo y ver su radio de impacto.',
    pickFile: 'Inspeccionar archivo...',
    coupled: 'Archivos Co-modificados',
    guardrails: 'Decisiones Activas',
    none: 'Ninguno'
  }
};

let currentLang = 'en';
let currentFocusFile = null;
let selectedNodeId = null;
let allNodes = [];
let allLinks = [];
let graph3D = null;
const activeGroups = new Set(['Session', 'Repository', 'Commit', 'File', 'Decision']);

// Escape graph data before injecting it as HTML
function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c]));
}

// Subtle radial texture for crisp, non-blinding core illumination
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

// Animated nodes indexed by id, so filters don't stop their animation
const animatedNodes = new Map();
let spatialBackdrop = null;

// Heartbeat settings
const BEAT_PERIOD = 2.4;    // seconds per heartbeat (lower = faster)
const SHAPE_HOLD = 4.8;     // seconds each shape stays before changing
const SHAPE_MORPH = 1.2;    // seconds the shape transition lasts

// Double pulse "lub-dub", returns 0..1
function heartbeat(time) {
  const x = (((time / BEAT_PERIOD) % 1) + 1) % 1;
  const bump = (center, width) => Math.exp(-(((x - center) / width) ** 2));
  return Math.min(1, bump(0.18, 0.07) + 0.6 * bump(0.40, 0.09));
}

// Unit-radius geometric shapes, shared between all nodes
const SHAPES = [
  new THREE.IcosahedronGeometry(1, 0),
  new THREE.OctahedronGeometry(1.1, 0),
  new THREE.BoxGeometry(1.3, 1.3, 1.3),
  new THREE.TetrahedronGeometry(1.25, 0),
  new THREE.DodecahedronGeometry(1, 0)
].map(solid => ({ solid, edges: new THREE.EdgesGeometry(solid) }));

// One layer = wireframe + dim translucent core
function createShapeLayer(color) {
  const wireMat = new THREE.LineBasicMaterial({ color, transparent: true });
  const coreMat = new THREE.MeshBasicMaterial({ color, transparent: true, depthWrite: false });
  const wire = new THREE.LineSegments(SHAPES[0].edges, wireMat);
  const core = new THREE.Mesh(SHAPES[0].solid, coreMat);
  const root = new THREE.Group();
  root.add(wire, core);
  return { root, wire, core, wireMat, coreMat };
}

function createConstellationNode(node) {
  const isSelected = node.id === selectedNodeId;
  const color = GROUP_COLORS[node.group] || '#64748b';
  const group = new THREE.Group();

  const radius = (node.group === 'Repository' ? 3.8 : (node.group === 'Decision' ? 2.8 : 2.1))
    * (isSelected ? 1.35 : 1);

  // Two layers to cross-fade between the current and the next shape
  const layers = [createShapeLayer(color), createShapeLayer(color)];
  layers.forEach(l => group.add(l.root));

  // Soft halo
  const spriteMat = new THREE.SpriteMaterial({
    map: getGlowTexture(color),
    transparent: true,
    opacity: 0.2,
    blending: THREE.AdditiveBlending,
    depthWrite: false
  });
  const sprite = new THREE.Sprite(spriteMat);
  group.add(sprite);

  // Stable offset per node, so they don't all change shape at once
  const seed = [...String(node.id)].reduce((acc, c) => acc + c.charCodeAt(0), 0);

  animatedNodes.set(node.id, {
    node,
    layers,
    sprite,
    spriteMat,
    radius,
    baseHalo: radius * 3.6,
    isSelected,
    seed,
    // Decisions start as octahedrons, as before
    firstShape: node.group === 'Decision' ? 1 : seed % SHAPES.length
  });

  return group;
}

function animateNode(item, time) {
  // The beat travels outward from the center like a wave
  const dist = Math.hypot(item.node.x || 0, item.node.y || 0, item.node.z || 0);
  const beat = heartbeat(time - dist * 0.006);

  const local = time + (item.seed % 17) * 0.37;
  const cycle = Math.floor(local / SHAPE_HOLD);
  const into = local - cycle * SHAPE_HOLD;
  let mix = Math.max(0, (into - (SHAPE_HOLD - SHAPE_MORPH)) / SHAPE_MORPH);
  mix = mix * mix * (3 - 2 * mix); // smoothstep

  item.layers.forEach((layer, i) => {
    const shape = SHAPES[(item.firstShape + cycle + i) % SHAPES.length];
    layer.wire.geometry = shape.edges;
    layer.core.geometry = shape.solid;

    const weight = i === 0 ? 1 - mix : mix;
    const size = item.radius * (1 + beat * 0.12) * (i === 0 ? 1 + mix * 0.35 : 0.55 + mix * 0.45);
    layer.root.visible = weight > 0.01;
    layer.root.scale.setScalar(size);
    layer.root.rotation.set(time * 0.12 + i * mix, time * 0.24 + item.seed, 0);
    layer.wireMat.opacity = weight * (item.isSelected ? 0.95 : 0.5 + beat * 0.35);
    layer.coreMat.opacity = weight * (item.isSelected ? 0.22 : 0.05 + beat * 0.10);
  });

  item.spriteMat.opacity = (item.isSelected ? 0.40 : 0.12) + beat * 0.28;
  const halo = item.baseHalo * (0.9 + beat * 0.25);
  item.sprite.scale.set(halo, halo, 1);
}

// Continuous rotation and the L-IA style halo around the sphere
const SPIN_SPEED = 0.12;    // graph rotation, radians per second
const HALO_RADIUS = 128;    // the dome radius is 115
const OVERVIEW_DISTANCE = 440;
let isHovering = false;
let graphObject = null;

// Soft rim of light: transparent in the middle, glowing at the sphere edge
function createRimTexture() {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  const c = size / 2;
  const g = ctx.createRadialGradient(c, c, 0, c, c, c);
  g.addColorStop(0.0, 'rgba(34, 211, 238, 0)');
  g.addColorStop(0.50, 'rgba(34, 211, 238, 0.02)');
  g.addColorStop(0.72, 'rgba(34, 211, 238, 0.30)');
  g.addColorStop(0.82, 'rgba(34, 211, 238, 0.10)');
  g.addColorStop(1.0, 'rgba(34, 211, 238, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  return new THREE.CanvasTexture(canvas);
}

function buildHalo() {
  const halo = new THREE.Group();
  const flat = opacity => new THREE.MeshBasicMaterial({
    color: 0x22d3ee, transparent: true, opacity, side: THREE.DoubleSide, depthWrite: false
  });
  const arc = (radius, width, start, length, material) => new THREE.Mesh(
    new THREE.RingGeometry(radius - width / 2, radius + width / 2, 96, 1, start, length),
    material
  );

  const rim = new THREE.Sprite(new THREE.SpriteMaterial({
    map: createRimTexture(), transparent: true, opacity: 0.5,
    blending: THREE.AdditiveBlending, depthWrite: false
  }));
  // Places the brightest part of the gradient (0.72) on the dome edge
  rim.scale.setScalar((115 / 0.72) * 2);
  halo.add(rim);

  // Two thick arcs, one above and one below
  const thick = new THREE.Group();
  const thickMat = flat(0.55);
  thick.add(arc(HALO_RADIUS, 3.2, Math.PI * 0.22, Math.PI * 0.56, thickMat));
  thick.add(arc(HALO_RADIUS, 3.2, Math.PI * 1.22, Math.PI * 0.56, thickMat));

  // Two thin arcs turning the opposite way
  const thin = new THREE.Group();
  const thinMat = flat(0.5);
  thin.add(arc(HALO_RADIUS + 8, 0.9, Math.PI * 0.80, Math.PI * 0.55, thinMat));
  thin.add(arc(HALO_RADIUS + 8, 0.9, Math.PI * 1.80, Math.PI * 0.55, thinMat));

  // Dashed ring
  const dashed = new THREE.Group();
  const dashMat = flat(0.45);
  const dashes = 48;
  for (let i = 0; i < dashes; i++) {
    const step = (Math.PI * 2) / dashes;
    dashed.add(arc(HALO_RADIUS + 18, 0.9, i * step, step * 0.55, dashMat));
  }

  // Orbiting dots
  const dots = new THREE.Group();
  const dotGeo = new THREE.CircleGeometry(2.4, 20);
  const dotMat = flat(0.9);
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
  halo.quaternion.copy(camera.quaternion); // always faces the viewer
  halo.scale.setScalar(1 + beat * 0.025);
  const { rim, thick, thin, dashed, dots } = halo.userData;
  rim.material.opacity = 0.22 + beat * 0.30;
  thick.rotation.z = time * 0.35;
  thin.rotation.z = -time * 0.55;
  dashed.rotation.z = time * 0.08;
  dots.rotation.z = -time * 0.18;
}

function buildSpatialEnvironment(scene) {
  if (spatialBackdrop) return;
  spatialBackdrop = new THREE.Group();

  // Deep starfield dust
  const starCount = 500;
  const positions = new Float32Array(starCount * 3);
  for (let i = 0; i < starCount * 3; i++) {
    positions[i] = (Math.random() - 0.5) * 650;
  }
  const starGeo = new THREE.BufferGeometry();
  starGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  const starMat = new THREE.PointsMaterial({
    color: 0x38bdf8,
    size: 1.2,
    transparent: true,
    opacity: 0.45
  });
  spatialBackdrop.add(new THREE.Points(starGeo, starMat));

  // Faint outer geodesic dome (spatial containment field)
  const domeGeo = new THREE.IcosahedronGeometry(115, 2);
  const domeWire = new THREE.EdgesGeometry(domeGeo);
  const domeMat = new THREE.LineBasicMaterial({
    color: 0x1d6f8c,
    transparent: true,
    opacity: 0.18
  });
  const dome = new THREE.LineSegments(domeWire, domeMat);
  spatialBackdrop.add(dome);
  spatialBackdrop.userData.dome = dome;

  // Closer orbital rings framing the graph
  const ringConfigs = [
    { radius: 55, tiltX: 1.25, tiltY: 0.25, color: 0x22d3ee, opacity: 0.28 },
    { radius: 78, tiltX: 0.72, tiltY: -0.45, color: 0x6366f1, opacity: 0.24 },
    { radius: 102, tiltX: 1.48, tiltY: 0.55, color: 0x38bdf8, opacity: 0.18 }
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
  const src = typeof link.source === 'object' ? link.source.id : link.source;
  const tgt = typeof link.target === 'object' ? link.target.id : link.target;
  return src === nodeId || tgt === nodeId;
}

function fireSynapticBurst(nodeId) {
  if (!graph3D) return;
  graph3D.graphData().links
    .filter(l => isConnected(l, nodeId))
    .forEach(l => {
      // Fire 3 staggered pulses on every connected synapse
      [0, 140, 280].forEach(delay => setTimeout(() => graph3D.emitParticle(l), delay));
    });
}

function applyLanguage() {
  const t = I18N[currentLang];
  document.getElementById('btn-lang').textContent = currentLang.toUpperCase();
  document.getElementById('hud-subtitle').innerHTML = t.subtitle;
  document.getElementById('lbl-inspector').textContent = t.inspector;
  document.getElementById('lbl-prompt').textContent = t.prompt;
  document.getElementById('lbl-cypher').textContent = t.cypher;
  document.getElementById('btn-run-cypher').textContent = t.runBtn;
  const firstOpt = document.querySelector('#file-selector option[value=""]');
  if (firstOpt) firstOpt.textContent = t.pickFile;
}

async function refreshContext(focusFile = null) {
  currentFocusFile = focusFile;
  const params = new URLSearchParams({ lang: currentLang });
  if (focusFile) params.set('focus_file', focusFile);
  const res = await fetch(`/api/context/lia-context-graph?${params.toString()}`);
  if (!res.ok) throw new Error(`Context request failed: ${res.status}`);
  const data = await res.json();
  document.getElementById('prompt-box').textContent = data.prompt_context;
  return data;
}

function focusCameraOnNode(node) {
  if (!graph3D || node.x === undefined) return;
  const distance = 110;
  const pos = new THREE.Vector3(node.x, node.y, node.z);
  if (graphObject) pos.applyMatrix4(graphObject.matrixWorld);
  const distRatio = 1 + distance / (pos.length() || 1);
  graph3D.cameraPosition(
    { x: pos.x * distRatio, y: pos.y * distRatio, z: pos.z * distRatio },
    { x: pos.x, y: pos.y, z: pos.z },
    900
  );
}

async function inspectNode(node) {
  const t = I18N[currentLang];
  selectedNodeId = node.id;
  focusCameraOnNode(node);

  // Redraw nodes and links for the new selection, then fire the burst
  if (graph3D) {
    animatedNodes.clear();
    graph3D.nodeThreeObject(n => createConstellationNode(n));
    graph3D.linkColor(graph3D.linkColor());
    graph3D.linkWidth(graph3D.linkWidth());
    fireSynapticBurst(node.id);
  }

  let extraHtml = '';

  if (node.group === 'File') {
    document.getElementById('file-selector').value = node.raw_id;
    const ctx = await refreshContext(node.raw_id);
    const br = ctx.blast_radius;
    const coupled = br.coupled_files.map(c => `${escapeHtml(c.file)} (${c.co_commits}x)`).join(', ') || t.none;
    const decs = br.active_decisions.map(d => escapeHtml(d.title)).join(', ') || t.none;
    extraHtml = `
      <hr style="border-color:#1a273b;margin:8px 0"/>
      <strong>${t.coupled}:</strong> ${coupled}<br/>
      <strong>${t.guardrails}:</strong> ${decs}
    `;
  } else {
    document.getElementById('file-selector').value = '';
    await refreshContext(null);
  }

  // Ignore stale responses if another node was clicked meanwhile
  if (selectedNodeId !== node.id) return;

  document.getElementById('node-details').innerHTML = `
    <strong>Type:</strong> ${escapeHtml(node.group)}<br/>
    <strong>ID:</strong> <code>${escapeHtml(node.raw_id)}</code><br/>
    <strong>Label:</strong> ${escapeHtml(node.label)}<br/>
    <strong>Metadata:</strong> ${escapeHtml(node.meta || 'N/A')}
    ${extraHtml}
  `;
}

function showOverview() {
  graph3D.cameraPosition({ x: 0, y: 0, z: OVERVIEW_DISTANCE }, { x: 0, y: 0, z: 0 }, 900);
}

// Clicking the background releases the selection, so the rotation resumes
async function clearSelection() {
  if (selectedNodeId === null) return;
  selectedNodeId = null;
  animatedNodes.clear();
  graph3D.nodeThreeObject(n => createConstellationNode(n));
  graph3D.linkColor(graph3D.linkColor());
  graph3D.linkWidth(graph3D.linkWidth());
  document.getElementById('file-selector').value = '';
  document.getElementById('node-details').innerHTML = I18N[currentLang].placeholder;
  showOverview();
  await refreshContext(null);
}

function rebuildVisibleGraph() {
  // Reuse node objects so they keep their positions when filters change
  const visibleNodes = allNodes.filter(n => activeGroups.has(n.group));
  const visibleIds = new Set(visibleNodes.map(n => n.id));
  // Clone links because the library replaces source/target with node objects
  const visibleLinks = allLinks
    .filter(l => visibleIds.has(l.source) && visibleIds.has(l.target))
    .map(l => ({ ...l }));

  graph3D.graphData({ nodes: visibleNodes, links: visibleLinks });

  document.getElementById('stats-bar').textContent =
    `NODES: ${visibleNodes.length}/${allNodes.length}  |  SYNAPSES: ${visibleLinks.length}/${allLinks.length}`;
}

async function initGraph() {
  const container = document.getElementById('network');
  const res = await fetch('/api/graph');
  if (!res.ok) throw new Error(`Graph request failed: ${res.status}`);
  const data = await res.json();

  allNodes = data.nodes;
  allLinks = data.links;

  const selector = document.getElementById('file-selector');
  allNodes
    .filter(n => n.group === 'File')
    .forEach(f => {
      const opt = document.createElement('option');
      opt.value = f.raw_id;
      opt.textContent = f.raw_id;
      selector.appendChild(opt);
    });

  const rect = container.getBoundingClientRect();

  graph3D = ForceGraph3D()(container)
    .width(rect.width)
    .height(rect.height)
    .backgroundColor('rgba(0,0,0,0)')
    .nodeThreeObject(createConstellationNode)
    .nodeLabel(n => `<div style="background:rgba(8,12,20,0.92);border:1px solid ${GROUP_COLORS[n.group] || '#64748b'};padding:6px 10px;border-radius:6px;font-size:12px;font-family:Consolas,monospace;">
      <strong style="color:${GROUP_COLORS[n.group] || '#fff'}">[${escapeHtml(n.group)}]</strong> ${escapeHtml(n.label)}
    </div>`)
    .linkColor(l => isConnected(l, selectedNodeId) ? 'rgba(34, 211, 238, 0.70)' : 'rgba(56, 189, 248, 0.20)')
    .linkWidth(l => isConnected(l, selectedNodeId) ? 1.0 : 0.4)
    .linkDirectionalParticles(2)
    .linkDirectionalParticleWidth(1.1)
    .linkDirectionalParticleSpeed(0.005)
    .linkDirectionalParticleColor(() => '#1ba9c4')
    .onNodeClick(node => inspectNode(node))
    .onNodeHover(node => { isHovering = Boolean(node); })
    .onBackgroundClick(() => clearSelection());

  buildSpatialEnvironment(graph3D.scene());
  graphObject = graph3D.scene().children.find(o => typeof o.graphData === 'function') || null;
  graph3D.cameraPosition({ z: OVERVIEW_DISTANCE });

  // Gentle bloom; its strength follows the heartbeat
  const bloomPass = new UnrealBloomPass(
    new THREE.Vector2(rect.width, rect.height),
    0.35,  // strength (glow intensity)
    0.60,  // radius
    0.30   // threshold
  );
  graph3D.postProcessingComposer().addPass(bloomPass);

  // Heartbeat + shape morphing + slow orbital rotation loop
  const clock = new THREE.Clock();
  let previous = 0;
  function animateSpace() {
    requestAnimationFrame(animateSpace);
    const time = clock.getElapsedTime();
    const delta = Math.min(time - previous, 0.1);
    previous = time;
    const beat = heartbeat(time);

    animatedNodes.forEach(item => animateNode(item, time));
    bloomPass.strength = 0.25 + beat * 0.25;

    // Spin the whole structure; it pauses on hover or while a node is selected
    if (graphObject && !isHovering && selectedNodeId === null) {
      graphObject.rotation.y += SPIN_SPEED * delta;
    }
    if (spatialBackdrop) {
      spatialBackdrop.userData.dome.rotation.y += 0.05 * delta;
      animateHalo(spatialBackdrop.userData.halo, graph3D.camera(), time, beat);
    }

    spatialBackdrop?.userData?.rings?.forEach((ring, idx) => {
      ring.rotation.z += 0.0008 * (idx % 2 === 0 ? 1 : -1);
      // Rings answer the beat slightly later, from inner to outer
      const echo = heartbeat(time - 0.25 - idx * 0.18);
      ring.material.opacity = 0.08 + echo * 0.16;
    });
  }
  animateSpace();

  window.addEventListener('resize', () => {
    const r = container.getBoundingClientRect();
    graph3D.width(r.width).height(r.height);
  });

  rebuildVisibleGraph();
  applyLanguage();
  await refreshContext();
}

document.querySelectorAll('#filter-bar .badge').forEach(btn => {
  btn.addEventListener('click', () => {
    if (!graph3D) return;
    const grp = btn.dataset.group;
    if (activeGroups.has(grp)) {
      activeGroups.delete(grp);
      btn.classList.remove('active');
    } else {
      activeGroups.add(grp);
      btn.classList.add('active');
    }
    rebuildVisibleGraph();
  });
});

document.getElementById('file-selector').addEventListener('change', async e => {
  const filePath = e.target.value;
  if (!filePath || !graph3D) return;
  const activeNode = graph3D.graphData().nodes.find(n => n.group === 'File' && n.raw_id === filePath);
  if (activeNode) await inspectNode(activeNode);
});

document.getElementById('btn-lang').addEventListener('click', async () => {
  currentLang = currentLang === 'en' ? 'es' : 'en';
  applyLanguage();
  // Keep the current selection (any node type) after switching language
  const selected = allNodes.find(n => n.id === selectedNodeId);
  if (selected) {
    await inspectNode(selected);
  } else {
    document.getElementById('node-details').innerHTML = I18N[currentLang].placeholder;
    await refreshContext(null);
  }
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
  const out = document.getElementById('cypher-output');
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
initGraph().catch(err => console.error(err));