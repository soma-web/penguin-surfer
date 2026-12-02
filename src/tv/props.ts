import * as THREE from 'three';
import { toon } from './characters/toon';
import type { EntityKind } from './game';
import { flatten, mergeChildren } from './bake';

const sphere = new THREE.SphereGeometry(1, 12, 8);

function part(geo: THREE.BufferGeometry, color: THREE.ColorRepresentation, pos: [number, number, number], scale: [number, number, number] = [1, 1, 1]) {
  const m = new THREE.Mesh(geo, toon(color));
  m.position.set(...pos);
  m.scale.set(...scale);
  return m;
}

export function createFish(): THREE.Object3D {
  const g = new THREE.Group();
  const inner = new THREE.Group();
  inner.position.y = 0.9;
  g.add(inner);
  inner.add(part(sphere, '#ffb020', [0, 0, 0], [0.5, 0.32, 0.18]));
  inner.add(part(sphere, '#ffe08a', [0.05, -0.08, 0], [0.38, 0.18, 0.15]));
  const tail = part(new THREE.ConeGeometry(0.28, 0.4, 3), '#ff7a00', [-0.6, 0, 0]);
  tail.rotation.z = Math.PI / 2;
  inner.add(tail);
  for (const s of [-1, 1]) {
    inner.add(part(sphere, '#ffffff', [0.3, 0.08, s * 0.14], [0.08, 0.08, 0.04]));
    inner.add(part(sphere, '#111111', [0.33, 0.08, s * 0.17], [0.04, 0.045, 0.02]));
  }
  // glow ring on the water so kids can see where the fish are
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(0.55, 0.8, 20),
    new THREE.MeshBasicMaterial({ color: '#fff3b0', transparent: true, opacity: 0.55, depthWrite: false }),
  );
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.05;
  g.add(ring);
  g.userData.inner = inner;
  return mergeChildren(g); // inner (animated) -> 1 mesh, ring stays transparent
}

export function createBuoy(): THREE.Object3D {
  const g = new THREE.Group();
  const cyl = new THREE.CylinderGeometry(1, 1, 1, 12);
  g.add(part(cyl, '#e63946', [0, 0.25, 0], [0.7, 0.5, 0.7]));
  g.add(part(cyl, '#ffffff', [0, 0.7, 0], [0.55, 0.4, 0.55]));
  g.add(part(cyl, '#e63946', [0, 1.05, 0], [0.4, 0.3, 0.4]));
  g.add(part(sphere, '#ffd23f', [0, 1.35, 0], [0.18, 0.18, 0.18]));
  return flatten(g);
}

export function createRock(): THREE.Object3D {
  const g = new THREE.Group();
  const geo = new THREE.DodecahedronGeometry(1, 0);
  const mat = new THREE.MeshLambertMaterial({ color: '#7d8597', flatShading: true });
  const a = new THREE.Mesh(geo, mat);
  a.scale.set(1.3, 1.1, 1.2);
  a.rotation.set(0.3, 0.7, 0.1);
  const b = new THREE.Mesh(geo, mat);
  b.scale.set(0.7, 0.6, 0.7);
  b.position.set(0.9, -0.1, 0.4);
  // a little seaweed for color
  g.add(a, b, part(sphere, '#3a9d5d', [-0.4, 0.95, 0.2], [0.35, 0.12, 0.3]));
  return flatten(g);
}

export const factories: Record<EntityKind, () => THREE.Object3D> = {
  fish: createFish,
  buoy: createBuoy,
  rock: createRock,
};

/** Simple object pool per entity type */
export class PropPool {
  private free: Record<EntityKind, THREE.Object3D[]> = { fish: [], buoy: [], rock: [] };
  private used = new Map<number, { kind: EntityKind; obj: THREE.Object3D }>();
  constructor(private parent: THREE.Object3D) {}

  get(id: number, kind: EntityKind): THREE.Object3D {
    const u = this.used.get(id);
    if (u) return u.obj;
    const obj = this.free[kind].pop() ?? factories[kind]();
    obj.visible = true;
    obj.userData.prop = true;
    obj.rotation.set(0, Math.random() * Math.PI * 2, 0);
    this.parent.add(obj);
    this.used.set(id, { kind, obj });
    return obj;
  }

  /** Releases all objects whose id is no longer active */
  sweep(alive: Set<number>) {
    for (const [id, u] of this.used) {
      if (alive.has(id)) continue;
      u.obj.visible = false;
      this.free[u.kind].push(u.obj);
      this.used.delete(id);
    }
  }
}

// ---------- Scenery ----------

export function createIsland(rand: () => number): THREE.Object3D {
  const g = new THREE.Group();
  const sand = new THREE.Mesh(new THREE.SphereGeometry(1, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2), toon('#f2d49b'));
  const r = 5 + rand() * 6;
  sand.scale.set(r, 1.4 + rand(), r * (0.7 + rand() * 0.5));
  sand.position.y = -0.4;
  g.add(sand);
  const palms = 1 + Math.floor(rand() * 3);
  for (let i = 0; i < palms; i++) {
    const palm = new THREE.Group();
    const h = 4 + rand() * 3;
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.3, h, 6), toon('#9c6b3d'));
    trunk.position.y = h / 2;
    palm.add(trunk);
    for (let k = 0; k < 6; k++) {
      const leaf = new THREE.Mesh(sphere, toon('#2fa84f'));
      leaf.scale.set(1.8, 0.12, 0.45);
      leaf.position.set(Math.cos((k / 6) * Math.PI * 2) * 1.4, h - 0.2, Math.sin((k / 6) * Math.PI * 2) * 1.4);
      leaf.rotation.y = -(k / 6) * Math.PI * 2;
      leaf.rotation.z = -0.35;
      palm.add(leaf);
    }
    palm.position.set((rand() - 0.5) * r, 0.6, (rand() - 0.5) * r * 0.5);
    palm.rotation.z = (rand() - 0.5) * 0.3;
    g.add(palm);
  }
  return flatten(g);
}

export function createCloud(rand: () => number): THREE.Object3D {
  const g = new THREE.Group();
  const mat = new THREE.MeshBasicMaterial({ color: '#ffffff', fog: false });
  const n = 3 + Math.floor(rand() * 3);
  for (let i = 0; i < n; i++) {
    const m = new THREE.Mesh(sphere, mat);
    const s = 3 + rand() * 3;
    m.scale.set(s * 1.4, s * 0.7, s);
    m.position.set(i * 4 - n * 2, rand() * 1.5, rand() * 2);
    g.add(m);
  }
  return flatten(g);
}

/** Collection effect: a ring + star burst that scales up and fades out */
export class Bursts {
  private items: { obj: THREE.Mesh; t: number }[] = [];
  private geo = new THREE.RingGeometry(0.5, 0.75, 24);
  constructor(private parent: THREE.Object3D) {}

  spawn(pos: THREE.Vector3, color: THREE.ColorRepresentation) {
    let item = this.items.find((i) => i.t >= 1);
    if (!item) {
      const obj = new THREE.Mesh(this.geo, new THREE.MeshBasicMaterial({ color, transparent: true, depthWrite: false, side: THREE.DoubleSide }));
      this.parent.add(obj);
      item = { obj, t: 1 };
      this.items.push(item);
    }
    (item.obj.material as THREE.MeshBasicMaterial).color.set(color);
    item.obj.position.copy(pos);
    item.t = 0;
    item.obj.visible = true;
  }

  update(dt: number, camera: THREE.Camera) {
    for (const i of this.items) {
      if (i.t >= 1) { i.obj.visible = false; continue; }
      i.t = Math.min(1, i.t + dt * 2.2);
      const s = 0.5 + i.t * 2.5;
      i.obj.scale.set(s, s, s);
      i.obj.position.y += dt * 1.5;
      i.obj.quaternion.copy(camera.quaternion);
      (i.obj.material as THREE.MeshBasicMaterial).opacity = 1 - i.t;
    }
  }
}
