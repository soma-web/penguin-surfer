import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { countDrawables, flatten, mergeChildren } from './bake';
import { toon } from './characters/toon';
import { createPenguin } from './characters/penguin';
import { createBuoy, createCloud, createFish, createIsland, createRock } from './props';
import { rng } from './game';

function box(color: string, x: number) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), toon(color));
  m.position.x = x;
  return m;
}

/** World positions of all vertices: used to show that merging changes nothing visually */
function worldBounds(root: THREE.Object3D) {
  root.updateMatrixWorld(true);
  return new THREE.Box3().setFromObject(root);
}

describe('flatten', () => {
  it('merges opaque meshes into one and keeps transparent ones', () => {
    const g = new THREE.Group();
    const sub = new THREE.Group();
    sub.position.set(0, 2, 0);
    sub.scale.setScalar(2);
    sub.add(box('#ff0000', 1));
    g.add(box('#00ff00', 0), sub);
    const glass = new THREE.Mesh(new THREE.PlaneGeometry(), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.5 }));
    glass.position.z = 3;
    g.add(glass);

    const before = worldBounds(g);
    flatten(g);
    expect(countDrawables(g)).toBe(2);
    const after = worldBounds(g);
    expect(after.min.distanceTo(before.min)).toBeLessThan(1e-5);
    expect(after.max.distanceTo(before.max)).toBeLessThan(1e-5);
    expect(g.children.find((c) => c === glass)?.position.z).toBeCloseTo(3);
  });

  it('writes the material colors as vertex colors', () => {
    const g = new THREE.Group();
    g.add(box('#ff0000', 0), box('#0000ff', 5));
    flatten(g);
    const mesh = g.children[0] as THREE.Mesh;
    expect((mesh.material as THREE.MeshToonMaterial).vertexColors).toBe(true);
    const pos = mesh.geometry.attributes.position;
    const col = mesh.geometry.attributes.color;
    for (let i = 0; i < pos.count; i++) {
      const isRight = pos.getX(i) > 2;
      expect(col.getX(i)).toBeCloseTo(isRight ? 0 : 1);
      expect(col.getZ(i)).toBeCloseTo(isRight ? 1 : 0);
    }
  });
});

describe('mergeChildren', () => {
  it('keeps sub-groups (animatable) and only merges direct children', () => {
    const root = new THREE.Group();
    const wing = new THREE.Group();
    wing.add(box('#111111', 0));
    root.add(box('#ffffff', 0), box('#000000', 2), wing);
    mergeChildren(root);
    expect(root.children).toContain(wing);
    expect(countDrawables(root)).toBe(2); // 1 merged + wing
  });
});

describe('draw-call budget (Fire TV)', () => {
  const r = rng(5);
  it('penguin', () => expect(countDrawables(createPenguin().root)).toBeLessThanOrEqual(10));
  it('fish (incl. glow ring)', () => expect(countDrawables(createFish())).toBeLessThanOrEqual(2));
  it('buoy', () => expect(countDrawables(createBuoy())).toBe(1));
  it('rock', () => expect(countDrawables(createRock())).toBe(1));
  it('island', () => expect(countDrawables(createIsland(r))).toBe(1));
  it('cloud', () => expect(countDrawables(createCloud(r))).toBe(1));

  it('penguin animation nodes still exist after merging', () => {
    const p = createPenguin();
    expect(() => p.update(1 / 60, { steer: 0.5, speed: 1, time: 1, hit: 0.3, cheer: 0.5 })).not.toThrow();
  });
});
