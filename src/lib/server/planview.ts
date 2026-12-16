import { getContext } from './cache';
import { batchesByIds, mealsBetween } from './plan';
import { flatten, nutritionOfFlat, seasonOfFlat, activeMinutesFor } from '#lib/analysis';
import { monthOf } from '#lib/text';
import type { Meal, Slot, Variant } from '#lib/types';

export interface MealView extends Meal {
	recipeId: number | null;
	recipeName: string | null;
	variantLabel: string;
	batch: {
		id: number;
		portions: number;
		cookDate: string;
		cooked: boolean;
		mealsCount: number;
		variant: Variant;
		activeMinutes: number;
		keepsDays: number | null;
	} | null;
	kcal: number | null;
	protein: number | null;
	offSeason: string[];
}

/** Meals between two dates, with recipe, batch and nutrition information for display. */
export function planView(from: string, to: string): MealView[] {
	const ctx = getContext();
	const meals = mealsBetween(from, to);
	const batches = new Map(batchesByIds([...new Set(meals.map((m) => m.batchId).filter((x): x is number => !!x))]).map((b) => [b.id, b]));
	const counts = new Map<number, number>();
	for (const m of meals) if (m.batchId) counts.set(m.batchId, (counts.get(m.batchId) ?? 0) + 1);
	return meals.map((m) => {
		const b = m.batchId ? batches.get(m.batchId) : undefined;
		const recipe = b ? ctx.recipes.get(b.recipeId) : undefined;
		let kcal: number | null = null;
		let protein: number | null = null;
		let offSeason: string[] = [];
		let variantLabel = '';
		if (b && recipe) {
			const flat = flatten(recipe, b.variant, 1, ctx);
			const n = nutritionOfFlat(flat, 1, ctx);
			kcal = n.perPortion.energy_kcal;
			protein = n.perPortion.protein;
			offSeason = seasonOfFlat(flat, monthOf(b.cookDate), ctx).offSeason;
			variantLabel = recipe.ingredients
				.map((l, i) => (l.options.length > 1 && b.variant[i] >= 0 ? l.options[b.variant[i]] : null))
				.filter(Boolean)
				.map((o) => (o!.recipeId ? ctx.recipes.get(o!.recipeId)?.name : ctx.foods.get(o!.foodId ?? -1)?.name) ?? o!.name)
				.join(', ');
		}
		return {
			...m,
			recipeId: recipe?.id ?? null,
			recipeName: recipe?.name ?? null,
			variantLabel,
			batch: b
				? {
						id: b.id,
						portions: b.portions,
						cookDate: b.cookDate,
						cooked: b.cooked,
						mealsCount: counts.get(b.id) ?? 1,
						variant: b.variant,
						activeMinutes: recipe ? activeMinutesFor(recipe, b.portions, ctx) : 0,
						keepsDays: recipe?.fridgeDays ?? null
					}
				: null,
			kcal,
			protein,
			offSeason
		};
	});
}

export type { Slot };
