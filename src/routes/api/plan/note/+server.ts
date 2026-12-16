import { endpoint } from '#lib/server/http';
import { addNoteMeal } from '#lib/server/plan';

export const POST = endpoint(async ({ request }) => {
	const b = await request.json();
	addNoteMeal(b.date, b.slot, String(b.note ?? '').slice(0, 100) || 'Repas libre', Number(b.people) || 1);
});
