import type { APIRoute } from 'astro';
import { requireUserId } from '../../../utils/auth';
import { handleApiError } from '../../../utils/errors/errorHandler';
import { validateId } from '../../../utils/validation/CoinValidator';

export const prerender = false;

export const GET: APIRoute = async ({ params, locals }) => {
  try {
    // Import dinámico para evitar problemas con better-sqlite3 en ESM
    const { container } = await import('../../../config/container');
    const id = validateId(params.id);
    const coinService = container.coinService;
    const imageData = await coinService.getCoinImage(requireUserId(locals), id);

    return new Response(new Uint8Array(imageData), {
      headers: {
        'Content-Type': 'image/jpeg',
        'Cache-Control': 'private, max-age=31536000, immutable'
      },
    });
  } catch (error) {
    return handleApiError(error);
  }
};
