import { endpoint, id } from '#lib/server/http';
import { mergeFood } from '#lib/server/relink';

/** Merge this food into another one (body: { into }), which keeps its name as an alias. */
export const POST = endpoint(async ({ request, params }) => mergeFood(id(params), Number((await request.json()).into)));
