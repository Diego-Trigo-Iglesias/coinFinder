import type { APIRoute } from 'astro';
import type { UploadResponse } from '../../core/domain/models/Upload';
import { requireUserId } from '../../utils/auth';
import { handleApiError } from '../../utils/errors/errorHandler';
import { PayloadTooLargeError, ValidationError } from '../../utils/errors/AppError';
import { mapWithConcurrency } from '../../utils/mapWithConcurrency';
import { readJsonObject, validateDescription, validateTitle } from '../../utils/validation/CoinValidator';
import { UPLOAD_CONFIG } from '../../config/constants';
import { logger } from '../../utils/logger/Logger';

export const prerender = false;

interface UploadedFile {
  data: Buffer;
  title: string;
  description: string;
}

/**
 * Leer las imágenes del cuerpo, en JSON (base64) o como formulario
 */
async function readFiles(request: Request): Promise<UploadedFile[]> {
  const toFile = (data: Buffer, name: unknown, title: unknown, description: unknown): UploadedFile => ({
    data,
    title: validateTitle(String(title || name || '')),
    description: validateDescription(String(description || ''))
  });

  if (request.headers.get('content-type')?.toLowerCase().includes('application/json')) {
    const { images, titles, descriptions } = await readJsonObject(request);
    if (!Array.isArray(images)) {
      throw new ValidationError('Falta la lista de imágenes');
    }

    return images.map((img, i) => {
      if (typeof img?.data !== 'string') {
        throw new ValidationError('Cada imagen debe incluir sus datos en base64');
      }
      return toFile(Buffer.from(img.data, 'base64'), img.filename, titles?.[i], descriptions?.[i]);
    });
  }

  const formData = await request.formData();
  const files = formData.getAll('images').filter((file) => file instanceof File);
  const titles = formData.getAll('titles');
  const descriptions = formData.getAll('descriptions');

  return Promise.all(
    files.map(async (file, i) => toFile(Buffer.from(await file.arrayBuffer()), file.name, titles[i], descriptions[i]))
  );
}

/**
 * Endpoint de API para subida - procesa imágenes de monedas
 */
export const POST: APIRoute = async ({ request, locals }) => {
  try {
    // Import dinámico para evitar problemas con better-sqlite3 en ESM
    const { container } = await import('../../config/container');
    const userId = requireUserId(locals);
    if (Number(request.headers.get('content-length')) > UPLOAD_CONFIG.MAX_BODY_BYTES) {
      throw new PayloadTooLargeError('La subida es demasiado grande');
    }

    const files = await readFiles(request);
    if (files.length === 0) {
      throw new ValidationError('No se recibieron imágenes');
    }
    if (files.length > UPLOAD_CONFIG.MAX_FILES) {
      throw new PayloadTooLargeError(`Puedes subir como máximo ${UPLOAD_CONFIG.MAX_FILES} imágenes a la vez`);
    }

    // Obtener servicios
    const imageService = container.imageService;
    const analysisService = container.analysisService;
    const comparisonService = container.comparisonService;
    const coinService = container.coinService;

    logger.info('Carga en procesamiento', { fileCount: files.length });

    // Validar todo antes de gastar cuota de la IA
    await mapWithConcurrency(files, UPLOAD_CONFIG.CONCURRENCY, async ({ data }) => {
      if (data.length > UPLOAD_CONFIG.MAX_FILE_BYTES) {
        throw new PayloadTooLargeError(`Cada imagen puede ocupar como máximo ${UPLOAD_CONFIG.MAX_FILE_BYTES / 1024 / 1024} MB`);
      }
      await imageService.validateImage(data);
    });
    container.analysisLimiter.consume(userId, files.length);
    await container.dailyQuota.consume(userId, files.length);

    // Procesar con concurrencia acotada y caché de predicciones
    const predictionCache = container.predictionCache;
    const processedImages = await mapWithConcurrency(files, UPLOAD_CONFIG.CONCURRENCY, async ({ data, title, description }, index) => {
      const imageData = await imageService.processForStorage(data);
      const hash = await imageService.computeHash(imageData);

      // Revisar caché por hash antes de llamar a la IA
      let aiInfo: any = predictionCache.get(hash);
      if (!aiInfo) {
        const analysisImage = await imageService.processForAnalysis(data);
        aiInfo = await analysisService.analyzeCoinImage(analysisImage, data.length);
        predictionCache.set(hash, aiInfo);
      }

      const thumbnail = await imageService.createThumbnail(imageData);

      return { imageData, hash, aiInfo, title, description, thumbnail, index };
    });

    const imageHashes = processedImages.map((img, index) => ({ index, hash: img.hash }));
    const batchDuplicates = comparisonService.findBatchDuplicates(imageHashes);
    const existingCoins = await coinService.getAllCoinsForComparison(userId);
    const duplicatesInBatch = batchDuplicates.map(dup => ({
      match: {
        id: dup.primaryIndex,
        name: processedImages[dup.primaryIndex].title,
        ...processedImages[dup.primaryIndex].aiInfo
      },
      duplicateId: dup.duplicateIndex,
      distance: dup.distance,
      image: processedImages[dup.duplicateIndex].thumbnail
    }));

    // Solo se descarta la misma foto: dos monedas parecidas se avisan, pero se pueden guardar
    const processedSet = new Set(batchDuplicates.filter(d => d.distance === 0).map(d => d.duplicateIndex));
    const analysisResults = processedImages.filter((_, i) => !processedSet.has(i))
      .map(img => {
        const existingMatch = comparisonService.findBestMatch( img.hash, img.aiInfo, existingCoins  );

        return {
          index: img.index,
          hash: img.hash,
          title: img.title,
          description: img.description,
          aiInfo: img.aiInfo,
          image: img.thumbnail,
          imageData: img.imageData.toString('base64'),
          existingMatch: existingMatch ? {
            id: existingMatch.id,
            name: existingMatch.name,
            distance: existingMatch.distance,
            year: existingMatch.year,
            coinType: existingMatch.coinType,
            country: existingMatch.country,
            denomination: existingMatch.denomination
          } : null
        };
      });

    const response: UploadResponse = { analysisResults, duplicatesInBatch };

    logger.info('Carga procesada correctamente', {
      totalImages: files.length,
      uniqueImages: analysisResults.length,
      duplicates: duplicatesInBatch.length
    });

    return new Response(JSON.stringify(response), { status: 200, headers: { 'Content-Type': 'application/json' } });
  } catch (error) {
    return handleApiError(error);
  }
};