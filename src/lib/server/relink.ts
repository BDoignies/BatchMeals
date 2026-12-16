import { matchFood } from '#lib/ingredient-parser';
import { recipeReaches, type AnalysisContext } from '#lib/analysis';
import { toGrams } from '#lib/units';
import type { IngredientOption } from '#lib/types';
import { getContext, invalidate } from './cache';
import { getDb } from './db';
import { getFood } from './foods';
import { getSettings, saveSettings } from './settings';
import { allRecipes, setIngredients } from './recipes';

/**
 * Link raw (unrecognised) ingredient names of all recipes to a food, when the matcher now resolves them to it
 * (after the food was created, renamed or given new aliases). Returns how many lines were linked.
 */
export function relinkToFood(foodId: number, extraNames: string[] = []): number {
	const foods = [...getContext().foods.values()].map((f) => ({ id: f.id, name: f.name, aliases: f.aliases }));
	const extra = new Set(extraNames.map((n) => n.trim().toLowerCase()));
	let linked = 0;
	for (const r of allRecipes()) {
		let changed = false;
		const lines = r.ingredients.map((l) => ({
			...l,
			options: l.options.map((o) => {
				if (o.foodId || o.recipeId || !o.name || o.name.startsWith('@')) return o;
				if (extra.has(o.name.trim().toLowerCase()) || matchFood(o.name, foods)?.id === foodId) {
					changed = true;
					linked++;
					return { ...o, foodId, name: null };
				}
				return o;
			})
		}));
		if (changed) setIngredients(r.id, lines);
	}
	return linked;
}

/**
 * Give every line that uses an ingredient with a homemade recipe ("Tonkatsu") the homemade version as an
 * alternative, so the plan can cook it: its ingredients go to the shopping list and its steps to cooking mode.
 * Limited to some recipes (new or imported ones) and/or one food (just linked). Returns the recipes changed.
 */
export function addHomemadeAlternatives(recipeIds: number[] | null, foodId?: number): number[] {
	const ctx = getContext();
	const links = new Map<number, number>();
	for (const f of ctx.foods.values()) if (f.homemadeRecipeId && (!foodId || f.id === foodId)) links.set(f.id, f.homemadeRecipeId);
	if (!links.size) return [];
	const only = recipeIds ? new Set(recipeIds) : null;
	const changedIds: number[] = [];
	for (const r of allRecipes()) {
		if (only && !only.has(r.id)) continue;
		let changed = false;
		const lines = r.ingredients.map((l) => {
			const add: IngredientOption[] = [];
			for (const o of l.options) {
				const homemade = o.foodId ? links.get(o.foodId) : undefined;
				if (!homemade || l.options.some((x) => x.recipeId === homemade) || add.some((x) => x.recipeId === homemade)) continue;
				// never make a recipe use itself (the homemade recipe, or one it relies on)
				if (recipeReaches(homemade, r.id, ctx)) continue;
				add.push(homemadeOption(o, homemade, ctx));
			}
			if (!add.length) return l;
			changed = true;
			const food = ctx.foods.get(l.options[0].foodId ?? -1);
			return { ...l, label: l.label ?? food?.name ?? null, options: [...l.options, ...add] };
		});
		if (changed) {
			setIngredients(r.id, lines);
			changedIds.push(r.id);
		}
	}
	return changedIds;
}

/** The homemade equivalent of a bought-ingredient option: pieces become portions, weights stay weights. */
function homemadeOption(o: IngredientOption, recipeId: number, ctx: AnalysisContext): IngredientOption {
	const food = o.foodId ? (ctx.foods.get(o.foodId) ?? null) : null;
	if (o.quantity === null || o.quantity === undefined) return { recipeId, quantity: 1, unit: 'portion', note: o.note ?? null };
	if (o.unit === 'pc' || o.unit === 'portion') return { recipeId, quantity: o.quantity, unit: 'portion', note: o.note ?? null };
	const g = toGrams(o.quantity, o.unit, food);
	if (g !== null) return { recipeId, quantity: Math.round(g), unit: 'g', note: o.note ?? null };
	return { recipeId, quantity: 1, unit: 'portion', note: o.note ?? null };
}

/**
 * Merge a food into another ("water" created by an import is really "Eau"): recipes, stock, shopping list and
 * disliked foods switch to `intoId`; the merged food's name and aliases become aliases of `intoId`, so future
 * imports match it; then it is deleted. Returns how many recipes changed and raw lines newly linked.
 */
export function mergeFood(fromId: number, intoId: number): { recipes: number; linked: number } {
	if (fromId === intoId) throw new Error('Choisissez un autre ingrédient');
	const from = getFood(fromId);
	const into = getFood(intoId);
	if (!from || !into) throw new Error('Ingrédient introuvable');
	const d = getDb();
	let recipes = 0;
	d.transaction(() => {
		for (const r of allRecipes()) {
			if (!r.ingredients.some((l) => l.options.some((o) => o.foodId === fromId))) continue;
			setIngredients(
				r.id,
				r.ingredients.map((l) => ({ ...l, options: l.options.map((o) => (o.foodId === fromId ? { ...o, foodId: intoId } : o)) }))
			);
			recipes++;
		}
		d.prepare('UPDATE inventory SET food_id = ? WHERE food_id = ?').run(intoId, fromId);
		d.prepare('UPDATE shopping SET food_id = ?, label = ? WHERE food_id = ?').run(intoId, into.name, fromId);
		const seen = new Set([into.name.toLowerCase()]);
		const aliases: string[] = [];
		for (const a of [...into.aliases, from.name, ...from.aliases].map((x) => x.trim()).filter(Boolean)) {
			if (seen.has(a.toLowerCase())) continue;
			seen.add(a.toLowerCase());
			aliases.push(a);
		}
		d.prepare('UPDATE foods SET aliases = ? WHERE id = ?').run(JSON.stringify(aliases), intoId);
		if (!into.homemadeRecipeId && from.homemadeRecipeId) d.prepare('UPDATE foods SET recipe_id = ? WHERE id = ?').run(from.homemadeRecipeId, intoId);
		d.prepare('DELETE FROM foods WHERE id = ?').run(fromId);
	})();
	const disliked = getSettings().dislikedFoods;
	if (disliked.includes(fromId)) saveSettings({ dislikedFoods: [...new Set(disliked.map((x) => (x === fromId ? intoId : x)))] });
	invalidate();
	return { recipes, linked: relinkToFood(intoId) };
}

/** Make a raw ingredient name of the recipes ("eau tiède") another name of a food, and link those lines to it. */
export function addAliasAndLink(foodId: number, name: string): number {
	const food = getFood(foodId);
	const n = name.trim();
	if (!food || !n) throw new Error('Ingrédient introuvable');
	if (food.name.toLowerCase() !== n.toLowerCase() && !food.aliases.some((a) => a.toLowerCase() === n.toLowerCase()))
		getDb().prepare('UPDATE foods SET aliases = ? WHERE id = ?').run(JSON.stringify([...food.aliases, n]), foodId);
	invalidate();
	return relinkToFood(foodId, [n]);
}
