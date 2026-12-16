import { endpoint } from '#lib/server/http';
import { addInventory, clearInventory } from '#lib/server/inventory';

export const POST = endpoint(async ({ request }) => ({ id: addInventory(await request.json()) }));
export const DELETE = endpoint(() => clearInventory());
