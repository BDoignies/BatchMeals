import { endpoint } from '#lib/server/http';
import { allFoodData, createFood } from '#lib/server/foods';
import { addHomemadeAlternatives, relinkToFood } from '#lib/server/relink';

export const GET = endpoint(() => allFoodData().map(({ nutrients, nutrition, ...f }) => f));
export const POST = endpoint(async ({ request }) => {
	const body = await request.json();
	const newId = createFood(body);
	// link recipes that mention this ingredient by name
	relinkToFood(newId, [body.name, ...(body.relink ?? [])]);
	const homemadeAdded = body.homemadeRecipeId ? addHomemadeAlternatives(null, newId).length : 0;
	return { id: newId, homemadeAdded };
});
