// In-process cache of foods and recipes (single-user app: data is small, everything is kept in memory).
import { makeContext, type AnalysisContext } from '#lib/analysis';
import { allFoodData, clearFoodCache } from './foods';
import { allRecipes, clearRecipeCache } from './recipes';
import { getSettings } from './settings';

let ctx: AnalysisContext | null = null;

export function invalidate() {
	ctx = null;
	clearFoodCache();
	clearRecipeCache();
}

export function getContext(): AnalysisContext {
	if (!ctx) ctx = makeContext(allFoodData(), allRecipes(), getSettings().dislikedFoods);
	return ctx;
}
