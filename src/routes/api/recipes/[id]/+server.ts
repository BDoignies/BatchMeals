import { endpoint, id } from '#lib/server/http';
import { deleteRecipe, updateRecipe } from '#lib/server/recipes';
import { addHomemadeAlternatives } from '#lib/server/relink';

export const PUT = endpoint(async ({ request, params }) => {
	const out = updateRecipe(id(params), await request.json());
	// ingredients that can be made at home (linked on the ingredient page) get their homemade alternative
	addHomemadeAlternatives([id(params)]);
	return out;
});
export const DELETE = endpoint(({ params }) => deleteRecipe(id(params)));
