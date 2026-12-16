// Cooking sessions: everything planned to be cooked on the same day (one or several batches).
import { getDb } from './db';
import { getContext } from './cache';
import { batchNeeds, mealsOfBatch, pendingBatches, setCooked } from './plan';
import { planDeduction, stockByFood } from './inventory';
import { cookPlan, schedule, timeline } from '#lib/cooking';
import { variantLabel } from '#lib/analysis';
import { describeQuantity } from '#lib/units';
import type { Batch, FoodData, Recipe } from '#lib/types';

export interface SessionBatch {
	id: number;
	recipeId: number;
	recipeName: string;
	variantLabel: string;
	portions: number;
	cooked: boolean;
	meals: { date: string; slot: string; people: number }[];
}

export interface SessionSummary {
	date: string;
	batches: SessionBatch[];
	/** Sub-recipes prepared on the way (e.g. "Tonkatsu" for "Katsudon"). */
	subRecipes: string[];
	activeMinutes: number;
	totalMinutes: number;
	meals: number;
	/** At least one batch feeds several meals. */
	isBatch: boolean;
	done: boolean;
}

function toSessionBatch(b: Batch): SessionBatch | null {
	const ctx = getContext();
	const recipe = ctx.recipes.get(b.recipeId);
	if (!recipe) return null;
	return {
		id: b.id,
		recipeId: b.recipeId,
		recipeName: recipe.name,
		variantLabel: variantLabel(recipe, b.variant, ctx),
		portions: b.portions,
		cooked: b.cooked,
		meals: mealsOfBatch(b.id).map((m) => ({ date: m.date, slot: m.slot, people: m.people }))
	};
}

function summarizeSession(date: string, batches: Batch[]): SessionSummary {
	const ctx = getContext();
	const todo = batches.filter((b) => !b.cooked && ctx.recipes.has(b.recipeId));
	const sections = cookPlan(
		todo.map((b) => ({ recipe: ctx.recipes.get(b.recipeId)!, variant: b.variant, portions: b.portions, batchId: b.id })),
		ctx
	);
	const sched = schedule(sections);
	const timed = sections.length ? timeline(sched.order) : null;
	const list = batches.map(toSessionBatch).filter((x): x is SessionBatch => !!x);
	return {
		date,
		batches: list,
		subRecipes: sections.filter((s) => s.isSub).map((s) => s.name),
		activeMinutes: sched.activeMinutes,
		// elapsed time with the steps interleaved (oven and simmering while preparing the rest)
		totalMinutes: timed ? timed.totalMinutes : 0,
		meals: list.reduce((s, b) => s + b.meals.length, 0),
		isBatch: list.some((b) => b.meals.length > 1),
		done: todo.length === 0
	};
}

/** Upcoming sessions: batches still to cook, grouped by cooking day. */
export function upcomingSessions(limit = 8): SessionSummary[] {
	const byDate = new Map<string, Batch[]>();
	for (const b of pendingBatches()) (byDate.get(b.cookDate) ?? byDate.set(b.cookDate, []).get(b.cookDate)!).push(b);
	return [...byDate.entries()]
		.sort((a, b) => a[0].localeCompare(b[0]))
		.slice(0, limit)
		.map(([date, list]) => summarizeSession(date, list));
}

interface BatchRow {
	id: number;
	recipe_id: number;
	variant: string;
	portions: number;
	cook_date: string;
	cooked: number;
	note: string | null;
}

function batchesOn(date: string): Batch[] {
	return (getDb().prepare('SELECT * FROM batches WHERE cook_date = ? ORDER BY id').all(date) as BatchRow[]).map((r) => ({
		id: r.id,
		recipeId: r.recipe_id,
		variant: JSON.parse(r.variant),
		portions: r.portions,
		cookDate: r.cook_date,
		cooked: !!r.cooked,
		note: r.note
	}));
}

export interface SessionNeed {
	foodId: number;
	name: string;
	category: string;
	grams: number;
	/** Stock still good on the session day. */
	stockGrams: number;
	/** Stock that will have expired by then. */
	expiredGrams: number;
	main: string;
	hint: string | null;
}

/** Everything the session page needs: batches, foods/recipes to compute cooking sections, ingredients check. */
export function sessionDetail(date: string) {
	const ctx = getContext();
	const batches = batchesOn(date);
	const summary = summarizeSession(date, batches);
	const todo = batches.filter((b) => !b.cooked && ctx.recipes.has(b.recipeId));

	// merged needs of what is left to cook
	const needs = new Map<number, number>();
	for (const b of todo) for (const [f, g] of batchNeeds(b)) needs.set(f, (needs.get(f) ?? 0) + g);
	const stock = stockByFood();
	const needList: SessionNeed[] = [...needs]
		.map(([foodId, grams]) => {
			const food = ctx.foods.get(foodId);
			const q = describeQuantity(grams, 'g', food ?? null);
			return {
				foodId,
				name: food?.name ?? '?',
				category: food?.category ?? 'autres',
				grams,
				stockGrams: (stock.get(foodId) ?? []).reduce((s, e) => s + (!e.expiresOn || e.expiresOn >= date ? e.grams : 0), 0),
				expiredGrams: (stock.get(foodId) ?? []).reduce((s, e) => s + (e.expiresOn && e.expiresOn < date ? e.grams : 0), 0),
				main: q.main,
				hint: q.hint
			};
		})
		.sort((a, b) => a.category.localeCompare(b.category) || a.name.localeCompare(b.name));

	// recipes and foods for the browser (dishes, their sub-recipes, all options)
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
	for (const b of batches) {
		const r = ctx.recipes.get(b.recipeId);
		if (r) walk(r, 0);
	}
	return {
		summary,
		batches: batches.map((b) => ({ id: b.id, recipeId: b.recipeId, variant: b.variant, portions: b.portions, cooked: b.cooked })),
		needs: needList,
		deduction: planDeduction(needs),
		recipes: [...recipes.values()],
		foods: [...foods.values()]
	};
}

/** Mark every batch of the day as cooked, optionally taking the ingredients out of the stock. */
export function completeSession(date: string, deductStock: boolean): number {
	const todo = batchesOn(date).filter((b) => !b.cooked);
	getDb().transaction(() => {
		for (const b of todo) setCooked(b.id, true, deductStock);
	})();
	return todo.length;
}
