import { endpoint, id } from '#lib/server/http';
import { setFavorite } from '#lib/server/recipes';

export const POST = endpoint(async ({ request, params }) => setFavorite(id(params), !!(await request.json()).favorite));
