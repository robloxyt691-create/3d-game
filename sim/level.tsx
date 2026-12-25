// Level data: blocks placed on whole grid cells. Pure data, no React or three.js.

export interface Block {
  /** Centre of the block on the ground. */
  x: number;
  z: number;
  /** Half sizes along x and z. */
  hw: number;
  hd: number;
  /** Height of the top face. */
  h: number;
  /** Index into the scene's block palette. */
  tint: number;
}

export const CELL = 1;
export const MAJOR_CELLS = 10;

const BLOCK_COUNT = 90;
const CLEAR_RADIUS = 7;
const FIELD_RADIUS = 110;
const HEIGHTS = [0.8, 0.8, 1.6, 1.6, 2.4, 4] as const;

function mulberry32(seed: number) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function buildBlocks(seed = 7): Block[] {
  const rand = mulberry32(seed);
  const blocks: Block[] = [];
  let guard = 0;
  while (blocks.length < BLOCK_COUNT && guard < 5000) {
    guard += 1;
    const w = 1 + Math.floor(rand() * 4);
    const d = 1 + Math.floor(rand() * 4);
    const x0 = Math.floor((rand() * 2 - 1) * FIELD_RADIUS);
    const z0 = Math.floor((rand() * 2 - 1) * FIELD_RADIUS);
    const x = x0 + w / 2;
    const z = z0 + d / 2;
    const dist = Math.hypot(x, z);
    if (dist < CLEAR_RADIUS || dist > FIELD_RADIUS) continue;
    const overlaps = blocks.some(
      (b) => Math.abs(b.x - x) < b.hw + w / 2 && Math.abs(b.z - z) < b.hd + d / 2,
    );
    if (overlaps) continue;
    const h = HEIGHTS[Math.floor(rand() * HEIGHTS.length)] ?? 0.8;
    blocks.push({ x, z, hw: w / 2, hd: d / 2, h, tint: Math.floor(rand() * 5) });
  }
  return blocks;
}
