import { endpoint, id } from '#lib/server/http';
import { relinkToFood } from '#lib/server/relink';

/** Link raw (unrecognised) ingredient names of all recipes to this food. */
export const POST = endpoint(async ({ request, params }) => ({ linked: relinkToFood(id(params), (await request.json()).names ?? []) }));
