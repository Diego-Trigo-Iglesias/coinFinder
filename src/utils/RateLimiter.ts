import { TooManyRequestsError } from "./errors/AppError";

/**
 * Límite de uso por clave en una ventana fija.
 * Vive en memoria: en serverless cada instancia lleva su propia cuenta, así que
 * frena abusos evidentes pero no es una cuota global exacta.
 */
export class RateLimiter {
  private windows = new Map<string, { start: number; used: number }>();

  constructor(
    private max: number,
    private windowMs: number,
  ) {}

  consume(key: string, amount = 1): void {
    const now = Date.now();
    for (const [k, w] of this.windows) {
      if (now - w.start >= this.windowMs) this.windows.delete(k);
    }

    const window = this.windows.get(key) ?? { start: now, used: 0 };
    if (window.used + amount > this.max) {
      throw new TooManyRequestsError(
        "Has analizado demasiadas imágenes seguidas. Espera un poco e inténtalo de nuevo.",
      );
    }
    window.used += amount;
    this.windows.set(key, window);
  }
}
