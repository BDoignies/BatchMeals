import { getContext } from '#lib/server/cache';
import { recipesUsingFood, unlinkedIngredients } from '#lib/server/recipes';

export function load() {
	const ctx = getContext();
	return {
		foods: [...ctx.foods.values()].map((f) => ({
			id: f.id,
			name: f.name,
			aliases: f.aliases,
			category: f.category,
			diet: f.diet,
			ciqualName: f.ciqualName,
			hasNutrition: !!f.nutrients,
			kcal: f.nutrients?.energy_kcal ?? null,
			season: f.season,
			needsReview: f.needsReview,
			uses: recipesUsingFood(f.id).length
		})),
		unlinked: unlinkedIngredients()
	};
}
