// Recipe analysis shared by server and client: flattening sub-recipes into base foods,
// nutrition, diet, easiness, seasonality and dynamic tags.
import type { Diet, FoodData, IngredientLine, IngredientOption, Nutrients, Recipe, SubChoices, Variant } from './types';
import { DIET_RANK, NUTRIENTS } from './constants';
import { toGrams } from './units';

export interface AnalysisContext {
	foods: Map<number, FoodData>;
	recipes: Map<number, Recipe>;
	/** Foods to avoid: sub-recipes are used in their variant without them when they have one. */
	disliked?: Set<number>;
	/** Variants chosen for sub-recipes (of the dish being analysed), by sub-recipe id. */
	subChoices?: Map<number, Variant>;
}

/** The context for a dish whose sub-recipes are made with the given variants. */
export function withSubChoices(ctx: AnalysisContext, choices: SubChoices | null | undefined): AnalysisContext {
	const entries = choices ? Object.entries(choices) : [];
	if (!entries.length) return ctx.subChoices?.size ? { ...ctx, subChoices: undefined } : ctx;
	return { ...ctx, subChoices: new Map(entries.map(([k, v]) => [Number(k), v])) };
}

export function makeContext(foods: FoodData[], recipes: Recipe[], disliked: number[] = []): AnalysisContext {
	return {
		foods: new Map(foods.map((f) => [f.id, f])),
		recipes: new Map(recipes.map((r) => [r.id, r])),
		disliked: new Set(disliked)
	};
}

/** Variant a sub-recipe is made with (see preferredVariant). */
export function subVariant(sub: Recipe, ctx: AnalysisContext, depth = 0): Variant | null {
	if (depth > 5) return null;
	const chosen = ctx.subChoices?.get(sub.id);
	if (chosen) return normalizeVariant(sub, chosen);
	return preferredVariant(sub, ctx.disliked ?? [], ctx, depth);
}

export function defaultVariant(recipe: Pick<Recipe, 'ingredients'>): Variant {
	return recipe.ingredients.map((l) => (l.optional ? -1 : 0));
}

/** Make a stored variant valid for the current version of the recipe. */
export function normalizeVariant(recipe: Pick<Recipe, 'ingredients'>, v: Variant | null | undefined): Variant {
	return recipe.ingredients.map((l, i) => {
		const c = v?.[i];
		if (c === undefined || c === null) return l.optional ? -1 : 0;
		if (c < 0) return l.optional ? -1 : 0;
		return Math.min(c, l.options.length - 1);
	});
}

export interface FlatResult {
	/** Grams of each base food for the requested portions. */
	grams: Map<number, number>;
	/** Ingredients whose weight is unknown (no food link, no piece weight…). */
	unknown: string[];
	/** Active minutes of the sub-recipes involved (once each). */
	subActiveMinutes: number;
	subRecipes: Set<number>;
}

/** Total weight in grams of one portion of a recipe (default variant). */
export function portionWeight(recipeId: number, ctx: AnalysisContext, depth = 0): number | null {
	const r = ctx.recipes.get(recipeId);
	if (!r || depth > 5) return null;
	const flat = flatten(r, defaultVariant(r), r.servings, ctx, depth + 1);
	let total = 0;
	for (const g of flat.grams.values()) total += g;
	return total > 0 ? total / r.servings : null;
}

/** Portions of a sub-recipe needed by an option (quantity in portions, pieces or a weight), or null if unknown. */
export function subRecipePortions(o: IngredientOption, scale: number, ctx: AnalysisContext, depth = 0): number | null {
	if (!o.recipeId) return null;
	if (o.unit === 'portion' || o.unit === 'pc') return (o.quantity ?? 1) * scale;
	const g = toGrams(o.quantity, o.unit, null);
	const pw = portionWeight(o.recipeId, ctx, depth + 1);
	return g !== null && pw ? (g * scale) / pw : null;
}

/**
 * Flatten a recipe into base-food grams for the given number of portions.
 * Sub-recipes are expanded recursively (with their default variant).
 */
export function flatten(
	recipe: Recipe,
	variant: Variant | null,
	portions: number,
	ctx: AnalysisContext,
	depth = 0,
	acc?: FlatResult
): FlatResult {
	const out: FlatResult = acc ?? { grams: new Map(), unknown: [], subActiveMinutes: 0, subRecipes: new Set() };
	if (depth > 5) return out;
	const v = normalizeVariant(recipe, variant);
	const scale = portions / (recipe.servings || 1);
	recipe.ingredients.forEach((line, i) => {
		const choice = v[i];
		if (choice < 0) return;
		const o = line.options[choice];
		if (!o) return;
		if (o.recipeId) {
			const sub = ctx.recipes.get(o.recipeId);
			if (!sub) {
				out.unknown.push(o.name ?? 'sous-recette inconnue');
				return;
			}
			const subPortions = subRecipePortions(o, scale, ctx, depth);
			if (subPortions === null) {
				out.unknown.push(sub.name);
				return;
			}
			if (!out.subRecipes.has(sub.id)) {
				out.subRecipes.add(sub.id);
				out.subActiveMinutes += sub.activeMinutes;
			}
			flatten(sub, subVariant(sub, ctx, depth + 1), subPortions, ctx, depth + 1, out);
			return;
		}
		if (o.quantity === null || o.quantity === undefined) return; // "to taste": ignored
		const food = o.foodId ? ctx.foods.get(o.foodId) : undefined;
		if (!food) {
			out.unknown.push(o.name ?? '?');
			return;
		}
		const g = toGrams(o.quantity, o.unit, food);
		if (g === null) {
			out.unknown.push(food.name);
			return;
		}
		out.grams.set(food.id, (out.grams.get(food.id) ?? 0) + g * scale);
	});
	return out;
}

export interface NutritionResult {
	/** Totals for the requested portions. */
	total: Nutrients;
	/** Per portion. */
	perPortion: Nutrients;
	/** Weight of one portion (raw ingredients), grams. */
	portionGrams: number;
	/** Share (0-1) of the ingredient weight that has nutrition data. */
	coverage: number;
	missing: string[];
}

export function nutritionOfFlat(flat: FlatResult, portions: number, ctx: AnalysisContext): NutritionResult {
	const total: Nutrients = {};
	for (const n of NUTRIENTS) total[n.key] = null;
	let weight = 0;
	let covered = 0;
	const missing = [...flat.unknown];
	for (const [foodId, grams] of flat.grams) {
		weight += grams;
		const f = ctx.foods.get(foodId);
		const nut = f?.nutrients;
		if (!nut) {
			if (grams > 2) missing.push(f?.name ?? '?');
			continue;
		}
		covered += grams;
		for (const n of NUTRIENTS) {
			const v = nut[n.key];
			if (v === null || v === undefined) continue;
			total[n.key] = (total[n.key] ?? 0) + (v * grams) / 100;
		}
	}
	const perPortion: Nutrients = {};
	for (const n of NUTRIENTS) perPortion[n.key] = total[n.key] === null ? null : total[n.key]! / portions;
	return {
		total,
		perPortion,
		portionGrams: weight / portions,
		coverage: weight ? covered / weight : 0,
		missing: [...new Set(missing)]
	};
}

export function recipeNutrition(recipe: Recipe, variant: Variant | null, portions: number, ctx: AnalysisContext): NutritionResult {
	return nutritionOfFlat(flatten(recipe, variant, portions, ctx), portions, ctx);
}

// ---------- Diet ----------

function optionDiet(o: IngredientLine['options'][number], ctx: AnalysisContext, mode: 'min' | 'default', depth: number): Diet {
	if (o.recipeId) {
		const sub = ctx.recipes.get(o.recipeId);
		if (!sub || depth > 5) return 'vegan';
		return mode === 'min' ? recipeDiets(sub, ctx, depth + 1).min : recipeDiet(sub, subVariant(sub, ctx, depth + 1), ctx, depth + 1);
	}
	const f = o.foodId ? ctx.foods.get(o.foodId) : undefined;
	return f?.diet ?? 'vegan';
}

function maxDiet(a: Diet, b: Diet): Diet {
	return DIET_RANK[a] >= DIET_RANK[b] ? a : b;
}

/** Diet of a recipe for a given variant. */
export function recipeDiet(recipe: Recipe, variant: Variant | null, ctx: AnalysisContext, depth = 0): Diet {
	const v = normalizeVariant(recipe, variant);
	let d: Diet = 'vegan';
	recipe.ingredients.forEach((line, i) => {
		if (v[i] < 0) return;
		d = maxDiet(d, optionDiet(line.options[v[i]], ctx, 'default', depth));
	});
	return d;
}

/** Most restrictive diet reachable by choosing options, and the default one. */
export function recipeDiets(recipe: Recipe, ctx: AnalysisContext, depth = 0): { min: Diet; default: Diet } {
	let min: Diet = 'vegan';
	for (const line of recipe.ingredients) {
		if (line.optional) continue;
		let best: Diet = 'meat';
		for (const o of line.options) {
			const d = optionDiet(o, ctx, 'min', depth);
			if (DIET_RANK[d] < DIET_RANK[best]) best = d;
		}
		min = maxDiet(min, best);
	}
	return { min, default: recipeDiet(recipe, null, ctx, depth) };
}

export function dietAllowed(diet: Diet, wanted: 'any' | 'pescetarian' | 'vegetarian' | 'vegan'): boolean {
	if (wanted === 'any') return true;
	if (wanted === 'pescetarian') return DIET_RANK[diet] <= DIET_RANK.fish;
	if (wanted === 'vegetarian') return DIET_RANK[diet] <= DIET_RANK.vegetarian;
	return diet === 'vegan';
}

// ---------- Easiness & time ----------

/** 1 (long) – 5 (very easy), from hands-on time only (oven/simmering time does not count). */
export function easinessScore(activeMinutes: number): number {
	if (activeMinutes <= 10) return 5;
	if (activeMinutes <= 20) return 4;
	if (activeMinutes <= 35) return 3;
	if (activeMinutes <= 60) return 2;
	return 1;
}

export const EASINESS_LABELS = ['', 'Long', 'Assez long', 'Moyen', 'Facile', 'Très facile'];

/** Hands-on minutes to cook `portions` portions, including sub-recipes. Scaling a batch costs less than linear. */
export function activeMinutesFor(recipe: Recipe, portions: number, ctx: AnalysisContext): number {
	const subs = new Set<number>();
	let sub = 0;
	const walk = (r: Recipe, depth: number) => {
		if (depth > 5) return;
		for (const line of r.ingredients)
			for (const o of line.options.slice(0, 1))
				if (o.recipeId && !subs.has(o.recipeId)) {
					const s = ctx.recipes.get(o.recipeId);
					if (s) {
						subs.add(s.id);
						sub += s.activeMinutes;
						walk(s, depth + 1);
					}
				}
	};
	walk(recipe, 0);
	const base = recipe.activeMinutes + sub;
	const factor = Math.max(1, portions / (recipe.servings || 1));
	return Math.round(base * (1 + 0.25 * (factor - 1)));
}

// ---------- Season ----------

export function inSeason(season: number[] | null | undefined, month: number): boolean {
	return !season || season.length === 0 || season.includes(month);
}

export interface SeasonInfo {
	seasonal: string[];
	offSeason: string[];
	/** Share (by weight) of seasonal produce that is out of season. */
	offSeasonShare: number;
}

export function seasonOfFlat(flat: FlatResult, month: number, ctx: AnalysisContext): SeasonInfo {
	const seasonal: string[] = [];
	const offSeason: string[] = [];
	let total = 0;
	let off = 0;
	for (const [id, g] of flat.grams) {
		const f = ctx.foods.get(id);
		if (!f?.season?.length) continue;
		total += g;
		if (f.season.includes(month)) seasonal.push(f.name);
		else {
			offSeason.push(f.name);
			off += g;
		}
	}
	return { seasonal, offSeason, offSeasonShare: total ? off / total : 0 };
}

// ---------- Summary used by lists ----------

export interface RecipeSummary {
	id: number;
	name: string;
	kind: Recipe['kind'];
	servings: number;
	activeMinutes: number;
	totalActiveMinutes: number;
	passiveMinutes: number;
	ingredientCount: number;
	easiness: number;
	diet: Diet;
	minDiet: Diet;
	kcal: number | null;
	protein: number | null;
	equipment: string[];
	tags: string[];
	dynamicTags: string[];
	offSeason: string[];
	seasonal: string[];
	fridgeDays: number | null;
	freezerDays: number | null;
	favorite: boolean;
	photo: string | null;
	foodIds: number[];
}

export function summarize(recipe: Recipe, ctx: AnalysisContext, month: number): RecipeSummary {
	const flat = flatten(recipe, null, recipe.servings, ctx);
	const nut = nutritionOfFlat(flat, recipe.servings, ctx);
	const season = seasonOfFlat(flat, month, ctx);
	const diets = recipeDiets(recipe, ctx);
	const totalActive = recipe.activeMinutes + flat.subActiveMinutes;
	const dynamicTags: string[] = [];
	if (season.seasonal.length && !season.offSeason.length) dynamicTags.push('de saison');
	if (season.offSeason.length) dynamicTags.push('hors saison');
	if (totalActive <= 15) dynamicTags.push('rapide');
	if ((recipe.fridgeDays ?? 0) >= 3 || recipe.freezerDays) dynamicTags.push('batch cooking');
	if (recipe.freezerDays) dynamicTags.push('se congèle');
	if (diets.min !== diets.default) dynamicTags.push(diets.min === 'vegan' ? 'version vegan' : diets.min === 'vegetarian' ? 'version végé' : 'variantes');
	const p = nut.perPortion.protein;
	if (p !== null && p >= 25) dynamicTags.push('riche en protéines');
	const fiber = nut.perPortion.fiber;
	if (fiber !== null && fiber >= 8) dynamicTags.push('riche en fibres');
	return {
		id: recipe.id,
		name: recipe.name,
		photo: recipe.photo ?? null,
		kind: recipe.kind,
		servings: recipe.servings,
		activeMinutes: recipe.activeMinutes,
		totalActiveMinutes: totalActive,
		passiveMinutes: recipe.passiveMinutes,
		ingredientCount: recipe.ingredients.filter((l) => !l.optional).length,
		easiness: easinessScore(totalActive),
		diet: diets.default,
		minDiet: diets.min,
		kcal: nut.perPortion.energy_kcal,
		protein: p,
		equipment: recipe.equipment,
		tags: recipe.tags,
		dynamicTags,
		offSeason: season.offSeason,
		seasonal: season.seasonal,
		fridgeDays: recipe.fridgeDays,
		freezerDays: recipe.freezerDays,
		favorite: recipe.favorite,
		foodIds: [...flat.grams.keys()]
	};
}

/**
 * All variants of a recipe (cartesian product of "choose one" lines), capped.
 * `allow` filters options (e.g. disliked ingredients): a mandatory line without any allowed option means no variant.
 */
export function enumerateVariants(recipe: Recipe, limit = 12, allow?: (o: IngredientOption) => boolean): Variant[] {
	let variants: Variant[] = [[]];
	for (const line of recipe.ingredients) {
		const choices = line.optional ? [-1] : line.options.map((o, i) => (!allow || allow(o) ? i : -2)).filter((i) => i >= 0);
		if (!choices.length) return [];
		const next: Variant[] = [];
		for (const v of variants) for (const c of choices) next.push([...v, c]);
		variants = next.slice(0, limit);
	}
	return variants;
}

// ---------- Ingredients to avoid ----------

/** Foods an option brings, sub-recipes included (with their default variant); "to taste" ingredients too. */
export function optionFoodIds(o: IngredientOption, ctx: AnalysisContext, depth = 0, out = new Set<number>()): Set<number> {
	if (o.foodId) out.add(o.foodId);
	if (o.recipeId && depth < 6) {
		const sub = ctx.recipes.get(o.recipeId);
		if (sub) variantFoodIds(sub, subVariant(sub, ctx, depth + 1), ctx, depth + 1, out);
	}
	return out;
}

export function variantFoodIds(recipe: Recipe, variant: Variant | null, ctx: AnalysisContext, depth = 0, out = new Set<number>()): Set<number> {
	const v = normalizeVariant(recipe, variant);
	recipe.ingredients.forEach((line, i) => {
		if (v[i] >= 0 && line.options[v[i]]) optionFoodIds(line.options[v[i]], ctx, depth, out);
	});
	return out;
}

/** Names of the disliked foods a variant contains. */
export function dislikedIn(recipe: Recipe, variant: Variant | null, disliked: Set<number> | number[], ctx: AnalysisContext): string[] {
	const set = disliked instanceof Set ? disliked : new Set(disliked);
	if (!set.size) return [];
	return [...variantFoodIds(recipe, variant, ctx)].filter((id) => set.has(id)).map((id) => ctx.foods.get(id)?.name ?? '?');
}

/** Option filter for enumerateVariants that rejects options bringing a disliked food. */
export function allowWithout(disliked: Set<number> | number[], ctx: AnalysisContext, depth = 0): ((o: IngredientOption) => boolean) | undefined {
	const set = disliked instanceof Set ? disliked : new Set(disliked);
	if (!set.size) return undefined;
	return (o) => ![...optionFoodIds(o, ctx, depth)].some((id) => set.has(id));
}

/**
 * Variant to start from: the default one, with the homemade version of ingredients that have one (linked on the
 * ingredient), and alternatives (or without the optional line) that avoid disliked foods when possible.
 */
export function preferredVariant(recipe: Recipe, disliked: Set<number> | number[], ctx: AnalysisContext, depth = 0): Variant {
	const allow = allowWithout(disliked, ctx, depth + 1);
	const v = defaultVariant(recipe);
	return recipe.ingredients.map((line, i) => {
		let c = v[i];
		if (c < 0) return c;
		const homemade = ctx.foods.get(line.options[c]?.foodId ?? -1)?.homemadeRecipeId;
		if (homemade) {
			const h = line.options.findIndex((o) => o.recipeId === homemade);
			if (h >= 0 && (!allow || allow(line.options[h]))) c = h;
		}
		if (!allow || allow(line.options[c])) return c;
		const alt = line.options.findIndex(allow);
		if (alt >= 0) return alt;
		return line.optional ? -1 : c;
	});
}

/** Whether `recipeId` is used, directly or through sub-recipes, by `fromId` (or is it). */
export function recipeReaches(fromId: number, recipeId: number, ctx: AnalysisContext, depth = 0): boolean {
	if (fromId === recipeId) return true;
	const r = ctx.recipes.get(fromId);
	if (!r || depth > 8) return false;
	return r.ingredients.some((l) => l.options.some((o) => o.recipeId && recipeReaches(o.recipeId, recipeId, ctx, depth + 1)));
}

/** Short description of the chosen alternatives and optional extras, e.g. "Tofu, + Coriandre". */
export function variantLabel(recipe: Recipe, variant: Variant | null, ctx: AnalysisContext): string {
	const v = normalizeVariant(recipe, variant);
	const parts: string[] = [];
	recipe.ingredients.forEach((line, i) => {
		const c = v[i];
		if (c < 0) return;
		const name = optionLabel(line, c, ctx);
		if (line.options.length > 1) parts.push(name);
		else if (line.optional) parts.push('+ ' + name);
	});
	return parts.filter(Boolean).join(', ');
}

/** Homemade/bought pair on one line: the food option and the recipe that makes it. */
function homemadePair(line: IngredientLine, ctx: AnalysisContext): { food: number; recipe: number } | null {
	for (const o of line.options) {
		const f = o.foodId ? ctx.foods.get(o.foodId) : undefined;
		if (f?.homemadeRecipeId && line.options.some((x) => x.recipeId === f.homemadeRecipeId)) return { food: f.id, recipe: f.homemadeRecipeId };
	}
	return null;
}

/** Display name of an option of a line; "fait maison" / "acheté" when the line offers both versions. */
export function optionLabel(line: IngredientLine, index: number, ctx: AnalysisContext): string {
	const o = line.options[index];
	if (!o) return '';
	const base = o.recipeId ? (ctx.recipes.get(o.recipeId)?.name ?? o.name ?? '?') : o.foodId ? (ctx.foods.get(o.foodId)?.name ?? '?') : (o.name ?? '?');
	const pair = homemadePair(line, ctx);
	if (pair && o.recipeId === pair.recipe) return `${base} (fait maison)`;
	if (pair && o.foodId === pair.food) return `${base} (acheté)`;
	return base;
}

// ---------- Choices inside sub-recipes ----------

/**
 * Sub-recipes used directly by a variant (depth 1) that offer alternatives, with the variant they are made
 * with: the recipe page shows their choices next to the dish's own.
 */
export function subRecipesWithChoices(recipe: Recipe, variant: Variant | null, ctx: AnalysisContext): { line: number; recipe: Recipe; variant: Variant }[] {
	const out: { line: number; recipe: Recipe; variant: Variant }[] = [];
	const v = normalizeVariant(recipe, variant);
	recipe.ingredients.forEach((line, i) => {
		const o = v[i] >= 0 ? line.options[v[i]] : undefined;
		const sub = o?.recipeId ? ctx.recipes.get(o.recipeId) : undefined;
		if (!sub || out.some((x) => x.recipe.id === sub.id)) return;
		if (sub.ingredients.some((l) => l.options.length > 1)) out.push({ line: i, recipe: sub, variant: normalizeVariant(sub, subVariant(sub, ctx, 1)) });
	});
	return out;
}
