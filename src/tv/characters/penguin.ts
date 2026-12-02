import * as THREE from 'three';
import { toon } from './toon';
import type { Character, RiderState } from './character';
import { flatten, mergeChildren } from '../bake';

const BLACK = '#1d2433';
const WHITE = '#f7f9fb';
const ORANGE = '#ff9a1f';
const PINK = '#ff8fa8';

function mesh(geo: THREE.BufferGeometry, color: THREE.ColorRepresentation, pos: [number, number, number], scale?: [number, number, number]) {
  const m = new THREE.Mesh(geo, toon(color));
  m.position.set(...pos);
  if (scale) m.scale.set(...scale);
  return m;
}

/** Surfboard, long axis along z */
export function createSurfboard(): THREE.Group {
  const g = new THREE.Group();
  const board = mesh(new THREE.CapsuleGeometry(0.42, 1.9, 4, 12), '#ffd23f', [0, 0, 0], [1, 0.16, 1]);
  board.rotation.x = Math.PI / 2;
  board.scale.set(1, 1, 0.16); // after rotation: flat
  const stripe = mesh(new THREE.CapsuleGeometry(0.1, 2.0, 2, 8), '#ff5d5d', [0, 0.035, 0]);
  stripe.rotation.x = Math.PI / 2;
  stripe.scale.set(1, 1, 0.2);
  const fin = mesh(new THREE.ConeGeometry(0.16, 0.35, 3), '#2b6cb0', [0, -0.15, 1.0]);
  fin.rotation.x = Math.PI;
  g.add(board, stripe, fin);
  return g;
}

export function createPenguin(): Character {
  const root = new THREE.Group();

  // Board tilts with steering, the rider stands on it
  const boardPivot = new THREE.Group();
  root.add(boardPivot);
  boardPivot.add(flatten(createSurfboard()));

  // Rider stands in surf stance (side-on), slightly turned toward the camera so you can see the face
  const rider = new THREE.Group();
  rider.position.y = 0.08;
  rider.rotation.y = Math.PI / 2 - 0.55;
  boardPivot.add(rider);

  const body = new THREE.Group(); // leans/bobs
  rider.add(body);

  const sphere = new THREE.SphereGeometry(1, 16, 12);
  body.add(mesh(new THREE.CapsuleGeometry(0.42, 0.5, 4, 14), BLACK, [0, 0.72, 0], [1, 1, 0.88]));
  body.add(mesh(sphere, WHITE, [0, 0.66, 0.2], [0.34, 0.46, 0.24]));

  const head = new THREE.Group();
  head.position.set(0, 1.3, 0);
  body.add(head);
  head.add(mesh(sphere, BLACK, [0, 0, 0], [0.32, 0.3, 0.3]));
  head.add(mesh(sphere, WHITE, [0, -0.02, 0.13], [0.24, 0.2, 0.2]));
  for (const sx of [-1, 1]) {
    head.add(mesh(sphere, WHITE, [sx * 0.1, 0.06, 0.27], [0.075, 0.085, 0.05]));
    head.add(mesh(sphere, BLACK, [sx * 0.1, 0.06, 0.31], [0.04, 0.05, 0.03]));
    head.add(mesh(sphere, '#ffffff', [sx * 0.1 + 0.015, 0.08, 0.335], [0.012, 0.012, 0.01]));
    head.add(mesh(sphere, PINK, [sx * 0.19, -0.06, 0.22], [0.05, 0.035, 0.03]));
  }
  const beak = mesh(new THREE.ConeGeometry(0.075, 0.22, 10), ORANGE, [0, -0.04, 0.36]);
  beak.rotation.x = Math.PI / 2;
  head.add(beak);
  // little bobble hat in red
  head.add(mesh(sphere, '#e63946', [0, 0.2, 0], [0.3, 0.16, 0.3]));
  head.add(mesh(sphere, WHITE, [0, 0.36, 0], [0.08, 0.08, 0.08]));

  const wings: THREE.Group[] = [];
  for (const sx of [-1, 1]) {
    const pivot = new THREE.Group();
    pivot.position.set(sx * 0.4, 1.0, 0);
    const wing = mesh(sphere, BLACK, [sx * 0.04, -0.3, 0], [0.09, 0.36, 0.2]);
    pivot.add(wing);
    body.add(pivot);
    wings.push(pivot);
  }

  for (const sx of [-1, 1]) {
    rider.add(mesh(sphere, ORANGE, [sx * 0.2, 0.05, 0.12], [0.13, 0.06, 0.2]));
  }

  // simple blob shadow on the board
  const shadow = new THREE.Mesh(
    new THREE.CircleGeometry(0.5, 16),
    new THREE.MeshBasicMaterial({ color: '#000000', transparent: true, opacity: 0.18, depthWrite: false }),
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.075;
  boardPivot.add(shadow);

  // Draw-call optimization: merge static parts per animation node (~7 instead of 23 draws)
  mergeChildren(root);

  let lean = 0;

  return {
    root,
    update(dt: number, s: RiderState) {
      lean += (s.steer - lean) * (1 - Math.exp(-dt * 8));
      // board tilts on its edge in the turn direction
      boardPivot.rotation.z = -lean * 0.32;
      // rider leans additionally into the curve (in rider space that is "forward/back")
      body.rotation.set(lean * 0.25 * Math.sin(rider.rotation.y), 0, -lean * 0.25 * Math.cos(rider.rotation.y));
      // bobbing in the knees
      const bob = Math.sin(s.time * 5) * 0.025 * (0.4 + s.speed);
      body.position.y = bob - Math.abs(lean) * 0.06;
      head.rotation.z = -lean * 0.15 + Math.sin(s.time * 2.3) * 0.04;
      // wings: balance against the lean, cheer = both wings up
      const balance = 0.9 + Math.sin(s.time * 3) * 0.12;
      const cheer = Math.min(1, s.cheer * 3);
      wings[0].rotation.z = -(balance - lean * 0.6) - cheer * 1.2 + Math.sin(s.time * 30) * cheer * 0.3;
      wings[1].rotation.z = (balance + lean * 0.6) + cheer * 1.2 - Math.sin(s.time * 30) * cheer * 0.3;
      // hit: spin + wobble
      rider.rotation.y = Math.PI / 2 - 0.55 + s.hit * Math.PI * 2 * (1 - s.hit);
      root.position.y += Math.sin(s.hit * Math.PI) * 0.6;
    },
  };
}
