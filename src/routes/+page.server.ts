import { planView } from '#lib/server/planview';
import { listInventory } from '#lib/server/inventory';
import { getContext } from '#lib/server/cache';
import { summarize } from '#lib/analysis';
import { addDays, daysBetween, today } from '#lib/text';

export function load() {
	const ctx = getContext();
	const t = today();
	const meals = planView(t, addDays(t, 2));
	const expiring = listInventory()
		.filter((i) => i.expiresOn && daysBetween(t, i.expiresOn) <= 3)
		.map((i) => ({
			id: i.id,
			name: i.foodId ? (ctx.foods.get(i.foodId)?.name ?? '?') : `Restes : ${ctx.recipes.get(i.recipeId ?? -1)?.name ?? '?'}`,
			expiresOn: i.expiresOn!
		}));
	const month = new Date().getMonth() + 1;
	const seasonal = [...ctx.recipes.values()]
		.filter((r) => r.kind === 'plat')
		.map((r) => summarize(r, ctx, month))
		.filter((s) => s.seasonal.length > 0 && !s.offSeason.length)
		.sort(() => Math.random() - 0.5)
		.slice(0, 4);
	const inSeason = [...ctx.foods.values()].filter((f) => f.season?.includes(month) && ['legumes', 'fruits', 'herbes'].includes(f.category)).map((f) => f.name);
	const toReview = [...ctx.foods.values()].filter((f) => f.needsReview).length;
	return { meals, expiring, seasonal, inSeason, toReview, month };
}
