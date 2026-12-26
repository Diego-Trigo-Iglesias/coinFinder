import type { APIRoute } from 'astro';
import type { CreateCoinData } from '../../core/domain/models/Coin';
import { requireUserId } from '../../utils/auth';
import { handleApiError } from '../../utils/errors/errorHandler';
import { PayloadTooLargeError, ValidationError } from '../../utils/errors/AppError';
import { readJsonObject, validateOptionalText } from '../../utils/validation/CoinValidator';
import { UPLOAD_CONFIG } from '../../config/constants';
import { logger } from '../../utils/logger/Logger';

export const prerender = false;

/**
 * Endpoint de API para guardar moneda
 */
export const POST: APIRoute = async ({ request, locals }) => {
  try {
    // Import dinámico para evitar problemas con better-sqlite3 en ESM
    const { container } = await import('../../config/container');
    const { imageData, title, description, aiInfo } = await readJsonObject(request);

    if (typeof imageData !== 'string' || !imageData) {
      throw new ValidationError('Falta la imagen de la moneda');
    }

    const base64String = imageData.includes(',') ? imageData.split(',')[1] : imageData;
    const receivedImage = Buffer.from(base64String, 'base64');
    if (receivedImage.length > UPLOAD_CONFIG.MAX_STORED_IMAGE_BYTES) {
      throw new PayloadTooLargeError('La imagen es demasiado grande');
    }

    // La imagen y el hash los decide el servidor, no el cliente
    const imageService = container.imageService;
    const imageBuffer = await imageService.ensureStorable(receivedImage);
    const hash = await imageService.computeHash(imageBuffer);

    // Preparar datos de moneda
    const coinData: CreateCoinData = {
      name: validateOptionalText(title, 'title') || 'Moneda',
      description: typeof description === 'string' ? description : '',
      hash,
      year: validateOptionalText(aiInfo?.year, 'year'),
      coinType: validateOptionalText(aiInfo?.coinType, 'coinType'),
      mint: validateOptionalText(aiInfo?.mint, 'mint'),
      approximateValue: validateOptionalText(aiInfo?.value, 'value'),
      rarity: aiInfo?.rarity || 1,
      country: validateOptionalText(aiInfo?.country, 'country'),
      denomination: validateOptionalText(aiInfo?.denomination, 'denomination')
    };

    // Guardar moneda
    const coinService = container.coinService;
    const savedCoin = await coinService.createCoin(requireUserId(locals), coinData, imageBuffer);

    logger.info('Moneda guardada correctamente', { id: savedCoin.id });

    return new Response(
      JSON.stringify({
        success: true,
        message: 'Moneda guardada correctamente',
        coinId: savedCoin.id
      }),
      {
        status: 200,
        headers: { 'Content-Type': 'application/json' }
      }
    );
  } catch (error) {
    return handleApiError(error);
  }
};
