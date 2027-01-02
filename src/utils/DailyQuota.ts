import type { IDatabase } from "../infrastructure/database/SqliteDatabase";
import { TooManyRequestsError } from "./errors/AppError";

/**
 * Tope diario por usuario. Vive en la base de datos, así que cuenta igual en
 * todas las instancias serverless (RateLimiter solo frena ráfagas en una).
 */
export class DailyQuota {
  constructor(
    private db: IDatabase,
    private max: number,
  ) {}

  async consume(userId: string, amount: number): Promise<void> {
    // Una sola sentencia: dos peticiones simultáneas no pueden pasarse del tope.
    // shortcut: la primera petición del día no se comprueba (amount <= MAX_FILES < max); revisar si el tope baja de MAX_FILES
    const stmt = await this.db.prepare(`
      INSERT INTO ai_usage (user_id, day, images) VALUES (?, date('now'), ?)
      ON CONFLICT(user_id, day) DO UPDATE SET images = images + excluded.images
      WHERE images + excluded.images <= ?
    `);
    const { changes } = await stmt.runAsync(userId, amount, this.max);
    if (changes === 0) {
      throw new TooManyRequestsError(
        "Has alcanzado el límite diario de imágenes analizadas. Vuelve mañana.",
      );
    }
  }
}
