import { endpoint } from '#lib/server/http';
import { createBatch, mergeDuplicateBatches } from '#lib/server/plan';
import { deleteInventory, leftovers } from '#lib/server/inventory';
import { getDb } from '#lib/server/db';
import type { Slot, Variant } from '#lib/types';

interface Accepted {
	recipeId: number;
	variant: Variant;
	meals: { date: string; slot: Slot; people: number }[];
	fromLeftovers?: boolean;
}

/** Save a generated proposal into the plan. Leftover meals are taken out of the stock. */
export const POST = endpoint(async ({ request }) => {
	const { batches } = (await request.json()) as { batches: Accepted[] };
	const ids: number[] = [];
	getDb().transaction(() => {
		for (const b of batches) {
			if (b.fromLeftovers) {
				const id = createBatch({ recipeId: b.recipeId, variant: null, meals: b.meals, note: 'Restes' });
				getDb().prepare('UPDATE batches SET cooked = 1 WHERE id = ?').run(id);
				let toEat = b.meals.reduce((s, m) => s + m.people, 0);
				for (const l of leftovers().filter((x) => x.recipeId === b.recipeId)) {
					if (toEat <= 0) break;
					const used = Math.min(toEat, l.portions);
					toEat -= used;
					if (used >= l.portions) deleteInventory(l.itemId);
					else getDb().prepare('UPDATE inventory SET quantity = ? WHERE id = ?').run(l.portions - used, l.itemId);
				}
				ids.push(id);
			} else ids.push(createBatch({ recipeId: b.recipeId, variant: b.variant, meals: b.meals }));
		}
	})();
	// a dish already planned (or proposed twice) is cooked once when it keeps long enough
	const merged = mergeDuplicateBatches(ids);
	return { ids: ids.map((id) => merged.get(id) ?? id), merged: [...merged].filter(([a, b]) => a !== b).length };
});
