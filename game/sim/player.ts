// Player movement rules. Pure TypeScript: no React, no three.js.
import type { Block } from "./level";

// Feel constants.
export const WALK_SPEED = 3;
export const SPRINT_SPEED = 7.5;
export const RESPONSE = 10; // how quickly velocity reaches its target
export const TURN = 14; // how quickly the body turns to its heading
export const JUMP_SPEED = 8.5;
export const GRAVITY = 20;
export const RADIUS = 0.35;
const STEP_UP = 0.25;

export interface PlayerState {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  heading: number;
  grounded: boolean;
}

export interface MoveInput {
  /** -1..1, positive is away from the camera. */
  fwd: number;
  /** -1..1, positive is screen right. */
  strafe: number;
  jump: boolean;
  sprint: boolean;
}

export function createPlayer(): PlayerState {
  return { x: 0.5, y: 0, z: 0.5, vx: 0, vy: 0, vz: 0, heading: Math.PI, grounded: true };
}

/**
 * Advance the player by dt seconds. camYaw is the camera's angle around the
 * player: the camera sits at (sin yaw, cos yaw) on the ground plane.
 */
export function stepPlayer(
  p: PlayerState,
  input: MoveInput,
  camYaw: number,
  dt: number,
  blocks: readonly Block[],
) {
  const fx = -Math.sin(camYaw);
  const fz = -Math.cos(camYaw);
  const rx = -fz;
  const rz = fx;
  let mx = fx * input.fwd + rx * input.strafe;
  let mz = fz * input.fwd + rz * input.strafe;
  const len = Math.hypot(mx, mz);
  if (len > 1) {
    mx /= len;
    mz /= len;
  }

  const max = input.sprint ? SPRINT_SPEED : WALK_SPEED;
  const blend = 1 - Math.exp(-RESPONSE * dt);
  p.vx += (mx * max - p.vx) * blend;
  p.vz += (mz * max - p.vz) * blend;

  if (input.jump && p.grounded) {
    p.vy = JUMP_SPEED;
    p.grounded = false;
  }
  p.vy -= GRAVITY * dt;

  p.x += p.vx * dt;
  p.z += p.vz * dt;
  p.y += p.vy * dt;

  // Blocks: stand on a top face, or get pushed out of a side.
  let floor = 0;
  for (const b of blocks) {
    const dx = p.x - b.x;
    const dz = p.z - b.z;
    if (Math.abs(dx) > b.hw + RADIUS || Math.abs(dz) > b.hd + RADIUS) continue;
    if (p.y >= b.h - STEP_UP) {
      if (Math.abs(dx) <= b.hw && Math.abs(dz) <= b.hd) floor = Math.max(floor, b.h);
      continue;
    }
    const cx = Math.max(-b.hw, Math.min(b.hw, dx));
    const cz = Math.max(-b.hd, Math.min(b.hd, dz));
    const ox = dx - cx;
    const oz = dz - cz;
    const dist = Math.hypot(ox, oz);
    if (dist >= RADIUS) continue;
    if (dist > 1e-6) {
      const push = (RADIUS - dist) / dist;
      p.x += ox * push;
      p.z += oz * push;
    } else if (b.hw - Math.abs(dx) < b.hd - Math.abs(dz)) {
      p.x = b.x + Math.sign(dx || 1) * (b.hw + RADIUS);
    } else {
      p.z = b.z + Math.sign(dz || 1) * (b.hd + RADIUS);
    }
  }

  if (p.y <= floor) {
    p.y = floor;
    p.vy = 0;
    p.grounded = true;
  } else {
    p.grounded = false;
  }

  if (Math.hypot(p.vx, p.vz) > 0.3) {
    const target = Math.atan2(p.vx, p.vz);
    let diff = target - p.heading;
    diff = Math.atan2(Math.sin(diff), Math.cos(diff));
    p.heading += diff * (1 - Math.exp(-TURN * dt));
  }
}
