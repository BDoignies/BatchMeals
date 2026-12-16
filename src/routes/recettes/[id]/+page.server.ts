import { error } from '@sveltejs/kit';
import { getContext } from '#lib/server/cache';
import { recipesUsingRecipe } from '#lib/server/recipes';
import { getSettings } from '#lib/server/settings';
import { mealsOfBatch } from '#lib/server/plan';
import { getDb } from '#lib/server/db';
import { summarize } from '#lib/analysis';
import { contextFor } from '#lib/server/context';

export function load({ params }) {
	const ctx = getContext();
	const recipe = ctx.recipes.get(Number(params.id));
	if (!recipe) error(404, 'Recette introuvable');
	const settings = getSettings();
	const upcoming = getDb()
		.prepare(
			`SELECT b.id FROM batches b JOIN meals m ON m.batch_id = b.id
			 WHERE b.recipe_id = ? AND m.date >= date('now') GROUP BY b.id ORDER BY MIN(m.date) LIMIT 3`
		)
		.all(recipe.id) as { id: number }[];
	return {
		recipe,
		...contextFor(recipe),
		summary: summarize(recipe, ctx, new Date().getMonth() + 1),
		usedIn: recipesUsingRecipe(recipe.id).map((r) => ({ id: r.id, name: r.name })),
		people: settings.people,
		slots: settings.slots,
		freezer: settings.freezer,
		disliked: settings.dislikedFoods,
		planned: upcoming.map((b) => mealsOfBatch(b.id)).filter((m) => m.length)
	};
}
