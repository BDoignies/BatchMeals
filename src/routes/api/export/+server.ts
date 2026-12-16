import { getContext } from '#lib/server/cache';
import { allFoodData } from '#lib/server/foods';
import { allRecipes } from '#lib/server/recipes';
import { recipeToText } from '#lib/textformat';
import { today } from '#lib/text';
import type { IngredientOption } from '#lib/types';

/** Export everything: JSON (complete backup, re-importable) or the plain-text format. */
export function GET({ url }) {
	const ctx = getContext();
	const format = url.searchParams.get('format') ?? 'json';
	const only = url.searchParams.get('id');
	const recipes = allRecipes().filter((r) => !only || r.id === Number(only));
	if (format === 'text') {
		const body = recipes
			.map((r) => recipeToText(r, (id) => ctx.foods.get(id), (id) => ctx.recipes.get(id)))
			.join('\n');
		return new Response(body, {
			headers: {
				'Content-Type': 'text/plain; charset=utf-8',
				'Content-Disposition': `attachment; filename="recettes-${today()}.txt"`
			}
		});
	}
	const opt = (o: IngredientOption) => ({
		...(o.recipeId ? { recipe: ctx.recipes.get(o.recipeId)?.name } : { food: o.foodId ? ctx.foods.get(o.foodId)?.name : o.name }),
		quantity: o.quantity,
		unit: o.unit,
		...(o.note ? { note: o.note } : {})
	});
	const data = {
		format: 'meals-export',
		version: 1,
		exportedAt: new Date().toISOString(),
		foods: only
			? []
			: allFoodData().map(({ id, nutrients, ciqualName, homemadeRecipeId, ...f }) => ({
					...f,
					...(homemadeRecipeId ? { homemadeRecipe: ctx.recipes.get(homemadeRecipeId)?.name } : {})
				})),
		recipes: recipes.map((r) => ({
			name: r.name,
			description: r.description,
			type: r.kind,
			servings: r.servings,
			activeMinutes: r.activeMinutes,
			passiveMinutes: r.passiveMinutes,
			equipment: r.equipment,
			tags: r.tags,
			fridgeDays: r.fridgeDays,
			freezerDays: r.freezerDays,
			sourceUrl: r.sourceUrl,
			notes: r.notes,
			steps: r.steps,
			ingredients: r.ingredients.map((l) => ({
				...(l.label ? { label: l.label } : {}),
				...(l.optional ? { optional: true } : {}),
				options: l.options.map(opt)
			}))
		}))
	};
	return new Response(JSON.stringify(data, null, 2), {
		headers: {
			'Content-Type': 'application/json; charset=utf-8',
			'Content-Disposition': `attachment; filename="recettes-${today()}.json"`
		}
	});
}
