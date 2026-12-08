/**
 * PRNG determinista (mulberry32). Estado de 32 bits, salida idéntica en
 * cualquier plataforma y en cualquier corrida. Nunca usar Math.random() en
 * código de simulación.
 */
export class Rng {
  private s: number;

  constructor(seed: number) {
    this.s = seed >>> 0;
  }

  /** Uniforme en [0, 1). */
  next(): number {
    this.s = (this.s + 0x6d2b79f5) >>> 0;
    let t = this.s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  /** Entero uniforme en [min, max] inclusive. */
  int(min: number, max: number): number {
    return min + Math.floor(this.next() * (max - min + 1));
  }

  /** Float uniforme en [min, max). */
  range(min: number, max: number): number {
    return min + this.next() * (max - min);
  }

  /** Verdadero con probabilidad p. */
  chance(p: number): boolean {
    return this.next() < p;
  }

  /** Estado actual, para que una sim se pueda checkpointear y reanudar. */
  get state(): number {
    return this.s;
  }

  set state(v: number) {
    this.s = v >>> 0;
  }
}

/** Hash 32-bit estable de un string, para convertir nombres en semillas. */
export function hashSeed(text: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}
