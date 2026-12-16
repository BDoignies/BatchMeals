import { endpoint } from '#lib/server/http';
import { completeSession } from '#lib/server/sessions';
import { getSettings } from '#lib/server/settings';

/** Finish a cooking session: every batch of that day is marked cooked (and its ingredients leave the stock). */
export const POST = endpoint(async ({ request }) => {
	const { date, deduct } = await request.json();
	if (!/^\d{4}-\d{2}-\d{2}$/.test(String(date))) throw new Error('Date invalide');
	return { cooked: completeSession(date, deduct ?? getSettings().useInventory) };
});
