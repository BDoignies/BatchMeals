import { endpoint, id } from '#lib/server/http';
import { addAliasAndLink } from '#lib/server/relink';

/** Add a raw ingredient name (body: { name }) as another name of this food and link the recipes using it. */
export const POST = endpoint(async ({ request, params }) => ({ linked: addAliasAndLink(id(params), String((await request.json()).name ?? '')) }));
