import { buyWithinDays } from '#lib/purchase';
import { getDb } from './db';
import { getContext } from './cache';
import type { InventoryItem, Unit } from '#lib/types';
import { addDays, today } from '#lib/text';
import { fromGrams, toGrams } from '#lib/units';

interface Row {
	id: number;
	food_id: number | null;
	recipe_id: number | null;
	quantity: number;
	unit: string;
	expires_on: string | null;
	note: string | null;
	added_on: string;
}

function toItem(r: Row): InventoryItem {
	return {
		id: r.id,
		foodId: r.food_id,
		recipeId: r.recipe_id,
		quantity: r.quantity,
		unit: r.unit as Unit,
		expiresOn: r.expires_on,
		note: r.note,
		addedOn: r.added_on
	};
}

export function listInventory(): InventoryItem[] {
	return (getDb().prepare('SELECT * FROM inventory ORDER BY expires_on IS NULL, expires_on, id').all() as Row[]).map(toItem);
}

export interface InventoryInput {
	foodId?: number | null;
	recipeId?: number | null;
	quantity: number;
	unit: Unit;
	expiresOn?: string | null;
	note?: string | null;
}

/** Default expiry: shelf life of the food, or fridge life of a recipe's leftovers. */
export function defaultExpiry(foodId: number | null | undefined, recipeId: number | null | undefined): string | null {
	const ctx = getContext();
	if (foodId) {
		const f = ctx.foods.get(foodId);
		// sealed pantry items (cans…) do not expire on their opened shelf life
		const d = f ? buyWithinDays(f) : null;
		if (d) return addDays(today(), d);
	}
	if (recipeId) {
		const r = ctx.recipes.get(recipeId);
		if (r?.fridgeDays) return addDays(today(), r.fridgeDays);
	}
	return null;
}

export function addInventory(input: InventoryInput): number {
	if (!input.foodId && !input.recipeId) throw new Error('Ingrédient ou recette requis');
	const qty = Number(input.quantity);
	if (!(qty > 0)) throw new Error('Quantité invalide');
	// merge with an existing line of the same food/unit/expiry
	const existing = getDb()
		.prepare(
			`SELECT * FROM inventory WHERE food_id IS ? AND recipe_id IS ? AND unit = ? AND expires_on IS ?`
		)
		.get(input.foodId ?? null, input.recipeId ?? null, input.unit, input.expiresOn === undefined ? defaultExpiry(input.foodId, input.recipeId) : input.expiresOn) as Row | undefined;
	if (existing) {
		getDb().prepare('UPDATE inventory SET quantity = quantity + ? WHERE id = ?').run(qty, existing.id);
		return existing.id;
	}
	const res = getDb()
		.prepare('INSERT INTO inventory (food_id, recipe_id, quantity, unit, expires_on, note, added_on) VALUES (?, ?, ?, ?, ?, ?, ?)')
		.run(
			input.foodId ?? null,
			input.recipeId ?? null,
			qty,
			input.unit,
			input.expiresOn === undefined ? defaultExpiry(input.foodId, input.recipeId) : input.expiresOn,
			input.note ?? null,
			today()
		);
	return Number(res.lastInsertRowid);
}

export function updateInventory(id: number, patch: Partial<InventoryInput>) {
	const cur = getDb().prepare('SELECT * FROM inventory WHERE id = ?').get(id) as Row | undefined;
	if (!cur) throw new Error('Introuvable');
	const quantity = patch.quantity !== undefined ? Number(patch.quantity) : cur.quantity;
	if (quantity <= 0) {
		deleteInventory(id);
		return;
	}
	getDb()
		.prepare('UPDATE inventory SET quantity = ?, unit = ?, expires_on = ?, note = ? WHERE id = ?')
		.run(
			quantity,
			patch.unit ?? cur.unit,
			patch.expiresOn !== undefined ? patch.expiresOn || null : cur.expires_on,
			patch.note !== undefined ? patch.note : cur.note,
			id
		);
}

export function deleteInventory(id: number) {
	getDb().prepare('DELETE FROM inventory WHERE id = ?').run(id);
}

export function clearInventory() {
	getDb().prepare('DELETE FROM inventory').run();
}

export interface StockEntry {
	itemId: number;
	grams: number;
	expiresOn: string | null;
}

/** Stock of each food in grams (items whose weight cannot be computed are skipped). */
export function stockByFood(): Map<number, StockEntry[]> {
	const ctx = getContext();
	const map = new Map<number, StockEntry[]>();
	for (const it of listInventory()) {
		if (!it.foodId) continue;
		const food = ctx.foods.get(it.foodId);
		const g = toGrams(it.quantity, it.unit, food);
		if (g === null) continue;
		const list = map.get(it.foodId) ?? [];
		list.push({ itemId: it.id, grams: g, expiresOn: it.expiresOn });
		map.set(it.foodId, list);
	}
	return map;
}

/** Leftover portions of recipes in stock. */
export function leftovers(): { itemId: number; recipeId: number; portions: number; expiresOn: string | null }[] {
	return listInventory()
		.filter((i) => i.recipeId)
		.map((i) => ({ itemId: i.id, recipeId: i.recipeId!, portions: i.unit === 'portion' || i.unit === 'pc' ? i.quantity : 0, expiresOn: i.expiresOn }))
		.filter((l) => l.portions > 0);
}

export interface Deduction {
	foodId: number;
	name: string;
	grams: number;
	fromStock: number;
}

/** Plan which stock would be used (soonest expiry first) without changing anything. */
export function planDeduction(needs: Map<number, number>): Deduction[] {
	const ctx = getContext();
	const stock = stockByFood();
	const out: Deduction[] = [];
	for (const [foodId, grams] of needs) {
		const entries = stock.get(foodId);
		if (!entries?.length) continue;
		const available = entries.reduce((s, e) => s + e.grams, 0);
		out.push({ foodId, name: ctx.foods.get(foodId)?.name ?? '?', grams, fromStock: Math.min(grams, available) });
	}
	return out;
}

/** Remove the given grams of foods from stock, soonest expiry first. */
export function deduct(needs: Map<number, number>) {
	const ctx = getContext();
	const stock = stockByFood();
	const d = getDb();
	d.transaction(() => {
		for (const [foodId, grams] of needs) {
			let remaining = grams;
			const entries = (stock.get(foodId) ?? []).sort((a, b) => (a.expiresOn ?? '9999').localeCompare(b.expiresOn ?? '9999'));
			for (const e of entries) {
				if (remaining <= 0.5) break;
				const item = d.prepare('SELECT * FROM inventory WHERE id = ?').get(e.itemId) as Row;
				const food = ctx.foods.get(foodId);
				if (e.grams <= remaining + 0.5) {
					d.prepare('DELETE FROM inventory WHERE id = ?').run(e.itemId);
					remaining -= e.grams;
				} else {
					const newGrams = e.grams - remaining;
					const q = fromGrams(newGrams, item.unit as Unit, food);
					if (q !== null) d.prepare('UPDATE inventory SET quantity = ? WHERE id = ?').run(Math.round(q * 100) / 100, e.itemId);
					remaining = 0;
				}
			}
		}
	})();
}
