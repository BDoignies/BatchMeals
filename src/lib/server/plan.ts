import { getDb } from './db';
import { getContext } from './cache';
import { deduct } from './inventory';
import type { Batch, Meal, Slot, Variant } from '#lib/types';
import { flatten, normalizeVariant, preferredVariant } from '#lib/analysis';
import { getSettings } from './settings';
import { daysBetween, today } from '#lib/text';
import type { Demand } from '#lib/freshness';

interface BatchRow {
	id: number;
	recipe_id: number;
	variant: string;
	portions: number;
	cook_date: string;
	cooked: number;
	note: string | null;
}

function toBatch(r: BatchRow): Batch {
	return {
		id: r.id,
		recipeId: r.recipe_id,
		variant: JSON.parse(r.variant),
		portions: r.portions,
		cookDate: r.cook_date,
		cooked: !!r.cooked,
		note: r.note
	};
}

interface MealRow {
	id: number;
	date: string;
	slot: string;
	batch_id: number | null;
	people: number;
	note: string | null;
}

function toMeal(r: MealRow): Meal {
	return { id: r.id, date: r.date, slot: r.slot as Slot, batchId: r.batch_id, people: r.people, note: r.note };
}

export function getBatch(id: number): Batch | undefined {
	const r = getDb().prepare('SELECT * FROM batches WHERE id = ?').get(id) as BatchRow | undefined;
	return r ? toBatch(r) : undefined;
}

export function mealsBetween(from: string, to: string): Meal[] {
	return (getDb().prepare('SELECT * FROM meals WHERE date >= ? AND date <= ? ORDER BY date, slot DESC').all(from, to) as MealRow[]).map(toMeal);
}

export function batchesByIds(ids: number[]): Batch[] {
	if (!ids.length) return [];
	return (getDb().prepare(`SELECT * FROM batches WHERE id IN (${ids.map(() => '?').join(',')})`).all(...ids) as BatchRow[]).map(toBatch);
}

export function mealsOfBatch(batchId: number): Meal[] {
	return (getDb().prepare('SELECT * FROM meals WHERE batch_id = ? ORDER BY date, slot DESC').all(batchId) as MealRow[]).map(toMeal);
}

/** Batches not cooked yet that still have meals from today on. */
export function pendingBatches(from = today()): Batch[] {
	return (
		getDb()
			.prepare(
				`SELECT DISTINCT b.* FROM batches b JOIN meals m ON m.batch_id = b.id
				 WHERE b.cooked = 0 AND m.date >= ? ORDER BY b.cook_date`
			)
			.all(from) as BatchRow[]
	).map(toBatch);
}

export interface NewBatch {
	recipeId: number;
	variant?: Variant | null;
	cookDate?: string;
	meals: { date: string; slot: Slot; people: number }[];
	/** Extra portions cooked beyond the planned meals (kept as leftovers). */
	extraPortions?: number;
	note?: string | null;
}

export function createBatch(b: NewBatch): number {
	const ctx = getContext();
	const recipe = ctx.recipes.get(b.recipeId);
	if (!recipe) throw new Error('Recette introuvable');
	if (!b.meals.length) throw new Error('Aucun repas');
	const sorted = [...b.meals].sort((x, y) => (x.date + (x.slot === 'lunch' ? 0 : 1)).localeCompare(y.date + (y.slot === 'lunch' ? 0 : 1)));
	const portions = sorted.reduce((s, m) => s + m.people, 0) + (b.extraPortions ?? 0);
	// no variant given (added by hand): the default one, without disliked ingredients when possible
	const variant = b.variant?.length ? normalizeVariant(recipe, b.variant) : preferredVariant(recipe, getSettings().dislikedFoods, ctx);
	const d = getDb();
	return d.transaction(() => {
		const res = d
			.prepare('INSERT INTO batches (recipe_id, variant, portions, cook_date, note) VALUES (?, ?, ?, ?, ?)')
			.run(b.recipeId, JSON.stringify(variant), portions, b.cookDate ?? sorted[0].date, b.note ?? null);
		const id = Number(res.lastInsertRowid);
		const ins = d.prepare('INSERT INTO meals (date, slot, batch_id, people) VALUES (?, ?, ?, ?)');
		for (const m of sorted) ins.run(m.date, m.slot, id, m.people);
		return id;
	})();
}

export function addNoteMeal(date: string, slot: Slot, note: string, people: number) {
	getDb().prepare('INSERT INTO meals (date, slot, batch_id, people, note) VALUES (?, ?, NULL, ?, ?)').run(date, slot, people, note);
}

/** Add a meal eaten from an existing batch (leftovers of a batch). */
export function addMealToBatch(batchId: number, date: string, slot: Slot, people: number, growBatch = true) {
	const d = getDb();
	d.transaction(() => {
		d.prepare('INSERT INTO meals (date, slot, batch_id, people) VALUES (?, ?, ?, ?)').run(date, slot, batchId, people);
		if (growBatch) d.prepare('UPDATE batches SET portions = portions + ? WHERE id = ?').run(people, batchId);
	})();
}

export function deleteMeal(id: number) {
	const d = getDb();
	const m = d.prepare('SELECT * FROM meals WHERE id = ?').get(id) as MealRow | undefined;
	if (!m) return;
	d.transaction(() => {
		d.prepare('DELETE FROM meals WHERE id = ?').run(id);
		if (m.batch_id) {
			const left = d.prepare('SELECT COUNT(*) AS n FROM meals WHERE batch_id = ?').get(m.batch_id) as { n: number };
			const batch = d.prepare('SELECT * FROM batches WHERE id = ?').get(m.batch_id) as BatchRow;
			if (left.n === 0 && !batch.cooked) d.prepare('DELETE FROM batches WHERE id = ?').run(m.batch_id);
			else if (!batch.cooked) d.prepare('UPDATE batches SET portions = MAX(0, portions - ?) WHERE id = ?').run(m.people, m.batch_id);
		}
	})();
}

export function moveMeal(id: number, date: string, slot: Slot) {
	getDb().prepare('UPDATE meals SET date = ?, slot = ? WHERE id = ?').run(date, slot, id);
	// keep cook date before the first meal
	const m = getDb().prepare('SELECT batch_id FROM meals WHERE id = ?').get(id) as { batch_id: number | null };
	if (m?.batch_id) {
		const first = getDb().prepare('SELECT MIN(date) AS d FROM meals WHERE batch_id = ?').get(m.batch_id) as { d: string };
		getDb().prepare('UPDATE batches SET cook_date = MIN(cook_date, ?) WHERE id = ? AND cooked = 0').run(first.d, m.batch_id);
	}
}

export function updateMealPeople(id: number, people: number) {
	const d = getDb();
	const m = d.prepare('SELECT * FROM meals WHERE id = ?').get(id) as MealRow | undefined;
	if (!m) return;
	d.transaction(() => {
		d.prepare('UPDATE meals SET people = ? WHERE id = ?').run(people, id);
		if (m.batch_id) d.prepare('UPDATE batches SET portions = MAX(0, portions + ?) WHERE id = ? AND cooked = 0').run(people - m.people, m.batch_id);
	})();
}

export function updateBatch(id: number, patch: { variant?: Variant; portions?: number; cookDate?: string; note?: string | null }) {
	const b = getBatch(id);
	if (!b) throw new Error('Préparation introuvable');
	const recipe = getContext().recipes.get(b.recipeId);
	getDb()
		.prepare('UPDATE batches SET variant = ?, portions = ?, cook_date = ?, note = ? WHERE id = ?')
		.run(
			JSON.stringify(recipe ? normalizeVariant(recipe, patch.variant ?? b.variant) : (patch.variant ?? b.variant)),
			patch.portions ?? b.portions,
			patch.cookDate ?? b.cookDate,
			patch.note !== undefined ? patch.note : b.note,
			id
		);
}

/** Grams of each base food needed by a batch. */
export function batchNeeds(b: Batch): Map<number, number> {
	const ctx = getContext();
	const r = ctx.recipes.get(b.recipeId);
	if (!r) return new Map();
	return flatten(r, b.variant, b.portions, ctx).grams;
}

export function setCooked(id: number, cooked: boolean, deductStock: boolean) {
	const b = getBatch(id);
	if (!b) throw new Error('Préparation introuvable');
	if (cooked && !b.cooked && deductStock) deduct(batchNeeds(b));
	getDb().prepare('UPDATE batches SET cooked = ? WHERE id = ?').run(cooked ? 1 : 0, id);
}

export function deleteBatch(id: number) {
	getDb().prepare('DELETE FROM batches WHERE id = ?').run(id);
}

/** Needs of each pending batch, dated by its cooking day (today at the earliest); `ref` is the batch id. */
export function pendingDemands(): { demands: Demand[]; unknown: string[]; unknownRefs: Map<string, Set<number>>; batches: Batch[] } {
	const ctx = getContext();
	const demands: Demand[] = [];
	const unknown: string[] = [];
	const unknownRefs = new Map<string, Set<number>>();
	const now = today();
	const batches = pendingBatches();
	for (const b of batches) {
		const r = ctx.recipes.get(b.recipeId);
		if (!r) continue;
		const flat = flatten(r, b.variant, b.portions, ctx);
		const date = b.cookDate < now ? now : b.cookDate;
		for (const [foodId, grams] of flat.grams) demands.push({ date, foodId, grams, ref: b.id });
		unknown.push(...flat.unknown);
		for (const name of flat.unknown) (unknownRefs.get(name) ?? unknownRefs.set(name, new Set()).get(name)!).add(b.id);
	}
	return { demands, unknown: [...new Set(unknown)], unknownRefs, batches };
}

/** Total needs of all pending batches. */
export function pendingNeeds(): { grams: Map<number, number>; unknown: string[] } {
	const ctx = getContext();
	const grams = new Map<number, number>();
	const unknown: string[] = [];
	for (const b of pendingBatches()) {
		const r = ctx.recipes.get(b.recipeId);
		if (!r) continue;
		const flat = flatten(r, b.variant, b.portions, ctx);
		for (const [k, v] of flat.grams) grams.set(k, (grams.get(k) ?? 0) + v);
		unknown.push(...flat.unknown);
	}
	return { grams, unknown: [...new Set(unknown)] };
}

/**
 * Merge new batches into pending batches of the same recipe and variant when a single cooking can feed all
 * their meals: cooked the same day, or every meal within the dish's keeping time from the earlier cooking.
 * Only pairs involving `newIds` are considered, so batches you arranged yourself are left alone.
 * Returns the id each new batch ended up in.
 */
export function mergeDuplicateBatches(newIds: number[]): Map<number, number> {
	const result = new Map<number, number>(newIds.map((id) => [id, id]));
	if (!newIds.length) return result;
	const ctx = getContext();
	const freezer = getSettings().freezer;
	const d = getDb();
	d.transaction(() => {
		for (const id of newIds) {
			const b = getBatch(id);
			if (!b || b.cooked) continue;
			const recipe = ctx.recipes.get(b.recipeId);
			if (!recipe) continue;
			const span = freezer && recipe.freezerDays ? Math.max(recipe.fridgeDays ?? 1, Math.min(recipe.freezerDays, 30)) : (recipe.fridgeDays ?? 1);
			const others = (d.prepare('SELECT * FROM batches WHERE recipe_id = ? AND cooked = 0 AND id != ? ORDER BY cook_date').all(b.recipeId, id) as BatchRow[])
				.map(toBatch)
				.filter((o) => JSON.stringify(o.variant) === JSON.stringify(b.variant));
			for (const o of others) {
				const meals = [...mealsOfBatch(o.id), ...mealsOfBatch(id)];
				if (!meals.length) continue;
				const cook = o.cookDate < b.cookDate ? o.cookDate : b.cookDate;
				const last = meals.reduce((m, x) => (x.date > m ? x.date : m), cook);
				const sameDay = o.cookDate === b.cookDate;
				if (!sameDay && daysBetween(cook, last) > span) continue;
				d.prepare('UPDATE meals SET batch_id = ? WHERE batch_id = ?').run(o.id, id);
				d.prepare('UPDATE batches SET portions = portions + ?, cook_date = ? WHERE id = ?').run(b.portions, cook, o.id);
				d.prepare('DELETE FROM batches WHERE id = ?').run(id);
				result.set(id, o.id);
				break;
			}
		}
	})();
	return result;
}
