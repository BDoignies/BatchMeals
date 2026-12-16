import { endpoint, id } from '#lib/server/http';
import { addMealToBatch, deleteBatch, setCooked, updateBatch } from '#lib/server/plan';
import { getSettings } from '#lib/server/settings';

export const PATCH = endpoint(async ({ request, params }) => {
	const body = await request.json();
	if (body.cooked !== undefined) return setCooked(id(params), !!body.cooked, body.deduct ?? getSettings().useInventory);
	if (body.addMeal) return addMealToBatch(id(params), body.addMeal.date, body.addMeal.slot, body.addMeal.people, body.addMeal.grow ?? true);
	return updateBatch(id(params), body);
});
export const DELETE = endpoint(({ params }) => deleteBatch(id(params)));
