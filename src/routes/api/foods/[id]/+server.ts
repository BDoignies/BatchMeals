import { addHomemadeAlternatives, relinkToFood } from '#lib/server/relink';
import { endpoint, id } from '#lib/server/http';
import { deleteFood, getFood, updateFood } from '#lib/server/foods';
import { recipesUsingFood } from '#lib/server/recipes';

export const PUT = endpoint(async ({ request, params }) => {
	const foodId = id(params);
	const before = getFood(foodId)?.homemadeRecipeId ?? null;
	const body = await request.json();
	updateFood(foodId, body);
	// a new name or alias may now match ingredients left unlinked in recipes
	relinkToFood(foodId);
	// newly linked to a homemade recipe: offer it as an alternative wherever the ingredient is used
	const now = getFood(foodId)?.homemadeRecipeId ?? null;
	const homemadeAdded = now && now !== before ? addHomemadeAlternatives(null, foodId).length : 0;
	return { ok: true, homemadeAdded };
});
export const DELETE = endpoint(({ params }) => {
	const used = recipesUsingFood(id(params));
	if (used.length) throw new Error(`Utilisé dans : ${used.map((r) => r.name).join(', ')}`);
	deleteFood(id(params));
});
