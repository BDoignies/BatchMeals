// Freshness: is the food still good on the day it is cooked?
// - stock counts for a dish only if it has not expired by its cooking day;
// - perishable food must be bought at most `shelfDays` before it is cooked, which decides the shopping trips
//   (or, when shopping only once, which dishes can be cooked late).
// Called thousands of times per proposal: dates are handled as cached day numbers.
const dayCache = new Map<string, number>();
const dateCache = new Map<number, string>();
function dayNum(iso: string): number {
	let n = dayCache.get(iso);
	if (n === undefined) {
		n = Math.round(Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) / 86400000);
		dayCache.set(iso, n);
		dateCache.set(n, iso);
	}
	return n;
}
function isoOf(n: number): string {
	let s = dateCache.get(n);
	if (s === undefined) {
		s = new Date(n * 86400000).toISOString().slice(0, 10);
		dateCache.set(n, s);
		dayCache.set(s, n);
	}
	return s;
}

/** Grams of a food needed on a cooking day. `ref` identifies the dish (batch index or id). */
export interface Demand {
	date: string;
	foodId: number;
	grams: number;
	ref: number;
}

export interface StockLot {
	grams: number;
	expiresOn: string | null;
}

/**
 * Give stock to dated needs: earliest cooking day first, each taking lots still good that day (soonest expiry
 * first). Returns what is left to buy per need, and the stock used per food.
 */
export function allocateStock(
	demands: Demand[],
	stock: Map<number, StockLot[]>
): { missing: Demand[]; used: Map<number, number>; remaining: Map<number, StockLot[]> } {
	const lots = new Map<number, { grams: number; expiresOn: string | null }[]>();
	for (const [f, list] of stock)
		lots.set(
			f,
			list.map((l) => ({ ...l })).sort((a, b) => (a.expiresOn ?? '9999').localeCompare(b.expiresOn ?? '9999'))
		);
	const used = new Map<number, number>();
	if (!stock.size) return { missing: demands, used, remaining: new Map() };
	const missing: Demand[] = [];
	for (const d of [...demands].sort((a, b) => a.date.localeCompare(b.date))) {
		let left = d.grams;
		for (const l of lots.get(d.foodId) ?? []) {
			if (left <= 0) break;
			if (l.grams <= 0 || (l.expiresOn !== null && l.expiresOn < d.date)) continue;
			const take = Math.min(l.grams, left);
			l.grams -= take;
			left -= take;
			used.set(d.foodId, (used.get(d.foodId) ?? 0) + take);
		}
		if (left > 1) missing.push({ ...d, grams: left });
	}
	return { missing, used, remaining: lots };
}

export interface Trip {
	date: string;
	/** Grams to buy per food on this trip. */
	items: Map<number, number>;
	/** Cooking days this trip is for. */
	forDates: string[];
	/** Dishes (demand refs) each food is bought for. */
	refs: Map<number, Set<number>>;
}

export interface Spoiled {
	foodId: number;
	/** Cooking day. */
	date: string;
	boughtOn: string;
	grams: number;
	/** Days past its shelf life on the cooking day. */
	daysLate: number;
	ref: number;
}

export type ShoppingMode = 'once' | 'multiple';

/**
 * Shopping trips for what must be bought. A perishable food (shelfDays set) is bought within
 * [cooking day − shelfDays, cooking day]; others any time from the first shopping day.
 * - 'once': a single trip on `firstDay`; what would no longer be fresh is reported in `spoiled`.
 * - 'multiple': the fewest trips covering every need, each as early as its items allow.
 */
export function planTrips(
	needs: Demand[],
	shelfDays: (foodId: number) => number | null,
	mode: ShoppingMode,
	firstDay: string
): { trips: Trip[]; spoiled: Spoiled[] } {
	const spoiled: Spoiled[] = [];
	if (!needs.length) return { trips: [], spoiled };
	const first = dayNum(firstDay);
	// only perishable food constrains the trips; what keeps is bought on the first one
	const fresh: { d: Demand; day: number; start: number; end: number; shelf: number }[] = [];
	const keep: Demand[] = [];
	let keepEnd = Infinity;
	for (const d of needs) {
		const shelf = shelfDays(d.foodId);
		const day = dayNum(d.date);
		const end = day > first ? day : first;
		if (shelf === null) {
			keep.push(d);
			if (end < keepEnd) keepEnd = end;
			continue;
		}
		const s = day - shelf;
		fresh.push({ d, day, start: s > first ? (s < end ? s : end) : first, end, shelf });
	}

	// trip days: a single one, or a greedy point cover (fewest trips: sort by end, place a trip at the end of
	// the first need not covered yet); each need goes to the earliest trip that suits it
	let points: number[];
	if (mode === 'once') points = [first];
	else {
		points = [];
		fresh.sort((a, b) => a.end - b.end);
		let last = -Infinity;
		for (const iv of fresh) if (iv.start > last) points.push((last = iv.end)); // sorted by end: only the last point can cover
		if (keep.length && (!points.length || points[0] > keepEnd)) points.unshift(keepEnd);
	}
	const pointOf = (start: number, end: number) => {
		if (mode === 'once') return first;
		for (const p of points) if (p >= start && p <= end) return p;
		return points[points.length - 1];
	};
	// each trip as early as all its items allow (the latest start among them)
	const tripDay = new Map<number, number>();
	const assignFresh = fresh.map((iv) => {
		const p = pointOf(iv.start, iv.end);
		const e = tripDay.get(p);
		if (e === undefined || iv.start > e) tripDay.set(p, iv.start);
		return p;
	});
	const keepPoint = keep.length ? pointOf(first, keepEnd) : 0;
	if (keep.length && !tripDay.has(keepPoint)) tripDay.set(keepPoint, first);
	if (mode === 'once') tripDay.set(first, first);

	const out = new Map<number, Omit<Trip, 'forDates'> & { dates: Set<string> }>();
	const add = (p: number, d: Demand) => {
		const day = tripDay.get(p)!;
		let t = out.get(day);
		if (!t) {
			t = { date: isoOf(day), items: new Map(), refs: new Map(), dates: new Set() };
			out.set(day, t);
		}
		t.items.set(d.foodId, (t.items.get(d.foodId) ?? 0) + d.grams);
		(t.refs.get(d.foodId) ?? t.refs.set(d.foodId, new Set()).get(d.foodId)!).add(d.ref);
		t.dates.add(d.date);
		return day;
	};
	fresh.forEach((iv, i) => {
		const day = add(assignFresh[i], iv.d);
		const late = iv.day - day - iv.shelf;
		if (late > 0) spoiled.push({ foodId: iv.d.foodId, date: iv.d.date, boughtOn: isoOf(day), grams: iv.d.grams, daysLate: late, ref: iv.d.ref });
	});
	for (const d of keep) add(keepPoint, d);
	const list: Trip[] = [...out.values()]
		.sort((a, b) => a.date.localeCompare(b.date))
		.map((t) => ({ date: t.date, items: t.items, forDates: [...t.dates].sort(), refs: t.refs }));
	return { trips: list, spoiled };
}
