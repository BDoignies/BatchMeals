import { getDb } from './db';
import { getContext } from './cache';
import { addInventory, stockByFood } from './inventory';
import { pendingDemands } from './plan';
import { getSettings } from './settings';
import type { Category, ShoppingItem, ShoppingSource, Unit } from '#lib/types';
import { buyWithinDays, purchaseFor } from '#lib/purchase';
import { roundGrams } from '#lib/units';
import { allocateStock, planTrips, type StockLot, type Trip } from '#lib/freshness';
import { today } from '#lib/text';

interface Row {
	id: number;
	food_id: number | null;
	label: string;
	quantity: number | null;
	unit: string | null;
	checked: number;
	manual: number;
	position: number;
	buy_on: string | null;
	sources: string | null;
}

function parseSources(json: string | null): ShoppingSource[] {
	if (!json) return [];
	try {
		const v = JSON.parse(json);
		return Array.isArray(v) ? v : [];
	} catch {
		return [];
	}
}

export function listShopping(): ShoppingItem[] {
	const ctx = getContext();
	return (getDb().prepare('SELECT * FROM shopping ORDER BY position, id').all() as Row[]).map((r) => ({
		id: r.id,
		foodId: r.food_id,
		label: r.label,
		quantity: r.quantity,
		unit: r.unit as Unit | null,
		checked: !!r.checked,
		manual: !!r.manual,
		buyOn: r.buy_on,
		sources: parseSources(r.sources),
		category: (r.food_id ? ctx.foods.get(r.food_id)?.category : 'autres') ?? ('autres' as Category)
	}));
}

export interface SpoiledItem {
	name: string;
	recipeName: string;
	cookDate: string;
	boughtOn: string;
	daysLate: number;
}

/**
 * What to buy and when, for the pending plan: stock is used only if still good on each cooking day, and
 * fresh food is bought at most its keeping time (shelfDays) before cooking. With a single shopping trip
 * (settings.shoppingMode 'once', today), what would no longer be fresh is listed in `spoiled`.
 */
export function shoppingPlan(firstDay = today()): {
	trips: Trip[];
	spoiled: SpoiledItem[];
	unknown: string[];
	/** Dishes (batch id → recipe and cooking day) the trips and unknown items refer to. */
	sources: (refs: Iterable<number> | undefined) => ShoppingSource[];
	unknownRefs: Map<string, Set<number>>;
} {
	const ctx = getContext();
	const settings = getSettings();
	const { demands, unknown, unknownRefs, batches } = pendingDemands();
	const stock = new Map<number, StockLot[]>();
	if (settings.useInventory) for (const [id, list] of stockByFood()) stock.set(id, list.map((e) => ({ grams: e.grams, expiresOn: e.expiresOn })));
	const { missing } = allocateStock(demands, stock);
	const shelf = (f: number) => {
		const food = ctx.foods.get(f);
		return food ? buyWithinDays(food) : null;
	};
	const { trips, spoiled } = planTrips(
		missing.filter((m) => m.grams >= 1),
		shelf,
		settings.shoppingMode,
		firstDay
	);
	const byId = new Map(batches.map((b) => [b.id, b]));
	const sources = (refs: Iterable<number> | undefined): ShoppingSource[] => {
		const out = new Map<string, ShoppingSource>();
		for (const ref of refs ?? []) {
			const b = byId.get(ref);
			const r = b && ctx.recipes.get(b.recipeId);
			if (!b || !r) continue;
			out.set(`${r.id}|${b.cookDate}`, { recipeId: r.id, name: r.name, date: b.cookDate });
		}
		return [...out.values()].sort((a, b) => a.date.localeCompare(b.date) || a.name.localeCompare(b.name));
	};
	return {
		trips,
		unknown,
		unknownRefs,
		sources,
		spoiled: spoiled.map((sp) => ({
			name: ctx.foods.get(sp.foodId)?.name ?? '?',
			recipeName: ctx.recipes.get(byId.get(sp.ref)?.recipeId ?? 0)?.name ?? '?',
			cookDate: sp.date,
			boughtOn: sp.boughtOn,
			daysLate: sp.daysLate
		}))
	};
}

/**
 * Rebuild the generated part of the list from the pending plan, minus the stock, trip by trip,
 * rounded to whole pieces/packages. Manual items are kept, and so are ticks.
 */
export function generateShopping(): { added: number; trips: string[]; spoiled: SpoiledItem[] } {
	const ctx = getContext();
	const plan = shoppingPlan();
	const d = getDb();
	const key = (food: number | null, label: string, buyOn: string | null) => `${food ?? label}|${buyOn ?? ''}`;
	const previous = new Map(
		(d.prepare('SELECT food_id, label, checked, buy_on FROM shopping WHERE manual = 0').all() as Row[]).map((r) => [key(r.food_id, r.label, r.buy_on), !!r.checked])
	);
	const firstTrip = plan.trips[0]?.date ?? null;
	let added = 0;
	d.transaction(() => {
		d.prepare('DELETE FROM shopping WHERE manual = 0').run();
		const ins = d.prepare(
			'INSERT INTO shopping (food_id, label, quantity, unit, checked, manual, position, buy_on, sources) VALUES (?, ?, ?, ?, ?, 0, ?, ?, ?)'
		);
		let pos = 0;
		for (const trip of plan.trips)
			for (const [foodId, need] of trip.items) {
				const food = ctx.foods.get(foodId);
				if (!food) continue;
				const p = purchaseFor(food, need);
				const qty = p.unit === 'g' ? roundGrams(p.count) : p.count;
				const src = JSON.stringify(plan.sources(trip.refs.get(foodId)));
				ins.run(foodId, food.name, qty, p.unit, previous.get(key(foodId, food.name, trip.date)) ? 1 : 0, pos++, trip.date, src);
				added++;
			}
		for (const name of plan.unknown) {
			const src = JSON.stringify(plan.sources(plan.unknownRefs.get(name)));
			ins.run(null, name, null, null, previous.get(key(null, name, firstTrip)) ? 1 : 0, pos++, firstTrip, src);
			added++;
		}
	})();
	return { added, trips: plan.trips.map((t) => t.date), spoiled: plan.spoiled };
}

export function addShopping(label: string, foodId: number | null, quantity: number | null, unit: Unit | null) {
	const food = foodId ? getContext().foods.get(foodId) : undefined;
	getDb()
		.prepare('INSERT INTO shopping (food_id, label, quantity, unit, manual, position) VALUES (?, ?, ?, ?, 1, 9999)')
		.run(foodId, food?.name ?? label.trim(), quantity, quantity ? unit : null);
}

export function toggleShopping(id: number, checked: boolean) {
	getDb().prepare('UPDATE shopping SET checked = ? WHERE id = ?').run(checked ? 1 : 0, id);
}

export function deleteShopping(id: number) {
	getDb().prepare('DELETE FROM shopping WHERE id = ?').run(id);
}

export function clearShopping(onlyChecked: boolean) {
	getDb().prepare(onlyChecked ? 'DELETE FROM shopping WHERE checked = 1' : 'DELETE FROM shopping').run();
}

/** Move ticked items into the inventory, then remove them from the list. */
export function storeChecked(): number {
	const items = listShopping().filter((i) => i.checked);
	let n = 0;
	for (const i of items) {
		if (i.foodId && i.quantity && i.unit) {
			addInventory({ foodId: i.foodId, quantity: i.quantity, unit: i.unit });
			n++;
		}
		deleteShopping(i.id);
	}
	return n;
}
