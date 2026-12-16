import { endpoint, id } from '#lib/server/http';
import { deleteShopping, toggleShopping } from '#lib/server/shopping';

export const PATCH = endpoint(async ({ request, params }) => toggleShopping(id(params), !!(await request.json()).checked));
export const DELETE = endpoint(({ params }) => deleteShopping(id(params)));
