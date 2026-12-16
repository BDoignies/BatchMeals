import { beforeEach, describe, expect, it } from 'vitest';
import { freshDb } from './setup';
import { getContext } from '../src/lib/server/cache';
import { allRecipes } from '../src/lib/server/recipes';
import { findFoodByName } from '../src/lib/server/foods';
import { saveSettings } from '../src/lib/server/settings';
import { generatePlan, type GenerateInput } from '../src/lib/server/recommender';
import { createBatch } from '../src/lib/server/plan';
import { addInventory } from '../src/lib/server/inventory';
import { generateShopping, listShopping } from '../src/lib/server/shopping';
import { sessionDetail, upcomingSessions } from '../src/lib/server/sessions';
import { allocateStock, planTrips, type Demand } from '../src/lib/freshness';
import { buyWithinDays } from '../src/lib/purchase';
import { flatten } from '../src/lib/analysis';
import { cookPlan, schedule, stripAnnotations, timeline, timeSteps, type CookSection } from '../src/lib/cooking';
import { addDays, daysBetween, today } from '../src/lib/text';
import { DEFAULT_SETTINGS } from '../src/lib/constants';

const recipe = (name: string) => allRecipes().find((r) => r.name === name)!;
const food = (name: string) => findFoodByName(name)!;
const D0 = '2027-03-01';

function slots(n: number, from = addDays(today(), 1)) {
	const out = [];
	for (let i = 0; out.length < n; i++) out.push({ date: addDays(from, Math.floor(i / 2)), slot: (i % 2 ? 'dinner' : 'lunch') as 'lunch' | 'dinner', people: 2 });
	return out;
}
function input(extra: Partial<GenerateInput> = {}): GenerateInput {
	return {
		slots: slots(12),
		batchLevel: 1,
		avoidOffSeason: false,
		useInventory: false,
		useLeftovers: false,
		diet: 'any',
		freezer: false,
		equipment: [],
		maxActiveMinutes: 90,
		weights: { ...DEFAULT_SETTINGS.weights },
		locked: [],
		exclude: [],
		...extra
	};
}

describe('stock and shopping trips', () => {
	it('only uses stock still good on the cooking day, soonest expiry first', () => {
		const stock = new Map([
			[1, [
				{ grams: 300, expiresOn: addDays(D0, 5) },
				{ grams: 200, expiresOn: addDays(D0, 1) }
			]]
		]);
		const demands: Demand[] = [
			{ date: addDays(D0, 3), foodId: 1, grams: 400, ref: 0 },
			{ date: D0, foodId: 1, grams: 150, ref: 1 }
		];
		const { missing, used, remaining } = allocateStock(demands, stock);
		// day 0 takes 150 g of the lot ending on day 1; on day 3 that lot is no longer good (50 g lost)
		expect(used.get(1)).toBe(450);
		expect(missing).toEqual([{ date: addDays(D0, 3), foodId: 1, grams: 100, ref: 0 }]);
		expect(remaining.get(1)!.find((l) => l.expiresOn === addDays(D0, 1))!.grams).toBe(50);
		expect(stock.get(1)![1].grams).toBe(200); // input left untouched
	});

	it('plans as few trips as freshness allows, or reports what will not keep with a single one', () => {
		const shelf = (f: number) => (f === 1 ? 2 : null); // food 1 keeps 2 days, food 2 keeps
		const needs: Demand[] = [
			{ date: D0, foodId: 1, grams: 100, ref: 0 },
			{ date: addDays(D0, 1), foodId: 1, grams: 100, ref: 1 },
			{ date: addDays(D0, 5), foodId: 1, grams: 100, ref: 2 },
			{ date: addDays(D0, 5), foodId: 2, grams: 100, ref: 2 }
		];
		const multi = planTrips(needs, shelf, 'multiple', D0);
		expect(multi.spoiled).toEqual([]);
		expect(multi.trips.map((t) => t.date)).toEqual([D0, addDays(D0, 3)]);
		expect(multi.trips[0].items.get(1)).toBe(200);
		expect(multi.trips[0].items.get(2)).toBe(100); // keeps: bought on the first trip
		expect(multi.trips[1].forDates).toEqual([addDays(D0, 5)]);

		const once = planTrips(needs, shelf, 'once', D0);
		expect(once.trips.map((t) => t.date)).toEqual([D0]);
		expect(once.spoiled).toEqual([{ foodId: 1, date: addDays(D0, 5), boughtOn: D0, grams: 100, daysLate: 3, ref: 2 }]);
	});

	it('treats sealed products by their shelf life once opened only', () => {
		freshDb();
		expect(buyWithinDays(food('Saumon'))).toBe(2);
		expect(buyWithinDays(food('Pois chiches (conserve)'))).toBeNull();
		expect(buyWithinDays(food('Parmesan'))).toBeNull();
		const id = addInventory({ foodId: food('Pois chiches (conserve)').id, quantity: 265, unit: 'g' });
		expect(id).toBeGreaterThan(0);
	});
});

describe('freshness in the planner', () => {
	beforeEach(() => freshDb());

	it('buys perishables close enough to cooking, trip by trip', { timeout: 30_000 }, () => {
		const ctx = getContext();
		let maxTrips = 0;
		for (const [seed, batchLevel, n] of [[1, 2, 14], [2, 2, 14], [1, 0, 20], [2, 0, 20], [3, 0, 20]] as const) {
			const p = generatePlan(input({ seed, slots: slots(n), batchLevel }));
			maxTrips = Math.max(maxTrips, p.trips.length);
			expect(p.spoiled).toEqual([]);
			expect(p.summary.trips).toBe(p.trips.length);
			for (const b of p.batches) {
				if (b.fromLeftovers) continue;
				const r = ctx.recipes.get(b.recipeId)!;
				for (const [f, g] of flatten(r, b.variant, b.portions, ctx).grams) {
					const shelf = buyWithinDays(ctx.foods.get(f)!);
					if (shelf === null || g < 2) continue;
					const name = ctx.foods.get(f)!.name;
					const ok = p.trips.some((t) => t.date <= b.cookDate && daysBetween(t.date, b.cookDate) <= shelf && t.items.some((i) => i.name === name));
					expect(ok, `${name} for ${b.recipeName} on ${b.cookDate}`).toBe(true);
				}
			}
		}
		// ten days of fresh dishes cooked day by day need a second trip
		expect(maxTrips).toBeGreaterThanOrEqual(2);
	});

	it('with one shopping trip, every warning is real and fragile dishes come first', { timeout: 30_000 }, () => {
		const ctx = getContext();
		let spoiledOnce = 0;
		for (const seed of [1, 2, 3, 4, 5]) {
			const p = generatePlan(input({ seed, slots: slots(20), batchLevel: 0, shoppingMode: 'once', shoppingDate: addDays(today(), 1) }));
			expect(p.trips.length).toBeLessThanOrEqual(1);
			if (p.trips.length) expect(p.trips[0].date).toBe(addDays(today(), 1));
			for (const sp of p.spoiled) {
				const f = [...ctx.foods.values()].find((x) => x.name === sp.name)!;
				expect(daysBetween(sp.boughtOn, sp.cookDate)).toBeGreaterThan(buyWithinDays(f)!);
				expect(p.warnings.some((w) => w.includes(sp.name))).toBe(true);
			}
			spoiledOnce += p.spoiled.length;
		}
		// over ten days, a single trip can mostly be planned around (fresh dishes early, keeping ones later)
		expect(spoiledOnce).toBeLessThanOrEqual(8);
	});

	it('does not count on stock that expires before the dish is cooked', () => {
		const leek = food('Poireau');
		const start = addDays(today(), 3);
		addInventory({ foodId: leek.id, quantity: 2000, unit: 'g', expiresOn: addDays(today(), 1) });
		for (const seed of [1, 2, 3]) {
			const p = generatePlan(input({ seed, useInventory: true, slots: slots(8, start) }));
			expect(p.inventoryUsed.map((i) => i.name)).not.toContain('Poireau');
		}
	});
});

describe('shopping list by trip', () => {
	beforeEach(() => freshDb());

	it('splits fresh food over trips, or warns with a single one', () => {
		const salmon = recipe('Saumon et poireaux fondants');
		const soup = recipe('Soupe poireaux pommes de terre');
		createBatch({ recipeId: salmon.id, meals: [{ date: addDays(today(), 1), slot: 'dinner', people: 2 }] });
		createBatch({ recipeId: salmon.id, meals: [{ date: addDays(today(), 9), slot: 'dinner', people: 2 }] });
		createBatch({ recipeId: soup.id, meals: [{ date: addDays(today(), 9), slot: 'lunch', people: 2 }] });

		const multi = generateShopping();
		expect(multi.spoiled).toEqual([]);
		expect(multi.trips.length).toBe(2);
		const items = listShopping();
		const salmonLines = items.filter((i) => i.label === 'Saumon');
		expect(salmonLines.map((i) => i.buyOn).sort()).toEqual(multi.trips);
		expect(daysBetween(multi.trips[1], addDays(today(), 9))).toBeLessThanOrEqual(2);

		saveSettings({ shoppingMode: 'once' });
		const once = generateShopping();
		expect(once.trips).toEqual([today()]);
		expect(once.spoiled.map((s) => s.name)).toContain('Saumon');
		expect(listShopping().filter((i) => i.label === 'Saumon').length).toBe(1);
	});

	it('session ingredients only count stock still good that day', () => {
		const day = addDays(today(), 4);
		const soup = recipe('Soupe poireaux pommes de terre');
		createBatch({ recipeId: soup.id, meals: [{ date: day, slot: 'dinner', people: 2 }] });
		addInventory({ foodId: food('Poireau').id, quantity: 500, unit: 'g', expiresOn: addDays(today(), 2) });
		const need = sessionDetail(day).needs.find((n) => n.name === 'Poireau')!;
		expect(need.stockGrams).toBe(0);
		expect(need.expiredGrams).toBe(500);
	});
});

function section(name: string, rawSteps: string[], activeMinutes: number, passiveMinutes: number, extra: Partial<CookSection> = {}): CookSection {
	return {
		key: name,
		recipeId: 0,
		name,
		portions: 4,
		variant: [],
		isSub: false,
		usedBy: [],
		batchId: null,
		ingredients: [],
		steps: rawSteps.map(stripAnnotations),
		rawSteps,
		notes: '',
		activeMinutes,
		passiveMinutes,
		...extra
	};
}

describe('timed cooking plan', () => {
	it('reads timing from the steps and their annotations', () => {
		const steps = timeSteps(
			section(
				'Test',
				[
					'Préchauffer le four à 180 °C. Couper les légumes.',
					'Faire revenir les oignons 5 min.',
					'Enfourner 40 min.',
					'Laisser reposer 10 min.',
					'Préparer la sauce. [8 min]',
					'Ajouter les légumes et laisser compoter. [feu 20 min]',
					'Pendant ce temps, dresser la table.'
				],
				30,
				70
			)
		);
		expect(steps.map((s) => [s.index, s.handsOn, s.wait, s.resource, s.preheat])).toEqual([
			[0, 1, 12, 'oven', true],
			[0, expect.any(Number), 0, null, false],
			[1, 5, 0, 'hob', false],
			[2, 1, 40, 'oven', false],
			[3, 1, 10, null, false],
			[4, 8, 0, null, false],
			[5, 1, 20, 'hob', false],
			[6, expect.any(Number), 0, null, false]
		]);
		expect(steps[3].temp).toBe(180);
		expect(steps[6].text).toBe('Ajouter les légumes et laisser compoter.');
		expect(steps[7].parallel).toBe(true);
		// what is left of the 30 active minutes is shared by the two steps without a duration
		expect(steps[1].handsOn + steps[7].handsOn).toBe(30 - 1 - 5 - 1 - 1 - 8 - 1);
		expect(stripAnnotations('Cuire. [four 1 h 30]')).toBe('Cuire.');
	});

	it('interleaves dishes for one cook: the oven works while the rest is prepared', () => {
		freshDb();
		const ctx = getContext();
		const names = ['Gratin dauphinois', 'Poulet croustillant', 'Soupe poireaux pommes de terre', 'Quiche', 'Pâtes au pesto et courgettes'];
		const roots = names.map((n) => ({ recipe: recipe(n), variant: null, portions: 4 }));
		const order = schedule(cookPlan(roots, ctx)).order;
		const tl = timeline(order);
		expect(tl.totalMinutes).toBeLessThan(tl.sequentialMinutes - 30);
		expect(tl.entries.length).toBe(order.reduce((a, s) => a + timeSteps(s).length, 0));
		// one cook: hands-on parts never overlap (preheating aside, it is a button press)
		const work = tl.entries.filter((e) => !e.preheat && e.handsOnEnd > e.start).sort((a, b) => a.start - b.start);
		for (let i = 1; i < work.length; i++) expect(work[i].start).toBeGreaterThanOrEqual(work[i - 1].handsOnEnd);
		// the oven is shared only at the same temperature, and holds two dishes
		const oven = tl.entries.filter((e) => e.resource === 'oven');
		for (const a of oven)
			for (const b of oven)
				if (a !== b && a.start < b.end && b.start < a.end && a.wait && b.wait) {
					const ta = timeSteps(order.find((s) => s.key === a.sectionKey)!).find((s) => s.index === a.stepIndex && s.preheat === a.preheat)!.temp;
					const tb = timeSteps(order.find((s) => s.key === b.sectionKey)!).find((s) => s.index === b.stepIndex && s.preheat === b.preheat)!.temp;
					expect(ta).toBe(tb);
				}
		// steps of a dish stay in order; preheating ends before its dish goes in the oven
		for (const s of order) {
			const mine = tl.entries.filter((e) => e.sectionKey === s.key && !e.preheat).sort((a, b) => a.stepIndex - b.stepIndex);
			for (let i = 1; i < mine.length; i++) {
				const t = timeSteps(s).filter((x) => !x.preheat)[i];
				if (!t.parallel) expect(mine[i].start).toBeGreaterThanOrEqual(mine[i - 1].end);
			}
			const pre = tl.entries.find((e) => e.sectionKey === s.key && e.preheat);
			const bake = mine.find((e) => e.resource === 'oven');
			if (pre && bake) expect(pre.end).toBeLessThanOrEqual(bake.start);
		}
		// "Pendant ce temps": the courgettes are cooked while the pasta boils
		const pasta = tl.entries.filter((e) => e.sectionName === 'Pâtes au pesto et courgettes').sort((a, b) => a.stepIndex - b.stepIndex);
		expect(pasta[1].start).toBeLessThan(pasta[0].end);
	});

	it('waits for a sub-recipe at the step that uses it', () => {
		const sub = section('Sauce tomate maison', ['Mijoter la sauce. [feu 30 min]'], 5, 30, { isSub: true, usedBy: ['Lasagnes'] });
		const main = section('Lasagnes', ['Cuire les feuilles. [feu 10 min]', 'Monter avec la sauce tomate.', 'Enfourner 30 min à 180 °C.'], 20, 40);
		const tl = timeline([sub, main]);
		const sauce = tl.entries.find((e) => e.sectionKey === sub.key)!;
		const sheets = tl.entries.find((e) => e.sectionKey === main.key && e.stepIndex === 0)!;
		const build = tl.entries.find((e) => e.sectionKey === main.key && e.stepIndex === 1)!;
		expect(sheets.start).toBeLessThan(sauce.end); // done while the sauce simmers
		expect(build.start).toBeGreaterThanOrEqual(sauce.end);
	});

	it('gives the session its interleaved duration', () => {
		freshDb();
		const day = addDays(today(), 2);
		for (const n of ['Gratin dauphinois', 'Soupe poireaux pommes de terre'])
			createBatch({ recipeId: recipe(n).id, meals: [{ date: day, slot: 'dinner', people: 2 }] });
		const s = upcomingSessions().find((x) => x.date === day)!;
		const ctx = getContext();
		const order = schedule(cookPlan(s.batches.map((b) => ({ recipe: ctx.recipes.get(b.recipeId)!, variant: null, portions: b.portions })), ctx)).order;
		expect(s.totalMinutes).toBe(timeline(order).totalMinutes);
		expect(s.totalMinutes).toBeLessThan(timeline(order).sequentialMinutes);
	});
});


describe('shopping list limit', () => {
	beforeEach(() => freshDb());
	it('never buys more different ingredients than allowed, spices and oils aside', { timeout: 60_000 }, async () => {
		const { countsAsShoppingItem } = await import('../src/lib/server/recommender');
		const ctx = getContext();
		const oil = [...ctx.foods.values()].find((f) => f.category === 'matieres-grasses')!;
		const spice = [...ctx.foods.values()].find((f) => f.category === 'epices')!;
		expect(countsAsShoppingItem(oil)).toBe(false);
		expect(countsAsShoppingItem(spice)).toBe(false);
		expect(countsAsShoppingItem(food('Poireau'))).toBe(true);
		for (const [seed, batchLevel] of [[1, 1], [2, 1], [3, 0], [4, 0]] as const) {
			const p = generatePlan(input({ seed, batchLevel, slots: slots(14), maxItems: 10 }));
			const bought = p.purchases.filter((x) => countsAsShoppingItem(ctx.foods.get(x.foodId)!));
			expect(p.summary.items).toBe(bought.length);
			expect(p.summary.items, `seed ${seed}`).toBeLessThanOrEqual(10);
			expect(p.summary.maxItems).toBe(10);
			expect(p.warnings.some((w) => w.startsWith('Impossible de rester'))).toBe(false);
		}
		// without a limit the same meals need more
		expect(generatePlan(input({ seed: 1, slots: slots(14) })).summary.items).toBeGreaterThan(10);
	});

	it('says so when the limit cannot be met', async () => {
		const { countsAsShoppingItem } = await import('../src/lib/server/recommender');
		// no recipe fits at all
		expect(() => generatePlan(input({ seed: 1, slots: slots(6), maxItems: 1 }))).toThrow(/1 ingrédients maximum/);
		// two locked dishes that fit the limit alone but not together
		const ctx = getContext();
		const count = (name: string) => [...flatten(recipe(name), null, 1, ctx).grams.keys()].filter((f) => countsAsShoppingItem(ctx.foods.get(f)!)).length;
		const a = recipe('Chili');
		const b = recipe('Quiche');
		const max = Math.max(count('Chili'), count('Quiche'));
		const two = slots(2);
		const p = generatePlan(
			input({
				seed: 1,
				slots: two,
				batchLevel: 0,
				maxItems: max,
				locked: [
					{ recipeId: a.id, variant: [], meals: 1 },
					{ recipeId: b.id, variant: [], meals: 1 }
				]
			})
		);
		expect(p.summary.items).toBeGreaterThan(max);
		expect(p.warnings.some((w) => w.startsWith(`Impossible de rester à ${max} ingrédients`))).toBe(true);
	});
});
