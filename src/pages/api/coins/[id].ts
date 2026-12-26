import type { APIRoute } from 'astro';
import { requireUserId } from '../../../utils/auth';
import { handleApiError } from '../../../utils/errors/errorHandler';
import { readJsonObject, validateId, validateOptionalText } from '../../../utils/validation/CoinValidator';
import type { UpdateCoinData } from '../../../core/domain/models/Coin';

export const prerender = false;

export const GET: APIRoute = async ({ params, locals }) => {
  try {
    // Import dinámico para evitar problemas con better-sqlite3 en ESM
    const { container } = await import('../../../config/container');
    const id = validateId(params.id);

    const coinService = container.coinService;
    const coin = await coinService.getCoinById(requireUserId(locals), id);

    return new Response(JSON.stringify(coin), {
      status: 200,
      headers: {
        'Content-Type': 'application/json',
        'Cache-Control': 'private, max-age=300'
      }
    });
  } catch (error) {
    return handleApiError(error);
  }
};

/**
 * Actualizar moneda por ID
 */
export const PUT: APIRoute = async ({ params, request, locals }) => {
  try {
    // Import dinámico para evitar problemas con better-sqlite3 en ESM
    const { container } = await import('../../../config/container');
    const id = validateId(params.id);

    const isJson = request.headers.get('content-type')?.includes('application/json');
    const data: Record<string, any> = isJson
      ? await readJsonObject(request)
      : Object.fromEntries(await request.formData());

    // Los campos que no se envían quedan en undefined y no se modifican
    const updateData: UpdateCoinData = {
      name: validateOptionalText(data.name, 'name'),
      description: data.description === undefined ? undefined : String(data.description ?? ''),
      year: validateOptionalText(data.year, 'year'),
      coinType: validateOptionalText(data.coin_type, 'coin_type'),
      mint: validateOptionalText(data.mint, 'mint'),
      approximateValue: validateOptionalText(data.approximate_value, 'approximate_value'),
      rarity: data.rarity ?? undefined,
      country: validateOptionalText(data.country, 'country'),
      denomination: validateOptionalText(data.denomination, 'denomination')
    };

    const coinService = container.coinService;
    const updatedCoin = await coinService.updateCoin(requireUserId(locals), id, updateData);

    return new Response(JSON.stringify({ success: true, coin: updatedCoin }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' }
    });
  } catch (error) {
    return handleApiError(error);
  }
};

/**
 * Eliminar moneda por ID
 */
export const DELETE: APIRoute = async ({ params, locals }) => {
  try {
    // Import dinámico para evitar problemas con better-sqlite3 en ESM
    const { container } = await import('../../../config/container');
    const id = validateId(params.id);

    const coinService = container.coinService;
    await coinService.deleteCoin(requireUserId(locals), id);

    return new Response(JSON.stringify({ success: true }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' }
    });
  } catch (error) {
    return handleApiError(error);
  }
};
