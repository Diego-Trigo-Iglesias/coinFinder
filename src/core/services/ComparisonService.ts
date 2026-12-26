import type { Coin } from "../domain/models/Coin";
import type { AnalysisResult, MatchResult } from "../domain/models/Analysis";
import { COMPARISON_CONFIG } from "../../config/constants";
import { logger } from "../../utils/logger/Logger";

const HASH_BITS = 64;
const PERCEPTUAL_HASH = /^[0-9a-f]{16}$/i;

// Valores que pone AnalysisService cuando no identifica la moneda
const UNKNOWN_VALUES = new Set(["", "moneda", "no detectada", "desconocido"]);

// Dos datos solo coinciden si ambos se conocen
function sameKnownValue(a?: string | null, b?: string | null): boolean {
  const left = String(a ?? "").trim().toLowerCase();
  const right = String(b ?? "").trim().toLowerCase();
  return left === right && !UNKNOWN_VALUES.has(left);
}

//Servicio para comparar imágenes de monedas y detectar duplicados
export class ComparisonService {
  /**
   * Distancia de Hamming en bits (0-64) entre dos hashes hexadecimales.
   * Las filas antiguas pueden tener un hash SHA-256 (64 caracteres), que no es
   * comparable con el perceptual: se tratan como totalmente distintas.
   */
  calculateHammingDistance(hash1: string, hash2: string): number {
    if (!PERCEPTUAL_HASH.test(hash1) || !PERCEPTUAL_HASH.test(hash2)) {
      return HASH_BITS;
    }

    let diff = BigInt(`0x${hash1}`) ^ BigInt(`0x${hash2}`);
    let distance = 0;
    while (diff > 0n) {
      distance += Number(diff & 1n);
      diff >>= 1n;
    }
    return distance;
  }

  //Encontrar la mejor coincidencia para un hash de moneda entre monedas existentes
  findBestMatch(
    targetHash: string,
    aiInfo: AnalysisResult,
    existingCoins: Coin[],
  ): MatchResult | null {
    let bestMatch: Coin | null = null;
    let minDistance = Infinity;

    for (const coin of existingCoins) {
      const distance = this.calculateHammingDistance(targetHash, coin.hash);

      // Calcular puntuación de coincidencia de metadatos
      const metadataScore = this.calculateMetadataScore(aiInfo, coin);
      const adjustedDistance = Math.max(0, distance - metadataScore);
      const isMatch = this.isMatch(distance, metadataScore);

      if (isMatch && adjustedDistance < minDistance) {
        minDistance = adjustedDistance;
        bestMatch = coin;
      }
    }

    if (!bestMatch) {
      return null;
    }

    logger.debug("Coincidencia encontrada para moneda", {
      matchId: bestMatch.id,
      distance: minDistance,
    });

    return {
      id: bestMatch.id,
      name: bestMatch.name,
      distance: minDistance,
      year: bestMatch.year,
      coinType: bestMatch.coinType,
      country: bestMatch.country,
      denomination: bestMatch.denomination,
    };
  }

  // Verificar si dos monedas coinciden basadas en distancia hash y metadatos
  private isMatch(distance: number, metadataScore: number): boolean {
    // Prácticamente la misma foto
    if (distance < COMPARISON_CONFIG.HAMMING_THRESHOLD_EXACT) {
      return true;
    }

    // Foto parecida y además coinciden los datos de la moneda
    return (
      distance < COMPARISON_CONFIG.HAMMING_THRESHOLD_LOOSE &&
      metadataScore >= COMPARISON_CONFIG.METADATA_SCORE_THRESHOLD
    );
  }

  // Calcular puntuación de similitud de metadatos
  private calculateMetadataScore(aiInfo: AnalysisResult, coin: Coin): number {
    let score = 0;

    if (sameKnownValue(coin.year, aiInfo.year)) {
      score += COMPARISON_CONFIG.METADATA_SCORE_YEAR;
    }

    if (sameKnownValue(coin.coinType, aiInfo.coinType)) {
      score += COMPARISON_CONFIG.METADATA_SCORE_TYPE;
    }

    if (sameKnownValue(coin.country, aiInfo.country)) {
      score += COMPARISON_CONFIG.METADATA_SCORE_COUNTRY;
    }

    if (sameKnownValue(coin.denomination, aiInfo.denomination)) {
      score += COMPARISON_CONFIG.METADATA_SCORE_DENOMINATION;
    }

    return score;
  }

  // Encontrar duplicados dentro de un lote de imágenes
  findBatchDuplicates(
    images: Array<{ index: number; hash: string }>,
  ): Array<{ primaryIndex: number; duplicateIndex: number; distance: number }> {
    const duplicates: Array<{
      primaryIndex: number;
      duplicateIndex: number;
      distance: number;
    }> = [];
    const processed = new Set<number>();

    for (let i = 0; i < images.length; i++) {
      if (processed.has(i)) continue;

      const current = images[i];

      for (let j = i + 1; j < images.length; j++) {
        if (processed.has(j)) continue;

        const other = images[j];
        const distance = this.calculateHammingDistance(
          current.hash,
          other.hash,
        );

        if (distance < COMPARISON_CONFIG.HAMMING_THRESHOLD_BATCH_DUPLICATE) {
          duplicates.push({
            primaryIndex: i,
            duplicateIndex: j,
            distance,
          });
          processed.add(j);
        }
      }
    }

    if (duplicates.length > 0) {
      logger.info("Duplicados por lotes encontrados", {
        count: duplicates.length,
      });
    }

    return duplicates;
  }
}
