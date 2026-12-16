import { getContext } from '#lib/server/cache';
import { dislikedIn, preferredVariant, summarize } from '#lib/analysis';
import { getSettings } from '#lib/server/settings';

export function load() {
	const ctx = getContext();
	const month = new Date().getMonth() + 1;
	const settings = getSettings();
	const disliked = new Set(settings.dislikedFoods);
	const recipes = [...ctx.recipes.values()].map((r) => {
		const names = dislikedIn(r, null, disliked, ctx);
		return {
			...summarize(r, ctx, month),
			createdAt: r.createdAt ?? '',
			disliked: names,
			// an alternative or an optional line lets you leave them out
			dislikedAvoidable: names.length > 0 && dislikedIn(r, preferredVariant(r, disliked, ctx), disliked, ctx).length === 0
		};
	});
	const tags = [...new Set(recipes.flatMap((r) => r.tags))].sort();
	return { recipes, tags, equipment: settings.equipment, hasDisliked: disliked.size > 0 };
}
