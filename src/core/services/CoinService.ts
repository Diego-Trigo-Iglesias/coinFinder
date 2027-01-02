import type { ICoinRepository } from "../repositories/CoinRepository";
import type {
  Coin,
  CreateCoinData,
  UpdateCoinData,
} from "../domain/models/Coin";
import { DUPLICATE_COIN_MESSAGE } from "../repositories/CoinRepository";
import {
  ConflictError,
  NotFoundError,
  ValidationError,
} from "../../utils/errors/AppError";
import {
  validateTitle,
  validateDescription,
  validateRarity,
} from "../../utils/validation/CoinValidator";
import { UPLOAD_CONFIG } from "../../config/constants";
import { logger } from "../../utils/logger/Logger";

//Servicio para lógica de negocio de monedas
export class CoinService {
  constructor(private coinRepository: ICoinRepository) {}

  //Crear una nueva moneda
  async createCoin(
    userId: string,
    coinData: CreateCoinData,
    imageData: Buffer,
  ): Promise<Coin> {
    const validatedData: CreateCoinData = {
      ...coinData,
      name: validateTitle(coinData.name),
      description: validateDescription(coinData.description),
      rarity: validateRarity(coinData.rarity),
    };

    if (await this.coinRepository.findByHash(userId, validatedData.hash)) {
      throw new ConflictError(DUPLICATE_COIN_MESSAGE);
    }
    if ((await this.coinRepository.count(userId)) >= UPLOAD_CONFIG.MAX_COINS_PER_USER) {
      throw new ConflictError(
        `Tu colección ha llegado al máximo de ${UPLOAD_CONFIG.MAX_COINS_PER_USER} monedas. Borra alguna para guardar más.`,
      );
    }

    logger.info("Creando moneda", { name: validatedData.name });

    const coin = await this.coinRepository.create(
      userId,
      validatedData,
      imageData,
    );

    return coin;
  }

  // Obtener moneda por ID
  async getCoinById(userId: string, id: number): Promise<Coin> {
    const coin = await this.coinRepository.findById(userId, id);

    if (!coin) {
      throw new NotFoundError("Coin", id);
    }

    return coin;
  }

  // Obtener moneda por hash
  async getCoinByHash(userId: string, hash: string): Promise<Coin | null> {
    return await this.coinRepository.findByHash(userId, hash);
  }

  // Obtener todas las monedas con paginación
  async getAllCoins(
    userId: string,
    limit?: number,
    offset?: number,
  ): Promise<{
    coins: Coin[];
    total: number;
  }> {
    const coins = await this.coinRepository.findAll(userId, limit, offset);
    const total = await this.coinRepository.count(userId);

    return { coins, total };
  }

  // Obtener todas las monedas para comparación (en cache)
  async getAllCoinsForComparison(userId: string): Promise<Coin[]> {
    return await this.coinRepository.getAllForComparison(userId);
  }

  // Actualizar moneda
  async updateCoin(
    userId: string,
    id: number,
    data: UpdateCoinData,
  ): Promise<Coin> {
    if (Object.values(data).every((value) => value === undefined)) {
      throw new ValidationError("No se indicó ningún campo que actualizar");
    }

    // Validar entrada
    const validatedData: UpdateCoinData = {
      ...data,
      name: data.name !== undefined ? validateTitle(data.name) : undefined,
      description:
        data.description !== undefined
          ? validateDescription(data.description)
          : undefined,
      rarity:
        data.rarity !== undefined ? validateRarity(data.rarity) : undefined,
    };

    const updated = await this.coinRepository.update(
      userId,
      id,
      validatedData,
    );

    if (!updated) {
      throw new NotFoundError("Moneda", id);
    }

    return this.getCoinById(userId, id);
  }

  // Eliminar moneda
  async deleteCoin(userId: string, id: number): Promise<void> {
    const deleted = await this.coinRepository.delete(userId, id);

    if (!deleted) {
      throw new NotFoundError("Moneda", id);
    }

    logger.info("Moneda eliminada", { id });
  }

  // Obtener imagen de moneda
  async getCoinImage(userId: string, id: number): Promise<Buffer> {
    const imageData = await this.coinRepository.getImage(userId, id);

    if (!imageData) {
      throw new NotFoundError("Imagen de moneda", id);
    }

    return imageData;
  }

  // Obtener conteo de monedas
  async getCount(userId: string): Promise<number> {
    return await this.coinRepository.count(userId);
  }
}
