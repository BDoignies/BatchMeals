import { endpoint } from '#lib/server/http';
import { createRecipe } from '#lib/server/recipes';
import { addHomemadeAlternatives } from '#lib/server/relink';

export const POST = endpoint(async ({ request }) => {
	const id = createRecipe(await request.json());
	// ingredients that can be made at home get their homemade alternative
	addHomemadeAlternatives([id]);
	return { id };
});
