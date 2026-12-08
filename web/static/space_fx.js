/**
 * @fileoverview Three.js visual effects for the 3D Context Graph: additive filament link
 * materials, morphing polyhedral constellation nodes, synaptic comets/bursts, orbital
 * kinematics, and the spatial dome and HUD halo backdrop.
 */

import * as THREE from 'https://esm.sh/three@0.187.0';
import {
  ACCENT,
  ACCENT_RGB,
  CORE_NODE,
  ACTIVE_PARENT_ID,
  getNodeColor
} from './config.js';
import { isConnected } from './graph_tree.js';

export const OVERVIEW_DISTANCE = 390;
export const SPIN_SPEED = 0.04;
export const SETTLE_SECONDS = 2.2;

export const animatedNodes = new Map();

/**
 * Creates a translucent additive Three.js material for graph link filaments.
 * @param {string|number} color - Hex color string or numeric color value.
 * @param {number} opacity - Material opacity in the `[0, 1]` range.
 * @returns {THREE.MeshBasicMaterial} Configured additive basic material.
 */
// Additive translucent materials so links blend like fine energy filaments instead of solid tubes
const linkMaterial = (color, opacity) => new THREE.MeshBasicMaterial({
  color,
  transparent: true,
  opacity,
  blending: THREE.AdditiveBlending,
  depthWrite: false
});

export const LINK_MATERIALS = {
  active: linkMaterial('#38bdf8', 0.36),           // luminous filament when connected to selected node
  idle: linkMaterial('#46afe1', 0.13),             // subtle structural tether
  lateral: linkMaterial('#22d3ee', 0.11),          // lateral co-occurrence link
  dimmed: linkMaterial('#38bdf8', 0.04),           // background links when another node is focused
  supersedes: linkMaterial('#fb7185', 0.45),       // translucent coral rgba(251, 113, 133, 0.45) for decision evolution
  supersedesActive: linkMaterial('#fb7185', 0.65), // highlighted SUPERSEDES link when connected node is selected
  supersedesDimmed: linkMaterial('#fb7185', 0.10)  // dimmed SUPERSEDES link when an unrelated node is selected
};

// ---- Curved Perimeter-Trimmed Filaments ----
const TUBE_SEGMENTS = 18;
const TUBE_RADIAL_SEGMENTS = 10;
const _vStart = new THREE.Vector3();
const _vEnd = new THREE.Vector3();
const _delta = new THREE.Vector3();
const _mid = new THREE.Vector3();
const _axis = new THREE.Vector3();
const _refUp = new THREE.Vector3();
const _perp = new THREE.Vector3();
const _binormal = new THREE.Vector3();
const _ctrl = new THREE.Vector3();
const _p0 = new THREE.Vector3();
const _p1 = new THREE.Vector3();
const _p2 = new THREE.Vector3();
const _pt = new THREE.Vector3();
const _tan = new THREE.Vector3();
const _normal = new THREE.Vector3();

/**
 * Computes the outer docking radius of a polyhedral node so link filaments terminate at its shell.
 * @param {Object|string|null} node - Graph node object (or fallback reference).
 * @returns {number} Outer shell radius in world units.
 */
function getNodeSurfaceRadius(node) {
  const anim = node && typeof node === 'object' ? animatedNodes.get(node.id) : null;
  if (anim) return anim.radius * 1.15;
  const grp = node && typeof node === 'object' ? node.group : null;
  const base = grp === 'Core' ? 7.5 : (grp === 'Repository' ? 5.2 : (grp === 'Artifact' ? 3.5 : 4.2));
  return base * 1.15;
}

/**
 * Evaluates a quadratic Bézier blossom `B(t1, t2)` between `_vStart`, `_ctrl`, and `_vEnd`.
 * @param {number} t1 - First blossom parameter in `[0, 1]`.
 * @param {number} t2 - Second blossom parameter in `[0, 1]`.
 * @param {THREE.Vector3} out - Target vector populated with the resulting point.
 * @returns {THREE.Vector3} Populated `out` vector.
 */
function evalBezierBlossom(t1, t2, out) {
  const a = (1 - t1) * (1 - t2);
  const b = (1 - t1) * t2 + t1 * (1 - t2);
  const c = t1 * t2;
  return out.set(
    a * _vStart.x + b * _ctrl.x + c * _vEnd.x,
    a * _vStart.y + b * _ctrl.y + c * _vEnd.y,
    a * _vStart.z + b * _ctrl.z + c * _vEnd.z
  );
}

/**
 * Allocates a reusable indexed tubular mesh for rendering a curved, perimeter-trimmed link filament.
 * @param {Object} link - Graph link object.
 * @param {THREE.Material} material - Initial filament material.
 * @returns {THREE.Mesh} Three.js mesh stored on `link.__filamentMesh`.
 */
export function createCurvedLinkMesh(link, material) {
  const ringVerts = TUBE_RADIAL_SEGMENTS + 1;
  const vertCount = (TUBE_SEGMENTS + 1) * ringVerts;
  const positions = new Float32Array(vertCount * 3);
  const indices = new Uint16Array(TUBE_SEGMENTS * TUBE_RADIAL_SEGMENTS * 6);

  let ptr = 0;
  for (let i = 0; i < TUBE_SEGMENTS; i++) {
    for (let j = 0; j < TUBE_RADIAL_SEGMENTS; j++) {
      const a = i * ringVerts + j;
      const b = (i + 1) * ringVerts + j;
      const c = (i + 1) * ringVerts + (j + 1);
      const d = i * ringVerts + (j + 1);
      indices[ptr++] = a;
      indices[ptr++] = b;
      indices[ptr++] = d;
      indices[ptr++] = b;
      indices[ptr++] = c;
      indices[ptr++] = d;
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setIndex(new THREE.BufferAttribute(indices, 1));

  const mesh = new THREE.Mesh(geo, material);
  mesh.frustumCulled = false;
  link.__filamentMesh = mesh;
  return mesh;
}

/**
 * Updates a link's curved tubular geometry in place, trimming endpoints to each node's outer shell
 * and updating `link.__curve` so comets track the exact arc.
 * @param {THREE.Mesh} mesh - Filament mesh created by `createCurvedLinkMesh`.
 * @param {{x: number, y: number, z: number}} start - Link source world position.
 * @param {{x: number, y: number, z: number}} end - Link target world position.
 * @param {Object} link - Graph link descriptor.
 * @param {{radius: number, material: THREE.Material, curvature: number, curveRotation: number}} style - Filament style parameters.
 * @returns {boolean} `true` to indicate ForceGraph3D should not apply default straight-cylinder positioning.
 */
export function updateCurvedLinkMesh(mesh, start, end, link, { radius, material, curvature, curveRotation }) {
  _vStart.set(start.x, start.y, start.z);
  _vEnd.set(end.x, end.y, end.z);
  _delta.subVectors(_vEnd, _vStart);
  const dist = _delta.length();
  if (dist < 1e-3) {
    mesh.visible = false;
    link.__curve = null;
    return true;
  }

  _axis.copy(_delta).divideScalar(dist);
  _refUp.set(Math.abs(_axis.y) < 0.9 ? 0 : 1, Math.abs(_axis.y) < 0.9 ? 1 : 0, 0);
  _perp.crossVectors(_axis, _refUp).normalize().applyAxisAngle(_axis, curveRotation);
  _binormal.crossVectors(_axis, _perp).normalize();

  _mid.addVectors(_vStart, _vEnd).multiplyScalar(0.5);
  _ctrl.copy(_mid).addScaledVector(_perp, dist * curvature);

  const approxLen = 0.5 * (dist + _vStart.distanceTo(_ctrl) + _ctrl.distanceTo(_vEnd));
  const rStart = getNodeSurfaceRadius(link.source);
  const rEnd = getNodeSurfaceRadius(link.target);
  if (rStart + rEnd >= dist * 0.92) {
    mesh.visible = false;
    link.__curve = null;
    return true;
  }

  const u = THREE.MathUtils.clamp(rStart / approxLen, 0.01, 0.44);
  const v = THREE.MathUtils.clamp(1 - rEnd / approxLen, 0.56, 0.99);

  evalBezierBlossom(u, u, _p0);
  evalBezierBlossom(u, v, _p1);
  evalBezierBlossom(v, v, _p2);

  if (!link.__curve) {
    link.__curve = new THREE.QuadraticBezierCurve3(_p0.clone(), _p1.clone(), _p2.clone());
  } else {
    link.__curve.v0.copy(_p0);
    link.__curve.v1.copy(_p1);
    link.__curve.v2.copy(_p2);
  }

  const posAttr = mesh.geometry.attributes.position;
  const posArr = posAttr.array;
  const ringVerts = TUBE_RADIAL_SEGMENTS + 1;

  for (let i = 0; i <= TUBE_SEGMENTS; i++) {
    const s = i / TUBE_SEGMENTS;
    const inv = 1 - s;
    _pt.set(
      inv * inv * _p0.x + 2 * inv * s * _p1.x + s * s * _p2.x,
      inv * inv * _p0.y + 2 * inv * s * _p1.y + s * s * _p2.y,
      inv * inv * _p0.z + 2 * inv * s * _p1.z + s * s * _p2.z
    );

    _tan.set(
      2 * inv * (_p1.x - _p0.x) + 2 * s * (_p2.x - _p1.x),
      2 * inv * (_p1.y - _p0.y) + 2 * s * (_p2.y - _p1.y),
      2 * inv * (_p1.z - _p0.z) + 2 * s * (_p2.z - _p1.z)
    );
    if (_tan.lengthSq() > 1e-8) {
      _tan.normalize();
    } else {
      _tan.copy(_axis);
    }

    _normal.crossVectors(_binormal, _tan).normalize();
    const taper = 0.65 + 0.35 * Math.sqrt(Math.max(0, Math.sin(s * Math.PI)));
    const r = radius * taper;

    for (let j = 0; j <= TUBE_RADIAL_SEGMENTS; j++) {
      const angle = (j / TUBE_RADIAL_SEGMENTS) * Math.PI * 2;
      const cos = Math.cos(angle) * r;
      const sin = Math.sin(angle) * r;
      const idx = (i * ringVerts + j) * 3;
      posArr[idx] = _pt.x + _normal.x * cos + _binormal.x * sin;
      posArr[idx + 1] = _pt.y + _normal.y * cos + _binormal.y * sin;
      posArr[idx + 2] = _pt.z + _normal.z * cos + _binormal.z * sin;
    }
  }

  posAttr.needsUpdate = true;
  mesh.material = material;
  mesh.visible = true;
  return true;
}

// ---- Glow & Procedural Geometry ----
const glowTextureCache = {};

/**
 * Generates or retrieves a cached radial glow canvas texture for a given hex color.
 * @param {string} hexColor - Hex color string (e.g. `'#22d3ee'`).
 * @returns {THREE.CanvasTexture} Cached radial glow texture.
 */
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

const BEAT_PERIOD = 2.4;
const SHAPE_HOLD = 6.0;
const SHAPE_MORPH = 2.4;

/**
 * Computes a periodic double-pulse heartbeat intensity at the given timestamp.
 * @param {number} time - Elapsed time in seconds.
 * @returns {number} Normalized pulse amplitude in `[0, 1]`.
 */
export function heartbeat(time) {
  const x = (((time / BEAT_PERIOD) % 1) + 1) % 1;
  const bump = (center, width) => Math.exp(-(((x - center) / width) ** 2));
  return Math.min(1, bump(0.18, 0.07) + 0.6 * bump(0.40, 0.09));
}

const EDGE_COUNT = 30;
const CORE_TEMPLATE = new THREE.IcosahedronGeometry(1, 3);

/**
 * Extracts normalized edge-segment and ray-projected core vertex arrays from a polyhedron geometry.
 * @param {THREE.BufferGeometry} solid - Source Platonic solid geometry.
 * @returns {{edges: Float32Array, core: Float32Array}} Morphable wireframe and solid core vertex buffers.
 */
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

/**
 * Linearly interpolates a Three.js buffer attribute between two vertex buffers.
 * @param {THREE.BufferAttribute} attribute - Target position attribute to mutate in place.
 * @param {Float32Array} from - Source vertex coordinates.
 * @param {Float32Array} to - Destination vertex coordinates.
 * @param {number} mix - Interpolation factor in `[0, 1]`.
 * @returns {void}
 */
function morphInto(attribute, from, to, mix) {
  const out = attribute.array;
  for (let i = 0; i < out.length; i++) out[i] = from[i] + (to[i] - from[i]) * mix;
  attribute.needsUpdate = true;
}

/**
 * Builds the 3D Three.js object for a graph node (morphing polyhedron, glow sprite, and optional mini-orbit)
 * and registers it in `animatedNodes`.
 * @param {Object} node - Graph node descriptor.
 * @param {string|null} [selectedNodeId=null] - Currently selected node ID for initial scaling.
 * @returns {THREE.Group} Three.js group representing the constellation node.
 */
export function createConstellationNode(node, selectedNodeId = null) {
  const isSelected = node.id === selectedNodeId;
  const isArtifact = node.group === 'Artifact';
  const color = getNodeColor(node);
  const group = new THREE.Group();

  const baseRadius = node.group === 'Core'
    ? 7.5
    : (node.group === 'Repository' ? 5.2 : (isArtifact ? 3.5 : 4.2));
  const radius = baseRadius * (isSelected ? 1.25 : 1);

  let wireGeo;
  let coreGeo;
  if (isArtifact) {
    coreGeo = new THREE.OctahedronGeometry(1, 0);
    coreGeo.scale(0.82, 1.35, 0.82);
    wireGeo = new THREE.EdgesGeometry(coreGeo);
  } else {
    wireGeo = new THREE.BufferGeometry();
    wireGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(EDGE_COUNT * 6), 3));
    coreGeo = new THREE.BufferGeometry();
    coreGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(SHAPES[0].core.length), 3));
  }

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
  if (!isArtifact && (node.enterable || node.group === 'Repository' || node.group === 'Subsystem' || node.group === 'Folder')) {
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
    isHovered: false,
    hoverScale: 1,
    isCrystal: isArtifact,
    seed,
    flash: 0,
    miniOrbit,
    firstShape: node.group === 'Core' ? 4 : (node.group === 'Repository' ? 0 : 2)
  });

  return group;
}

/**
 * Updates cached visual scale, halo size, and selection flash across all animated nodes.
 * @param {string|null} selectedNodeId - Currently selected node ID, or `null` when cleared.
 * @returns {void}
 */
export function updateNodeSelectionVisuals(selectedNodeId) {
  animatedNodes.forEach((item, id) => {
    const selected = id === selectedNodeId;
    item.isSelected = selected;
    item.radius = item.baseRadius * (selected ? 1.25 : 1);
    item.baseHalo = item.radius * (item.node.group === 'Core' ? 4.8 : 3.8);
    if (selected) item.flash = 0.8;
  });
}

/**
 * Marks the currently hovered node so its mesh scales smoothly and its simulation velocity stays zeroed.
 * @param {string|null} hoveredNodeId - Currently hovered node ID, or `null` when pointer exits.
 * @returns {void}
 */
export function updateNodeHoverVisuals(hoveredNodeId) {
  animatedNodes.forEach((item, id) => {
    item.isHovered = id === hoveredNodeId;
    if (item.node) {
      item.node.vx = 0;
      item.node.vy = 0;
      item.node.vz = 0;
      if (item.node.x !== undefined) {
        item.node.fx = item.node.x;
        item.node.fy = item.node.y;
        item.node.fz = item.node.z;
      }
    }
  });
}

/**
 * Advances a single node's shape morph (or crystal rotation), hover scaling, heartbeat pulse, glow opacity, and mini-orbit rotation.
 * @param {Object} item - Registered animation state from `animatedNodes`.
 * @param {number} time - Elapsed clock time in seconds.
 * @param {number} delta - Frame delta time in seconds.
 * @returns {void}
 */
export function animateNode(item, time, delta) {
  const dist = Math.hypot(item.node.x || 0, item.node.y || 0, item.node.z || 0);
  const beat = heartbeat(time - dist * 0.006);
  item.flash = Math.max(0, item.flash - delta * 1.8);
  const targetHoverScale = item.isHovered ? 1.18 : 1.0;
  item.hoverScale += (targetHoverScale - item.hoverScale) * Math.min(1, delta * 12);

  if (item.isCrystal) {
    item.body.rotation.set(0.18, time * 0.45 + item.seed, 0.08);
  } else {
    const local = time + (item.seed % 17) * 0.37;
    const cycle = Math.floor(local / SHAPE_HOLD);
    const into = local - cycle * SHAPE_HOLD;
    let mix = Math.max(0, (into - (SHAPE_HOLD - SHAPE_MORPH)) / SHAPE_MORPH);
    mix = mix * mix * mix * (mix * (mix * 6 - 15) + 10);

    const from = SHAPES[(item.firstShape + cycle) % SHAPES.length];
    const to = SHAPES[(item.firstShape + cycle + 1) % SHAPES.length];
    morphInto(item.wireGeo.attributes.position, from.edges, to.edges, mix);
    morphInto(item.coreGeo.attributes.position, from.core, to.core, mix);
    item.body.rotation.set(time * 0.12, time * 0.24 + item.seed, 0);
  }

  item.body.scale.setScalar(item.radius * item.hoverScale * (1 + beat * 0.14 + item.flash * 0.18));
  item.wireMat.opacity = (item.isSelected || item.isHovered || item.node.group === 'Core')
    ? 0.95
    : Math.min(1, 0.55 + beat * 0.3 + item.flash * 0.4);
  item.coreMat.opacity = (item.isSelected ? 0.25 : (item.isHovered ? 0.18 : 0.08 + beat * 0.08)) + item.flash * 0.18;

  item.spriteMat.opacity = Math.min(
    0.85,
    (item.node.group === 'Core' ? 0.36 : (item.isSelected || item.isHovered ? 0.36 : 0.14)) + beat * 0.22 + item.flash * 0.30
  );
  const halo = item.baseHalo * item.hoverScale * (0.92 + beat * 0.22 + item.flash * 0.35);
  item.sprite.scale.set(halo, halo, 1);

  if (item.miniOrbit) item.miniOrbit.rotation.y = time * 0.9 + item.seed;
}

// ---- Comets ----
const TRAVEL_TIME = 2.0;
const COMET_SIZE = 1.5;
const TRAIL_LENGTH = 5;
let commsGroup = null;
let comets = [];
let bursts = [];

/**
 * Creates and attaches the Three.js container group that holds ambient comets and synaptic bursts.
 * @param {THREE.Object3D} parentObject - Scene or graph root object to attach the comms group to.
 * @returns {THREE.Group} Newly created comms group.
 */
export function initCommsGroup(parentObject) {
  commsGroup = new THREE.Group();
  parentObject.add(commsGroup);
  return commsGroup;
}

/**
 * Spawns a multi-sprite glowing comet along a graph link.
 * @param {{source: Object, target: Object}} link - Link traversed by the comet.
 * @param {number} offset - Initial negative progress offset used to stagger comets.
 * @param {string} color - Hex color string for the comet trail.
 * @returns {{link: Object, dots: Array<THREE.Sprite>, progress: number}} Comet state record.
 */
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

/**
 * Removes a comet's trail sprites from the scene and disposes their materials.
 * @param {{dots: Array<THREE.Sprite>}} comet - Comet state record to clean up.
 * @returns {void}
 */
function removeComet(comet) {
  comet.dots.forEach(d => { commsGroup.remove(d); d.material.dispose(); });
}

/**
 * Clears active comets/bursts and initializes staggered ambient comets for non-lateral links.
 * @param {Array<Object>} links - Visible links in the active graph view.
 * @returns {void}
 */
export function resetComets(links) {
  if (!commsGroup) return;
  [...comets, ...bursts].forEach(removeComet);
  bursts = [];
  comets = links
    .filter(l => !l.lateral)
    .map((link, i) => createComet(link, (i * 0.29) % 1, ACCENT));
}

/**
 * Advances a comet along its link's trimmed quadratic curve (or linear fallback) and flashes the target node upon arrival.
 * @param {{link: Object, dots: Array<THREE.Sprite>, progress: number}} comet - Comet state record.
 * @param {number} step - Normalized progress increment for this frame.
 * @returns {boolean} True if the comet reached its destination during this step.
 */
function moveComet(comet, step) {
  const before = comet.progress;
  comet.progress += step;
  const { source, target } = comet.link;
  const curve = comet.link.__curve || comet.link.linkRef?.__curve;
  const ready = typeof source === 'object' && source.x !== undefined && target.x !== undefined;
  comet.dots.forEach((dot, i) => {
    const t = comet.progress - i * 0.024;
    dot.visible = ready && t > 0 && t < 1;
    if (!dot.visible) return;
    const e = t * t * (3 - 2 * t);
    if (curve) {
      const u = comet.link.reversed ? 1 - e : e;
      curve.getPoint(u, dot.position);
    } else {
      dot.position.set(
        source.x + (target.x - source.x) * e,
        source.y + (target.y - source.y) * e,
        source.z + (target.z - source.z) * e
      );
    }
  });
  const arrived = ready && before < 1 && comet.progress >= 1;
  if (arrived) {
    const item = animatedNodes.get(target.id);
    if (item) item.flash = 1;
  }
  return arrived;
}

/**
 * Advances all ambient comets and one-shot synaptic bursts for the current frame.
 * @param {number} delta - Frame delta time in seconds.
 * @returns {void}
 */
export function animateComets(delta) {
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

/**
 * Emits a triple-pulse synaptic burst along every link connected to the selected node.
 * @param {Object} graph3D - Active ForceGraph3D instance.
 * @param {string} nodeId - Selected source node ID.
 * @returns {void}
 */
export function fireSynapticBurst(graph3D, nodeId) {
  if (!commsGroup || !graph3D) return;
  graph3D.graphData().links
    .filter(l => isConnected(l, nodeId))
    .forEach(l => {
      const reversed = l.source.id !== nodeId;
      const [source, target] = reversed ? [l.target, l.source] : [l.source, l.target];
      [0, 0.18, 0.36].forEach(offset =>
        bursts.push(createComet({ source, target, linkRef: l, reversed }, offset, '#c4f4fa'))
      );
    });
}

// ---- Orbits: Unified 3D spherical constellation around active center ----
const ORBIT_SPEED = 0.16;
const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));

/**
 * Keeps the central anchor fixed at the origin and smoothly orbits surrounding nodes
 * across multi-plane 3D Fibonacci spherical shells, smoothly pausing only angular motion on hover.
 * @param {Object} graph3D - Active ForceGraph3D instance.
 * @param {number} delta - Frame delta time in seconds.
 * @param {string|null} [hoveredNodeId=null] - Optional hovered node ID to pause smoothly in place.
 * @returns {void}
 */
export function animateOrbits(graph3D, delta, hoveredNodeId = null) {
  const nodes = graph3D.graphData().nodes;
  const primaryNodes = nodes.filter(n => n.id !== CORE_NODE.id && n.id !== ACTIVE_PARENT_ID && n.group !== 'Decision');
  const decisionNodes = nodes.filter(n => n.group === 'Decision');

  nodes.forEach(n => {
    if (n.id === CORE_NODE.id || n.id === ACTIVE_PARENT_ID) {
      n.x = 0;
      n.y = 0;
      n.z = 0;
      n.fx = 0;
      n.fy = 0;
      n.fz = 0;
      n.vx = 0;
      n.vy = 0;
      n.vz = 0;
      return;
    }
    if (!n.orbit) {
      const isOuterDecision = n.group === 'Decision' && primaryNodes.length > 0;
      const ringList = n.group === 'Decision' ? decisionNodes : primaryNodes;
      const ringIdx = Math.max(0, ringList.indexOf(n));
      const count = Math.max(1, ringList.length);
      const radius = isOuterDecision ? 80 : 58;
      const yNorm = (1 - 2 * ((ringIdx + 0.5) / count)) * 0.80;
      const rHoriz = Math.sqrt(Math.max(0, 1 - yNorm * yNorm));
      const theta = ringIdx * GOLDEN_ANGLE + (isOuterDecision ? Math.PI / 5 : 0);
      const offset = new THREE.Vector3(
        Math.cos(theta) * rHoriz * radius,
        yNorm * radius,
        Math.sin(theta) * rHoriz * radius
      );
      const inclination = ((((ringIdx * 0.61803398875) % 1) * 2) - 1) * 0.55;
      const asc = theta + Math.PI * 0.5;
      const axis = new THREE.Vector3(
        Math.sin(inclination) * Math.cos(asc),
        Math.cos(inclination),
        Math.sin(inclination) * Math.sin(asc)
      ).normalize();
      const baseSpeed = isOuterDecision ? ORBIT_SPEED * 0.75 : ORBIT_SPEED;
      n.orbit = {
        offset,
        axis,
        angle: 0,
        baseSpeed,
        currentSpeed: baseSpeed
      };
    }

    const targetSpeed = n.id === hoveredNodeId ? 0 : n.orbit.baseSpeed;
    n.orbit.currentSpeed += (targetSpeed - n.orbit.currentSpeed) * Math.min(1, delta * 12);
    if (n.id === hoveredNodeId && n.orbit.currentSpeed < 1e-4) {
      n.orbit.currentSpeed = 0;
    }
    n.orbit.angle += n.orbit.currentSpeed * delta;
    const p = n.orbit.offset.clone().applyAxisAngle(n.orbit.axis, n.orbit.angle);
    n.x = p.x;
    n.y = p.y;
    n.z = p.z;
    n.fx = p.x;
    n.fy = p.y;
    n.fz = p.z;
    n.vx = 0;
    n.vy = 0;
    n.vz = 0;
  });
}

// ---- Spatial Dome & Halo ----
const HALO_RADIUS = 128;

/**
 * Creates a radial canvas texture for the outer glowing rim of the HUD halo.
 * @returns {THREE.CanvasTexture} Procedural rim glow texture.
 */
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

/**
 * Constructs the multi-ring HUD halo group (rim glow, thick/thin arcs, dashed ring, and nodes).
 * @returns {THREE.Group} Halo group with animated sub-layers stored in `userData`.
 */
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

/**
 * Billboards the halo toward the active camera and rotates its constituent rings with the heartbeat.
 * @param {THREE.Group} halo - Halo group returned by `buildHalo`.
 * @param {THREE.Camera} camera - Active Three.js camera.
 * @param {number} time - Elapsed clock time in seconds.
 * @param {number} beat - Current heartbeat amplitude in `[0, 1]`.
 * @returns {void}
 */
export function animateHalo(halo, camera, time, beat) {
  halo.quaternion.copy(camera.quaternion);
  halo.scale.setScalar(1 + beat * 0.025);
  const { rim, thick, thin, dashed, dots } = halo.userData;
  rim.material.opacity = 0.20 + beat * 0.24;
  thick.rotation.z = time * 0.35;
  thin.rotation.z = -time * 0.55;
  dashed.rotation.z = time * 0.08;
  dots.rotation.z = -time * 0.18;
}

/**
 * Builds the 3D spatial environment backdrop (starfield, icosahedral wireframe dome,
 * tilted orbital rings, and HUD halo) and adds it to the scene.
 * @param {THREE.Scene} scene - ForceGraph3D Three.js scene.
 * @returns {THREE.Group} Spatial backdrop group with animated references in `userData`.
 */
export function buildSpatialEnvironment(scene) {
  const spatialBackdrop = new THREE.Group();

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
  return spatialBackdrop;
}