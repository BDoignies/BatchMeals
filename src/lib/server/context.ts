import { getContext } from './cache';
import type { FoodData, Recipe } from '#lib/types';

/** The recipe plus everything needed to compute it in the browser (sub-recipes and foods, all variants). */
export function contextFor(recipe: Recipe) {
	const ctx = getContext();
	const recipes = new Map<number, Recipe>();
	const foods = new Map<number, FoodData>();
	const walk = (r: Recipe, depth: number) => {
		if (recipes.has(r.id) || depth > 6) return;
		recipes.set(r.id, r);
		for (const l of r.ingredients)
			for (const o of l.options) {
				if (o.foodId && ctx.foods.has(o.foodId)) foods.set(o.foodId, ctx.foods.get(o.foodId)!);
				if (o.recipeId && ctx.recipes.has(o.recipeId)) walk(ctx.recipes.get(o.recipeId)!, depth + 1);
			}
	};
	walk(recipe, 0);
	return { foods: [...foods.values()], recipes: [...recipes.values()] };
}
