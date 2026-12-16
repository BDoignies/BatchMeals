import { getSettings } from '#lib/server/settings';
import { mealsBetween } from '#lib/server/plan';
import { leftovers, listInventory } from '#lib/server/inventory';
import { addDays, today } from '#lib/text';
import { getContext } from '#lib/server/cache';

export function load() {
	const settings = getSettings();
	const from = today();
	const taken = mealsBetween(from, addDays(from, 30)).map((m) => `${m.date}|${m.slot}`);
	return {
		settings,
		taken,
		inventoryCount: listInventory().filter((i) => i.foodId).length,
		leftoverCount: leftovers().length,
		disliked: settings.dislikedFoods.map((id) => getContext().foods.get(id)?.name).filter(Boolean) as string[]
	};
}
