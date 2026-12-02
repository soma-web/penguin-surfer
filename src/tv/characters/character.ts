import type * as THREE from 'three';

export interface RiderState {
  /** Steering -1..1 (right +) */
  steer: number;
  /** Speed relative to max speed, 0..1 */
  speed: number;
  time: number;
  /** 0..1 while the character is recovering from a collision */
  hit: number;
  /** > 0 shortly after a fish was collected (cheer animation) */
  cheer: number;
}

/**
 * Interface for playable characters. Currently procedural (penguin),
 * later also glTF models from Blender (polar bear, ...) with the same interface.
 */
export interface Character {
  /** Root: position/orientation is set by the game (wave height, steering) */
  root: THREE.Object3D;
  update(dt: number, s: RiderState): void;
}
