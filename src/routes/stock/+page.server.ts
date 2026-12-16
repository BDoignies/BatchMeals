import { getContext } from '#lib/server/cache';
import { listInventory } from '#lib/server/inventory';
import { rankByStock } from '#lib/server/recommender';
import { getSettings } from '#lib/server/settings';
import { editorLists } from '#lib/server/editor';

export function load() {
	const ctx = getContext();
	const settings = getSettings();
	const items = listInventory().map((i) => {
		const f = i.foodId ? ctx.foods.get(i.foodId) : null;
		const r = i.recipeId ? ctx.recipes.get(i.recipeId) : null;
		return {
			...i,
			name: f?.name ?? (r ? `Restes : ${r.name}` : '?'),
			category: f?.category ?? 'restes',
			pieceName: f?.pieceName ?? null,
			pieceWeight: f?.pieceWeight ?? null,
			density: f?.density ?? null,
			packageQty: f?.packageQty ?? null,
			packageUnit: f?.packageUnit ?? null,
			soldBy: f?.soldBy ?? null
		};
	});
	return {
		items,
		settings,
		suggestions: items.length ? rankByStock({ diet: settings.diet, disliked: settings.dislikedFoods }).slice(0, 12) : [],
		...editorLists()
	};
}
