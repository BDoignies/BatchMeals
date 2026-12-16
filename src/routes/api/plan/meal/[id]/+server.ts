import { endpoint, id } from '#lib/server/http';
import { deleteMeal, moveMeal, updateMealPeople } from '#lib/server/plan';

export const PATCH = endpoint(async ({ request, params }) => {
	const body = await request.json();
	if (body.date && body.slot) moveMeal(id(params), body.date, body.slot);
	if (body.people) updateMealPeople(id(params), Number(body.people));
});
export const DELETE = endpoint(({ params }) => deleteMeal(id(params)));
