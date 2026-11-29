// Fewer draw calls: join a model's fixed parts into fewer meshes. Only the parent's own mesh
// children are joined (pivots and other sub-groups animate, so they're left alone) and parts in
// `skip` stay separate.
//
// By default parts join others with the same material and shadow settings, so the materials stay
// shared (and recolouring one still works). With `recolor`, parts of different colours join too:
// each part's colour is baked into the vertices and the mesh uses one shared vertex-coloured copy
// of the material. That suits models nothing recolours afterwards.
//
// The joined geometry is new, so it goes on `disposables` for its owner to dispose of.

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const tinted = new Map(); // one vertex-coloured copy per kind of material

function tintedMaterial(m) {
  const key = `${m.type}|${m.flatShading}|${m.side}|${m.transparent}`;
  let t = tinted.get(key);
  if (!t) {
    t = m.clone();
    t.color.set(0xffffff);
    t.vertexColors = true;
    tinted.set(key, t);
  }
  return t;
}

// The part's geometry in the parent's space, ready to join: with recolor, unindexed with its
// material's colour on every vertex (and no uvs, which nothing here uses).
function placedGeometry(m, recolor) {
  m.updateMatrix();
  let g = m.geometry.clone().applyMatrix4(m.matrix);
  if (!recolor) return g;
  const flat = g.index ? g.toNonIndexed() : g;
  if (flat !== g) g.dispose();
  g = flat;
  g.deleteAttribute('uv');
  const n = g.attributes.position.count;
  const colors = new Float32Array(n * 3);
  const c = m.material.color;
  for (let i = 0; i < n; i++) c.toArray(colors, i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return g;
}

export function mergeParts(parent, disposables, { skip = [], recolor = false } = {}) {
  const buckets = new Map();
  for (const m of parent.children) {
    if (!m.isMesh || m.isInstancedMesh || skip.includes(m) || Array.isArray(m.material)) continue;
    const g = m.geometry;
    const key = recolor
      ? `${m.material.type}|${m.material.flatShading}|${m.material.side}|${m.material.transparent}|${m.receiveShadow}`
      : `${m.material.uuid}|${m.castShadow}|${m.receiveShadow}|${Object.keys(g.attributes).sort()}|${!!g.index}`;
    if (!buckets.has(key)) buckets.set(key, []);
    buckets.get(key).push(m);
  }
  for (const parts of buckets.values()) {
    if (parts.length < 2) continue;
    const geos = parts.map((m) => placedGeometry(m, recolor));
    const geo = mergeGeometries(geos);
    for (const g of geos) g.dispose();
    if (!geo) continue;
    const mesh = new THREE.Mesh(geo, recolor ? tintedMaterial(parts[0].material) : parts[0].material);
    mesh.castShadow = parts.some((m) => m.castShadow);
    mesh.receiveShadow = parts[0].receiveShadow;
    parent.remove(...parts);
    parent.add(mesh);
    disposables.push(geo);
  }
}
