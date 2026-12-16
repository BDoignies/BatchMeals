import { listShopping, shoppingPlan } from '#lib/server/shopping';
import { pendingBatches } from '#lib/server/plan';
import { getSettings } from '#lib/server/settings';
import { editorLists } from '#lib/server/editor';
import { getContext } from '#lib/server/cache';

export function load() {
	const ctx = getContext();
	return {
		items: listShopping().map((i) => {
			const f = i.foodId ? ctx.foods.get(i.foodId) : null;
			return { ...i, pieceName: f?.pieceName ?? null, pieceWeight: f?.pieceWeight ?? null, density: f?.density ?? null, packageQty: f?.packageQty ?? null, packageUnit: f?.packageUnit ?? null };
		}),
		pending: pendingBatches().length,
		shoppingMode: getSettings().shoppingMode,
		// with a single trip, what would no longer be fresh when cooked
		spoiled: getSettings().shoppingMode === 'once' ? shoppingPlan().spoiled : [],
		useInventory: getSettings().useInventory,
		foods: editorLists().foods
	};
}
