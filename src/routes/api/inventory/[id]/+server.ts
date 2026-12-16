import { endpoint, id } from '#lib/server/http';
import { deleteInventory, updateInventory } from '#lib/server/inventory';

export const PATCH = endpoint(async ({ request, params }) => updateInventory(id(params), await request.json()));
export const DELETE = endpoint(({ params }) => deleteInventory(id(params)));
