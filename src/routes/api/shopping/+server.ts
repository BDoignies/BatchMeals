import { endpoint } from '#lib/server/http';
import { addShopping, listShopping } from '#lib/server/shopping';

export const GET = endpoint(() => listShopping());
export const POST = endpoint(async ({ request }) => {
	const b = await request.json();
	if (!b.label?.trim() && !b.foodId) throw new Error('Article vide');
	addShopping(b.label ?? '', b.foodId ?? null, b.quantity ?? null, b.unit ?? null);
});
