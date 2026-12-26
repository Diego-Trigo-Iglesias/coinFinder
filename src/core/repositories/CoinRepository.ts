import type {
  Coin,
  CreateCoinData,
  UpdateCoinData,
} from "../domain/models/Coin";
import type { IDatabase } from "../../infrastructure/database/SqliteDatabase";
import type { ICache } from "../../infrastructure/cache/InMemoryCache";
import { ConflictError, DatabaseError } from "../../utils/errors/AppError";
import { logger } from "../../utils/logger/Logger";

export const DUPLICATE_COIN_MESSAGE = "Esta foto ya está en la colección";

// Campos editables y su columna: el UPDATE solo se construye a partir de esta lista
const UPDATABLE_COLUMNS = {
  name: "name",
  description: "description",
  year: "year",
  coinType: "coin_type",
  mint: "mint",
  approximateValue: "approximate_value",
  rarity: "rarity",
  country: "country",
  denomination: "denomination",
} as const satisfies Record<keyof UpdateCoinData, string>;

/**
 * Interfaz de repositorio para acceso a datos de monedas
 */
export interface ICoinRepository {
  create(
    userId: string,
    coinData: CreateCoinData,
    imageData: Buffer,
  ): Promise<Coin>;
  findById(userId: string, id: number): Promise<Coin | null>;
  findByHash(userId: string, hash: string): Promise<Coin | null>;
  findAll(userId: string, limit?: number, offset?: number): Promise<Coin[]>;
  update(userId: string, id: number, data: UpdateCoinData): Promise<boolean>;
  delete(userId: string, id: number): Promise<boolean>;
  count(userId: string): Promise<number>;
  getAllForComparison(userId: string): Promise<Coin[]>;
  getImage(userId: string, id: number): Promise<Buffer | null>;
  invalidateCache(userId: string): void;
}

/**
 * Implementación SQLite del repositorio de monedas
 */
export class CoinRepository implements ICoinRepository {
  private db: IDatabase;
  private cache: ICache<Coin[]>;

  constructor(database: IDatabase, cache: ICache<Coin[]>) {
    this.db = database;
    this.cache = cache;
  }

  async create(
    userId: string,
    coinData: CreateCoinData,
    imageData: Buffer,
  ): Promise<Coin> {
    try {
      const stmt = await this.db.prepare(`
        INSERT INTO coins (
          user_id, name, description, image_data, hash, year, coin_type, mint, 
          approximate_value, rarity, country, denomination
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);

      const result = await stmt.runAsync(
        userId,
        coinData.name,
        coinData.description,
        imageData,
        coinData.hash,
        coinData.year || null,
        coinData.coinType || null,
        coinData.mint || null,
        coinData.approximateValue || null,
        coinData.rarity,
        coinData.country || null,
        coinData.denomination || null,
      );

      this.invalidateCache(userId);

      // libsql devuelve un bigint, que JSON.stringify no admite
      const id = Number(result.lastInsertRowid);
      logger.info("Moneda creada", { id, hash: coinData.hash });

      return {
        id,
        ...coinData,
        dateAdded: new Date(),
      };
    } catch (error) {
      if (/UNIQUE constraint failed: coins\.user_id, coins\.hash/.test(String(error))) {
        throw new ConflictError(DUPLICATE_COIN_MESSAGE);
      }
      logger.error("No se pudo crear moneda", { error, coinData });
      throw new DatabaseError("Failed to create coin", error);
    }
  }

  async findById(userId: string, id: number): Promise<Coin | null> {
    try {
      const stmt = await this.db.prepare(
        "SELECT * FROM coins WHERE id = ? AND user_id = ?",
      );
      const row = (await stmt.getAsync(id, userId)) as any;

      if (!row) {
        return null;
      }

      return this.mapRowToCoin(row);
    } catch (error) {
      logger.error("No se pudo encontrar moneda por ID", { error, id });
      throw new DatabaseError("No se pudo encontrar moneda", error);
    }
  }

  async findByHash(userId: string, hash: string): Promise<Coin | null> {
    try {
      const stmt = await this.db.prepare(
        "SELECT * FROM coins WHERE user_id = ? AND hash = ?",
      );
      const row = (await stmt.getAsync(userId, hash)) as any;

      if (!row) {
        return null;
      }

      return this.mapRowToCoin(row);
    } catch (error) {
      logger.error("No se pudo encontrar moneda por hash", { error, hash });
      throw new DatabaseError("No se pudo encontrar moneda", error);
    }
  }

  async findAll(userId: string, limit = 50, offset = 0): Promise<Coin[]> {
    try {
      const stmt = await this.db.prepare(`
        SELECT id, name, description, hash, year, coin_type, mint, 
               approximate_value, rarity, country, denomination, date_added
        FROM coins 
        WHERE user_id = ?
        ORDER BY date_added DESC 
        LIMIT ? OFFSET ?
      `);

      const rows = (await stmt.allAsync(userId, limit, offset)) as any[];
      return rows.map((row) => this.mapRowToCoin(row));
    } catch (error) {
      logger.error("No se pudo encontrar todas las monedas", {
        error,
        limit,
        offset,
      });
      throw new DatabaseError("No se pudo encontrar monedas", error);
    }
  }

  // Actualiza solo los campos presentes; una cadena vacía deja la columna a NULL
  async update(
    userId: string,
    id: number,
    data: UpdateCoinData,
  ): Promise<boolean> {
    const fields = (
      Object.keys(UPDATABLE_COLUMNS) as (keyof UpdateCoinData)[]
    ).filter((field) => data[field] !== undefined);
    if (fields.length === 0) return false;

    try {
      const assignments = fields.map(
        (field) => `${UPDATABLE_COLUMNS[field]} = ?`,
      );
      const stmt = await this.db.prepare(
        `UPDATE coins SET ${assignments.join(", ")} WHERE id = ? AND user_id = ?`,
      );

      const result = await stmt.runAsync(
        ...fields.map((field) =>
          field === "description" ? data[field] : data[field] || null,
        ),
        id,
        userId,
      );

      this.invalidateCache(userId);

      const updated = result.changes > 0;
      if (updated) {
        logger.info("Moneda actualizada", { id });
      }

      return updated;
    } catch (error) {
      logger.error("No se pudo actualizar moneda", { error, id, data });
      throw new DatabaseError("No se pudo actualizar moneda", error);
    }
  }

  async delete(userId: string, id: number): Promise<boolean> {
    try {
      const stmt = await this.db.prepare(
        "DELETE FROM coins WHERE id = ? AND user_id = ?",
      );
      const result = await stmt.runAsync(id, userId);

      this.invalidateCache(userId);

      const deleted = result.changes > 0;
      if (deleted) {
        logger.info("Moneda eliminada", { id });
      }

      return deleted;
    } catch (error) {
      logger.error("No se pudo eliminar moneda", { error, id });
      throw new DatabaseError("No se pudo eliminar moneda", error);
    }
  }

  async count(userId: string): Promise<number> {
    try {
      const stmt = await this.db.prepare(
        "SELECT COUNT(*) as count FROM coins WHERE user_id = ?",
      );
      const result = (await stmt.getAsync(userId)) as any;
      return result.count;
    } catch (error) {
      logger.error("No se pudo contar monedas", { error });
      throw new DatabaseError("No se pudo contar monedas", error);
    }
  }

  async getAllForComparison(userId: string): Promise<Coin[]> {
    const cached = this.cache.get(userId);
    if (cached) {
      logger.debug("Devolviendo monedas caché para comparación");
      return cached;
    }

    try {
      const stmt = await this.db.prepare(`
        SELECT id, name, description, hash, year, coin_type, mint, 
               approximate_value, rarity, country, denomination, date_added
        FROM coins
        WHERE user_id = ?
      `);

      const rows = (await stmt.allAsync(userId)) as any[];
      const coins = rows.map((row) => this.mapRowToCoin(row));

      this.cache.set(userId, coins);
      logger.debug("Monedas caché para comparación", { count: coins.length });

      return coins;
    } catch (error) {
      logger.error("No se pudo obtener todas las monedas para comparación", {
        error,
      });
      throw new DatabaseError(
        "No se pudo obtener monedas para comparación",
        error,
      );
    }
  }

  async getImage(userId: string, id: number): Promise<Buffer | null> {
    try {
      const stmt = await this.db.prepare(
        "SELECT image_data FROM coins WHERE id = ? AND user_id = ?",
      );
      const row = (await stmt.getAsync(id, userId)) as any;

      if (!row || !row.image_data) {
        return null;
      }

      return row.image_data;
    } catch (error) {
      logger.error("No se pudo obtener imagen de moneda", { error, id });
      throw new DatabaseError("No se pudo obtener imagen de moneda", error);
    }
  }

  invalidateCache(userId: string): void {
    this.cache.invalidate(userId);
    logger.debug("Caché de monedas invalidado");
  }

  private mapRowToCoin(row: any): Coin {
    return {
      id: row.id,
      name: row.name,
      description: row.description || "",
      hash: row.hash,
      year: row.year,
      coinType: row.coin_type,
      mint: row.mint,
      approximateValue: row.approximate_value,
      rarity: row.rarity,
      country: row.country,
      denomination: row.denomination,
      dateAdded: new Date(row.date_added),
    };
  }
}
