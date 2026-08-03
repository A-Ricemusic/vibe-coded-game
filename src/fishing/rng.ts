const UINT32_RANGE = 4_294_967_296;

export function hashSeed(seed: string | number): number {
  const text = String(seed);
  let hash = 2_166_136_261;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 16_777_619);
  }
  return hash >>> 0;
}

export function mixSeed(seed: string | number, salt: string | number): number {
  return hashSeed(`${hashSeed(seed)}:${String(salt)}`);
}

export function seededUnit(seed: string | number): number {
  let value = (hashSeed(seed) + 0x6d2b79f5) >>> 0;
  value = Math.imul(value ^ (value >>> 15), value | 1);
  value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
  return ((value ^ (value >>> 14)) >>> 0) / UINT32_RANGE;
}

export function seededInteger(seed: string | number, minimum: number, maximum: number): number {
  if (!Number.isInteger(minimum) || !Number.isInteger(maximum) || maximum < minimum) {
    throw new RangeError("seededInteger requires ordered integer bounds");
  }
  return minimum + Math.floor(seededUnit(seed) * (maximum - minimum + 1));
}

export function deterministicShuffle<T>(items: readonly T[], seed: string | number): readonly T[] {
  const result = [...items];
  for (let index = result.length - 1; index > 0; index -= 1) {
    const swapIndex = seededInteger(mixSeed(seed, index), 0, index);
    const held = result[index];
    result[index] = result[swapIndex];
    result[swapIndex] = held;
  }
  return result;
}
