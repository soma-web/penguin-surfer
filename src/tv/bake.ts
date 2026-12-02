import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { toonVertexColors } from './characters/toon';

// Draw-call optimization for weak TV hardware (Fire TV):
// Many small, opaque meshes are merged into ONE mesh with vertex colors.
// The material color is written into the vertex color, so one shared material is enough.

type Kind = 'lit' | 'basic' | 'basicNoFog';

/** Which shared material a mesh can be merged into (null = don't touch, e.g. transparent) */
function kindOf(obj: THREE.Object3D): Kind | null {
  const m = obj as THREE.Mesh;
  if (!m.isMesh || Array.isArray(m.material) || (m as THREE.InstancedMesh).isInstancedMesh) return null;
  const mat = m.material as THREE.Material & { color?: THREE.Color; map?: unknown };
  if (mat.transparent || !mat.color || mat.map) return null;
  if (mat instanceof THREE.MeshToonMaterial || mat instanceof THREE.MeshLambertMaterial || mat instanceof THREE.MeshStandardMaterial) return 'lit';
  if (mat instanceof THREE.MeshBasicMaterial) return mat.fog ? 'basic' : 'basicNoFog';
  return null;
}

const basicCache = new Map<Kind, THREE.MeshBasicMaterial>();
function sharedMaterial(kind: Kind): THREE.Material {
  if (kind === 'lit') return toonVertexColors();
  let m = basicCache.get(kind);
  if (!m) { m = new THREE.MeshBasicMaterial({ vertexColors: true, fog: kind === 'basic' }); basicCache.set(kind, m); }
  return m;
}

/** Geometry in target space with a color attribute, uniform (non-indexed, position/normal/color only) */
function prepare(mesh: THREE.Mesh, matrix: THREE.Matrix4): THREE.BufferGeometry {
  let g = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone();
  for (const name of Object.keys(g.attributes)) if (name !== 'position' && name !== 'normal') g.deleteAttribute(name);
  if (!g.attributes.normal) g.computeVertexNormals();
  g.applyMatrix4(matrix);
  const c = (mesh.material as THREE.MeshBasicMaterial).color;
  const n = g.attributes.position.count;
  const colors = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { colors[i * 3] = c.r; colors[i * 3 + 1] = c.g; colors[i * 3 + 2] = c.b; }
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  g.morphAttributes = {};
  return g;
}

function mergeInto(parent: THREE.Object3D, entries: { mesh: THREE.Mesh; matrix: THREE.Matrix4 }[], kind: Kind) {
  if (entries.length === 0) return;
  const geo = mergeGeometries(entries.map((e) => prepare(e.mesh, e.matrix)), false);
  if (!geo) throw new Error('bake: mergeGeometries failed');
  geo.computeBoundingSphere();
  const merged = new THREE.Mesh(geo, sharedMaterial(kind));
  merged.name = `baked:${kind}`;
  parent.add(merged);
}

/**
 * Merges the direct, opaque mesh children of each group in the tree.
 * Sub-groups (e.g. animated wings/head) stay as their own nodes, so animations keep working.
 */
export function mergeChildren(root: THREE.Object3D): THREE.Object3D {
  const groups: THREE.Object3D[] = [];
  root.traverse((o) => { if (!(o as THREE.Mesh).isMesh) groups.push(o); });
  for (const group of groups) {
    const byKind = new Map<Kind, { mesh: THREE.Mesh; matrix: THREE.Matrix4 }[]>();
    for (const child of [...group.children]) {
      const kind = kindOf(child);
      if (!kind || child.children.length > 0) continue;
      child.updateMatrix();
      const list = byKind.get(kind) ?? [];
      list.push({ mesh: child as THREE.Mesh, matrix: child.matrix.clone() });
      byKind.set(kind, list);
    }
    for (const [kind, list] of byKind) {
      if (list.length < 2) continue; // nothing to gain
      for (const e of list) group.remove(e.mesh);
      mergeInto(group, list, kind);
    }
  }
  return root;
}

/**
 * Merges ALL opaque meshes in the tree (including those in sub-groups) into one mesh per material kind.
 * For static objects (islands, clouds, obstacles). Transparent parts are kept.
 */
export function flatten(root: THREE.Object3D): THREE.Object3D {
  root.updateMatrixWorld(true);
  const inv = root.matrixWorld.clone().invert();
  const byKind = new Map<Kind, { mesh: THREE.Mesh; matrix: THREE.Matrix4 }[]>();
  const keep: { obj: THREE.Object3D; matrix: THREE.Matrix4 }[] = [];
  root.traverse((o) => {
    if (o === root || !(o as THREE.Mesh).isMesh) return;
    const matrix = inv.clone().multiply(o.matrixWorld);
    const kind = kindOf(o);
    if (kind) {
      const list = byKind.get(kind) ?? [];
      list.push({ mesh: o as THREE.Mesh, matrix });
      byKind.set(kind, list);
    } else {
      keep.push({ obj: o, matrix });
    }
  });
  for (const child of [...root.children]) root.remove(child);
  for (const [kind, list] of byKind) mergeInto(root, list, kind);
  for (const k of keep) {
    k.obj.children.length = 0;
    k.matrix.decompose(k.obj.position, k.obj.quaternion, k.obj.scale);
    root.add(k.obj);
  }
  return root;
}

/** Number of draw calls (visible meshes) in a tree. For tests and debugging. */
export function countDrawables(root: THREE.Object3D): number {
  let n = 0;
  root.traverseVisible((o) => { if ((o as THREE.Mesh).isMesh) n++; });
  return n;
}
