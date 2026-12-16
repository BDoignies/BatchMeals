// Meal-plan recommendation.
//
// A plan is a list of batches (recipe + variant + number of meals). Each batch is cooked once, on the day of
// its first meal, and eaten over several meal slots as long as it keeps (fridge, or freezer when available).
// Plans are scored by a weighted cost (lower is better) and optimised with simulated annealing.
//
// Cost terms (all roughly 0-1):
//  - waste: grams of perishable food left over once rounded to whole pieces/packages, plus stock that would
//    expire unused, per portion. Leftovers of long-keeping foods (rice, spices…) are not waste.
//  - season: share of seasonal produce that is out of season (only when "avoid off-season" is on).
//  - nutrition: heuristic quality per portion (protein, fibre, plants, saturated fat, salt).
//  - easiness: hands-on minutes per meal (oven/simmering time is free) + batch-cooking preference.
//  - variety: same recipe or same main protein several times.
// Hard rule (a big penalty during the search, a warning if it can't be met): at most `maxItems` different
// ingredients to buy for the proposal (spices, oils and fats, water and what the stock covers not counted).
import { getContext } from './cache';
import { leftovers, stockByFood } from './inventory';
import { pendingDemands } from './plan';
import type { AlgoWeights, Diet, FoodData, Recipe, Settings, Slot, Variant } from '#lib/types';
import {
	allowWithout,
	variantLabel,
	activeMinutesFor,
	dietAllowed,
	easinessScore,
	enumerateVariants,
	flatten,
	nutritionOfFlat,
	recipeDiet,
	type AnalysisContext
} from '#lib/analysis';
import { buyWithinDays, purchaseFor, wasteFactor, type Purchase } from '#lib/purchase';
import { addDays, daysBetween, monthOf, rng, today } from '#lib/text';
import { allocateStock, planTrips, type Demand, type ShoppingMode, type StockLot, type Trip } from '#lib/freshness';

export interface SlotRequest {
	date: string;
	slot: Slot;
	people: number;
}

export interface GenerateInput {
	slots: SlotRequest[];
	batchLevel: 0 | 1 | 2 | 3;
	avoidOffSeason: boolean;
	useInventory: boolean;
	useLeftovers: boolean;
	diet: Settings['diet'];
	freezer: boolean;
	/** Available equipment; recipes needing something else are skipped. Empty = no filter. */
	equipment: string[];
	maxActiveMinutes: number;
	weights: AlgoWeights;
	locked?: { recipeId: number; variant: Variant; meals: number }[];
	exclude?: number[];
	/** Restrict to these recipes (e.g. favourites). Empty = all main dishes. */
	only?: number[];
	/** Foods to avoid: alternatives/optional lines are used to leave them out, or the recipe is skipped. */
	disliked?: number[];
	/** At most this many different ingredients to buy (spices and oils aside); null/undefined: no limit. */
	maxItems?: number | null;
	/** One shopping trip, or as few as freshness allows (default). */
	shoppingMode?: ShoppingMode;
	/** First (or only) shopping day; default: the first day of the plan. */
	shoppingDate?: string;
	seed?: number;
	iterations?: number;
}

interface Candidate {
	idx: number;
	recipe: Recipe;
	variant: Variant;
	perPortion: Map<number, number>;
	unknown: string[];
	baseActive: number;
	quality: number;
	kcal: number | null;
	protein: number | null;
	mainProtein: number | null;
	/** Max days between cooking and the last meal. */
	span: number;
	offSeasonGrams: number;
	seasonalGrams: number;
	offSeason: string[];
	diet: Diet;
}

interface StateBatch {
	c: number;
	k: number;
	locked?: boolean;
}

interface FixedLeftover {
	recipe: Recipe;
	meals: number;
	expiresOn: string | null;
}

export interface ProposedBatch {
	recipeId: number;
	recipeName: string;
	variant: Variant;
	variantLabel: string;
	portions: number;
	meals: SlotRequest[];
	cookDate: string;
	activeMinutes: number;
	easiness: number;
	kcalPerPortion: number | null;
	proteinPerPortion: number | null;
	offSeason: string[];
	fromLeftovers: boolean;
	locked: boolean;
	keepsDays: number;
}

export interface PurchaseLine {
	foodId: number;
	name: string;
	needGrams: number;
	stockGrams: number;
	purchase: Purchase;
	wastedGrams: number;
}

export interface Proposal {
	batches: ProposedBatch[];
	scores: { total: number; waste: number; season: number; nutrition: number; easiness: number; variety: number };
	purchases: PurchaseLine[];
	wastedGrams: number;
	expiringUnused: { name: string; grams: number }[];
	inventoryUsed: { name: string; grams: number }[];
	offSeason: string[];
	activeMinutes: number;
	sessions: { date: string; recipes: string[]; activeMinutes: number }[];
	warnings: string[];
	candidates: number;
	summary: ProposalSummary;
	shoppingMode: ShoppingMode;
	/** Shopping trips: when to buy what, so everything is still fresh when cooked. */
	trips: { date: string; forDates: string[]; items: { name: string; count: number; unit: string; grams: number }[] }[];
	/** Food that would no longer be fresh on its cooking day (single shopping trip). */
	spoiled: { name: string; recipeName: string; cookDate: string; boughtOn: string; daysLate: number }[];
}

/** Overview of a proposal, shown above the details. */
export interface ProposalSummary {
	meals: number;
	portions: number;
	recipes: number;
	sessions: number;
	/** Hands-on minutes of the proposal, and if every meal were cooked separately. */
	activeMinutes: number;
	activeMinutesOneByOne: number;
	/** Average per portion, weighted by portions. */
	kcal: number | null;
	protein: number | null;
	/** Meals per diet. */
	diets: Record<Diet, number>;
	purchases: number;
	/** Different ingredients to buy for these meals, spices and oils aside. */
	items: number;
	/** The limit asked for, if any. */
	maxItems: number | null;
	trips: number;
	fromStock: number;
	leftoverMeals: number;
	wastedGrams: number;
	offSeason: number;
	firstDate: string;
	lastDate: string;
}

const PLANT_CATEGORIES = new Set(['legumes', 'fruits', 'legumineuses', 'herbes']);
/** Not counted in the "short shopping list" criterion: always in the cupboard. */
const PANTRY_CATEGORIES = new Set(['epices', 'matieres-grasses']);
export function countsAsShoppingItem(food: Pick<FoodData, 'category' | 'name'>): boolean {
	return !PANTRY_CATEGORIES.has(food.category) && !/^eau\b/i.test(food.name);
}
const PROTEIN_CATEGORIES = new Set(['viandes', 'poissons', 'oeufs', 'legumineuses', 'proteines-vegetales']);

/** Nutrition heuristic per portion: 0 = good, up to ~1 = poor. Used only to rank plans. */
function qualityCost(per: Record<string, number | null>, plantGrams: number, coverage: number): number {
	if (coverage < 0.5) return 0.3;
	const p = per.protein ?? 0;
	const f = per.fiber ?? 0;
	const sat = per.sat_fat ?? 0;
	const salt = per.salt ?? 0;
	const kcal = per.energy_kcal ?? 600;
	let c = 0;
	if (p < 18) c += ((18 - p) / 18) * 0.3;
	if (f < 7) c += ((7 - f) / 7) * 0.25;
	if (plantGrams < 200) c += ((200 - plantGrams) / 200) * 0.25;
	if (sat > 10) c += Math.min(1, (sat - 10) / 10) * 0.1;
	if (salt > 2.5) c += Math.min(1, (salt - 2.5) / 2.5) * 0.05;
	if (kcal < 350) c += Math.min(1, (350 - kcal) / 350) * 0.1;
	if (kcal > 950) c += Math.min(1, (kcal - 950) / 500) * 0.1;
	return c;
}

function buildCandidates(input: GenerateInput, ctx: AnalysisContext, month: number, stockFoods: Set<number>): Candidate[] {
	const out: Candidate[] = [];
	const exclude = new Set(input.exclude ?? []);
	const only = input.only?.length ? new Set(input.only) : null;
	const equipment = new Set(input.equipment.map((e) => e.toLowerCase()));
	const allow = allowWithout(input.disliked ?? [], ctx);
	for (const recipe of ctx.recipes.values()) {
		if (recipe.kind !== 'plat' || exclude.has(recipe.id) || !recipe.ingredients.length) continue;
		if (only && !only.has(recipe.id)) continue;
		if (equipment.size && recipe.equipment.some((e) => !equipment.has(e.toLowerCase()))) continue;
		let variants = enumerateVariants(recipe, 12, allow);
		// Also try optional lines whose food is already in stock (uses leftovers ingredients).
		const withOptional = variants.map((v) =>
			v.map((c, i) => {
				const line = recipe.ingredients[i];
				if (c >= 0 || !line.optional) return c;
				const o = line.options.findIndex((opt) => opt.foodId && stockFoods.has(opt.foodId) && (!allow || allow(opt)));
				return o;
			})
		);
		variants = [...variants, ...withOptional.filter((v, i) => v.join() !== variants[i].join())];
		for (const variant of variants) {
			const diet = recipeDiet(recipe, variant, ctx);
			if (!dietAllowed(diet, input.diet)) continue;
			const flat = flatten(recipe, variant, 1, ctx);
			// a dish that alone needs more different ingredients than allowed can't be part of the plan
			if (input.maxItems && input.maxItems > 0) {
				let n = 0;
				for (const f of flat.grams.keys()) {
					const food = ctx.foods.get(f);
					if (food && countsAsShoppingItem(food) && !stockFoods.has(f)) n++;
				}
				if (n > input.maxItems) continue;
			}
			const nut = nutritionOfFlat(flat, 1, ctx);
			let plant = 0;
			let off = 0;
			let seasonal = 0;
			const offNames: string[] = [];
			let mainProtein: number | null = null;
			let bestProt = 0;
			for (const [id, g] of flat.grams) {
				const f = ctx.foods.get(id);
				if (!f) continue;
				if (PLANT_CATEGORIES.has(f.category)) plant += g;
				if (f.season?.length) {
					seasonal += g;
					if (!f.season.includes(month)) {
						off += g;
						offNames.push(f.name);
					}
				}
				if (PROTEIN_CATEGORIES.has(f.category)) {
					const prot = (g * (f.nutrients?.protein ?? 0)) / 100;
					if (prot > bestProt) {
						bestProt = prot;
						mainProtein = id;
					}
				}
			}
			const fridge = recipe.fridgeDays ?? 1;
			const span = input.freezer && recipe.freezerDays ? Math.max(fridge, Math.min(recipe.freezerDays, 30)) : fridge;
			out.push({
				idx: out.length,
				recipe,
				variant,
				perPortion: flat.grams,
				unknown: flat.unknown,
				baseActive: activeMinutesFor(recipe, recipe.servings, ctx),
				quality: qualityCost(nut.perPortion, plant, nut.coverage),
				kcal: nut.perPortion.energy_kcal,
				protein: nut.perPortion.protein,
				mainProtein,
				span,
				offSeasonGrams: off,
				seasonalGrams: seasonal,
				offSeason: offNames,
				diet
			});
		}
	}
	return out;
}

const slotKey = (m: { date: string; slot: string }) => m.date + (m.slot === 'lunch' ? '0' : '1');

/**
 * Same recipe and variant in several batches: cook it once when a single batch can cover all those meals
 * (within its keeping time from the first one), or always when they would be cooked the same day.
 * Mutates the arrays in place; emptied batches are skipped when the result is built.
 */
function mergeDuplicateBatches(
	state: StateBatch[],
	meals: SlotRequest[][],
	portions: number[],
	candidates: Candidate[],
	batchLevel: number
) {
	const order = state.map((_, i) => i).filter((i) => meals[i].length);
	order.sort((a, b) => slotKey(meals[a][0]).localeCompare(slotKey(meals[b][0])));
	for (let x = 0; x < order.length; x++) {
		const i = order[x];
		if (!meals[i].length) continue;
		const c = candidates[state[i].c];
		for (let y = x + 1; y < order.length; y++) {
			const j = order[y];
			if (!meals[j].length || state[j].c !== state[i].c) continue;
			const first = meals[i][0].date;
			const sameDay = meals[j][0].date === first;
			const last = [...meals[i], ...meals[j]].reduce((d, m) => (m.date > d ? m.date : d), first);
			if (!sameDay && (batchLevel === 0 || daysBetween(first, last) > c.span)) continue;
			meals[i] = [...meals[i], ...meals[j]].sort((a, b) => slotKey(a).localeCompare(slotKey(b)));
			portions[i] += portions[j];
			state[i] = { ...state[i], k: state[i].k + state[j].k, locked: state[i].locked || state[j].locked };
			meals[j] = [];
			portions[j] = 0;
		}
	}
}

function activeFor(c: Candidate, portions: number): number {
	const factor = Math.max(1, portions / (c.recipe.servings || 1));
	return c.baseActive * (1 + 0.25 * (factor - 1));
}

export function generatePlan(input: GenerateInput): Proposal {
	const ctx = getContext();
	const warnings: string[] = [];
	if (!input.slots.length) throw new Error('Aucun repas à planifier');
	const slots = [...input.slots].sort((a, b) => (a.date + (a.slot === 'lunch' ? 0 : 1)).localeCompare(b.date + (b.slot === 'lunch' ? 0 : 1)));
	const month = monthOf(slots[Math.floor(slots.length / 2)].date);
	const horizonEnd = slots[slots.length - 1].date;

	// ----- Stock and freshness -----
	// Stock counts for a dish only if still good on its cooking day; fresh food is bought at most `shelfDays`
	// before it is cooked, which decides the shopping trips (or which dishes can wait, with one trip).
	const stockLots = new Map<number, StockLot[]>();
	if (input.useInventory) for (const [id, entries] of stockByFood()) stockLots.set(id, entries.map((e) => ({ grams: e.grams, expiresOn: e.expiresOn })));
	const shoppingMode: ShoppingMode = input.shoppingMode ?? 'multiple';
	const firstShop = input.shoppingDate && /^\d{4}-\d{2}-\d{2}$/.test(input.shoppingDate) ? input.shoppingDate : slots[0].date > today() ? slots[0].date : today();
	const itemCache = new Map<number, boolean>();
	const isItem = (f: number) => {
		let v = itemCache.get(f);
		if (v === undefined) {
			const food = ctx.foods.get(f);
			v = !!food && countsAsShoppingItem(food);
			itemCache.set(f, v);
		}
		return v;
	};
	const maxItems = input.maxItems && input.maxItems > 0 ? Math.floor(input.maxItems) : null;
	/** Different ingredients bought for the proposal itself (not for meals planned before). */
	const itemsToBuy = (missing: Demand[]) => {
		const out = new Set<number>();
		for (const d of missing) if (d.ref >= 0 && isItem(d.foodId)) out.add(d.foodId);
		return out;
	};
	const shelfCache = new Map<number, number | null>();
	const shelfOf = (f: number) => {
		let d = shelfCache.get(f);
		if (d === undefined) {
			const food = ctx.foods.get(f);
			d = food ? buyWithinDays(food) : null;
			shelfCache.set(f, d);
		}
		return d;
	};
	const expiringBy = addDays(horizonEnd, 1);
	// Needs of what is already planned (so new batches can share packages and stock with it).
	const baseDemands: Demand[] = [];
	for (const d of pendingDemands().demands) baseDemands.push({ ...d, ref: -1 });

	interface Fresh {
		wastedG: number;
		wasted: Map<number, number>;
		spoiledG: number;
		usedStock: number;
		needTotal: number;
		trips: Trip[];
		spoiled: ReturnType<typeof planTrips>['spoiled'];
		used: Map<number, number>;
		remaining: Map<number, StockLot[]>;
		needByFood: Map<number, number>;
		/** What must be bought, per dated need. */
		missing: Demand[];
	}
	/** `full`: also the totals per food, for the final proposal. */
	function freshness(demands: Demand[], full = false): Fresh {
		const all = baseDemands.length ? [...baseDemands, ...demands] : demands;
		const { missing, used, remaining } = allocateStock(all, stockLots);
		const { trips, spoiled } = planTrips(missing, shelfOf, shoppingMode, firstShop);
		let wastedG = 0;
		const wasted = new Map<number, number>();
		for (const t of trips)
			for (const [f, g] of t.items) {
				const food = ctx.foods.get(f);
				if (!food) continue;
				const w = purchaseFor(food, g).leftoverGrams * wasteFactor(food);
				if (w > 3) {
					wastedG += w;
					wasted.set(f, (wasted.get(f) ?? 0) + w);
				}
			}
		// stock that will expire during the plan without being used
		for (const [f, lots] of remaining)
			for (const l of lots)
				if (l.grams > 3 && l.expiresOn && l.expiresOn <= expiringBy) {
					wastedG += l.grams;
					wasted.set(f, (wasted.get(f) ?? 0) + l.grams);
				}
		let spoiledG = 0;
		for (const sp of spoiled) spoiledG += sp.grams * Math.min(1, sp.daysLate / 2);
		let usedStock = 0;
		for (const g of used.values()) usedStock += g;
		let needTotal = 0;
		const needByFood = new Map<number, number>();
		for (const d of all) {
			needTotal += d.grams;
			if (full) needByFood.set(d.foodId, (needByFood.get(d.foodId) ?? 0) + d.grams);
		}
		return { wastedG, wasted, spoiledG, usedStock, needTotal, trips, spoiled, used, remaining, needByFood, missing };
	}

	// ----- Leftover portions already cooked -----
	const fixedLeftovers: FixedLeftover[] = [];
	let remainingSlots = slots;
	if (input.useLeftovers && input.useInventory) {
		const people = slots[0].people || 1;
		for (const l of leftovers()) {
			const recipe = ctx.recipes.get(l.recipeId);
			const meals = Math.floor(l.portions / people + 0.01);
			if (!recipe || meals < 1) continue;
			fixedLeftovers.push({ recipe, meals: Math.min(meals, remainingSlots.length), expiresOn: l.expiresOn });
		}
		fixedLeftovers.sort((a, b) => (a.expiresOn ?? '9999').localeCompare(b.expiresOn ?? '9999'));
	}
	const leftoverPlacements: { fl: FixedLeftover; meals: SlotRequest[] }[] = [];
	{
		const taken = new Set<number>();
		for (const fl of fixedLeftovers) {
			const meals: SlotRequest[] = [];
			for (let i = 0; i < slots.length && meals.length < fl.meals; i++) {
				if (taken.has(i)) continue;
				if (fl.expiresOn && slots[i].date > fl.expiresOn) break;
				taken.add(i);
				meals.push(slots[i]);
			}
			if (meals.length) leftoverPlacements.push({ fl, meals });
		}
		remainingSlots = slots.filter((_, i) => !taken.has(i));
	}

	const M = remainingSlots.length;
	const candidates = buildCandidates(input, ctx, month, new Set([...stockLots.keys()]));
	if (M > 0 && !candidates.length)
		throw new Error(
			maxItems
				? `Aucune recette ne correspond aux filtres (type « plat », régime, équipement, ${maxItems} ingrédients maximum).`
				: 'Aucune recette ne correspond aux filtres (type « plat », régime, équipement).'
		);

	const preferredK = [1, 2, 3, 4][input.batchLevel];
	const slotIndexDay = remainingSlots.map((s) => daysBetween(remainingSlots[0]?.date ?? s.date, s.date));
	const totalPeople = remainingSlots.reduce((s, x) => s + x.people, 0);
	const W = input.weights;

	// Locked batches
	const locked: StateBatch[] = [];
	for (const l of input.locked ?? []) {
		let c = candidates.find((x) => x.recipe.id === l.recipeId && x.variant.join() === l.variant.join());
		if (!c) c = candidates.find((x) => x.recipe.id === l.recipeId);
		if (c) locked.push({ c: c.idx, k: Math.max(1, l.meals), locked: true });
	}
	let lockedMeals = locked.reduce((s, b) => s + b.k, 0);
	if (lockedMeals > M) {
		warnings.push('Les recettes conservées couvrent plus de repas que demandé : certaines ont été réduites.');
		let excess = lockedMeals - M;
		for (const b of locked) {
			const r = Math.min(excess, b.k - 1);
			b.k -= r;
			excess -= r;
		}
		lockedMeals = locked.reduce((s, b) => s + b.k, 0);
	}

	// ----- Placement: assign meal slots to batches -----
	type Placement = { assign: number[]; violations: number; repeats: number };
	function place(state: StateBatch[]): Placement {
		const n = state.length;
		const remaining = state.map((b) => b.k);
		const start: number[] = Array(n).fill(-1);
		const assign: number[] = [];
		let violations = 0;
		let repeats = 0;
		// recipe served at the previous slot: eating the same dish twice in a row is penalised even when it
		// comes from two different batches (otherwise splitting a batch would dodge the penalty)
		let prevRecipe = -1;
		for (let s = 0; s < M; s++) {
			let best = -1;
			let bestP = Infinity;
			for (let i = 0; i < n; i++) {
				if (remaining[i] <= 0) continue;
				const cand = candidates[state[i].c];
				let p: number;
				if (start[i] >= 0) {
					const deadline = slotIndexDay[start[i]] + cand.span;
					let avail = 0;
					for (let t = s; t < M && slotIndexDay[t] <= deadline; t++) avail++;
					p = avail - remaining[i]; // slack
					if (slotIndexDay[s] > deadline) p = -10;
				} else {
					p = 1.5 + cand.span * 0.01;
				}
				if (cand.recipe.id === prevRecipe) p += 1.2;
				if (p < bestP) {
					bestP = p;
					best = i;
				}
			}
			if (best < 0) break;
			if (start[best] < 0) start[best] = s;
			else {
				const deadline = slotIndexDay[start[best]] + candidates[state[best].c].span;
				if (slotIndexDay[s] > deadline) violations += slotIndexDay[s] - deadline;
			}
			const recipeId = candidates[state[best].c].recipe.id;
			if (recipeId === prevRecipe) repeats++;
			remaining[best]--;
			assign.push(best);
			prevRecipe = recipeId;
		}
		return { assign, violations, repeats };
	}

	interface Eval {
		cost: number;
		parts: { waste: number; season: number; nutrition: number; easiness: number; variety: number };
		/** Different ingredients to buy for the proposal. */
		items: number;
		placement: Placement;
		portions: number[];
		wasted: Map<number, number>;
	}

	function evaluate(state: StateBatch[]): Eval {
		const placement = place(state);
		const portions = state.map(() => 0);
		placement.assign.forEach((b, s) => (portions[b] += remainingSlots[s].people));

		// cooking day of each batch: its first meal
		const cookDates: (string | null)[] = state.map(() => null);
		placement.assign.forEach((b, s) => {
			if (cookDates[b] === null) cookDates[b] = remainingSlots[s].date;
		});
		const demands: Demand[] = [];
		let quality = 0;
		let active = 0;
		let overtime = 0;
		let off = 0;
		let seasonal = 0;
		state.forEach((b, i) => {
			const c = candidates[b.c];
			const p = portions[i];
			if (p > 0) for (const [f, g] of c.perPortion) demands.push({ date: cookDates[i]!, foodId: f, grams: g * p, ref: i });
			quality += c.quality * p;
			const a = activeFor(c, p);
			active += a;
			if (a > input.maxActiveMinutes) overtime += (a - input.maxActiveMinutes) / input.maxActiveMinutes;
			off += c.offSeasonGrams * p;
			seasonal += c.seasonalGrams * p;
		});

		// waste: rounding to pieces/packages per shopping trip, stock expiring unused, and food that would
		// no longer be fresh on its cooking day (only possible with a single shopping trip)
		const fr = freshness(demands);
		const wasted = fr.wasted;
		const waste =
			(fr.wastedG + fr.spoiledG * 3) / Math.max(1, totalPeople * 40) - (fr.needTotal ? (fr.usedStock / fr.needTotal) * 0.3 : 0);

		// season
		const season = input.avoidOffSeason && seasonal > 0 ? off / seasonal : 0;

		// nutrition
		const nutrition = totalPeople ? quality / totalPeople : 0;

		// easiness + batch preference
		const batches = state.length;
		let batchCost: number;
		if (input.batchLevel === 0) batchCost = state.reduce((s, b) => s + (b.k - 1), 0) * 5;
		else batchCost = (batches / Math.max(1, M)) * [0, 0.5, 1, 1.6][input.batchLevel];
		const tripCost = Math.max(0, fr.trips.length - 1) * 0.12;
		const easiness = active / Math.max(1, M) / 30 + batchCost + overtime * 0.5 + tripCost;

		// variety
		const seen = new Map<number, number>();
		const proteins = new Map<number, number>();
		let dup = 0;
		for (const b of state) {
			const c = candidates[b.c];
			seen.set(c.recipe.id, (seen.get(c.recipe.id) ?? 0) + 1);
			if (c.mainProtein) proteins.set(c.mainProtein, (proteins.get(c.mainProtein) ?? 0) + 1);
		}
		for (const n of seen.values()) if (n > 1) dup += n - 1;
		for (const n of proteins.values()) if (n > 2) dup += (n - 2) * 0.5;
		const variety = (dup + placement.repeats * 0.3) / Math.max(1, batches);

		// shopping list limit: different ingredients to buy for the proposed meals
		const items = itemsToBuy(fr.missing).size;
		const overItems = maxItems ? Math.max(0, items - maxItems) : 0;

		const cost =
			W.waste * waste +
			W.season * 1.5 * season +
			W.nutrition * nutrition +
			W.easiness * easiness +
			W.variety * variety +
			overItems * 2 +
			placement.violations * 2;
		return { cost, parts: { waste, season, nutrition, easiness, variety }, items, placement, portions, wasted };
	}

	// ----- Simulated annealing -----
	const seed = input.seed ?? Date.now();
	const rand = rng(seed);
	const pick = <T>(a: T[]): T => a[Math.floor(rand() * a.length)];
	const freeMeals = M - lockedMeals;

	function randomState(): StateBatch[] {
		const s: StateBatch[] = locked.map((b) => ({ ...b }));
		let rem = freeMeals;
		while (rem > 0) {
			const c = pick(candidates);
			const maxBySpan = Math.max(1, Math.floor((c.span + 1) * 2));
			const k = Math.min(rem, preferredK, maxBySpan);
			s.push({ c: c.idx, k });
			rem -= k;
		}
		return s;
	}

	const byFood = new Map<number, number[]>();
	for (const c of candidates) for (const f of c.perPortion.keys()) (byFood.get(f) ?? byFood.set(f, []).get(f)!).push(c.idx);

	// ingredients each candidate makes you buy (stock and pantry aside), for the shopping-list limit
	const candidateItems = candidates.map((c) => [...c.perPortion.keys()].filter((f) => isItem(f) && !stockLots.has(f)));

	function neighbour(state: StateBatch[], lastWaste: Map<number, number>, overItems: boolean): StateBatch[] {
		const s = state.map((b) => ({ ...b }));
		const free = s.map((b, i) => (b.locked ? -1 : i)).filter((i) => i >= 0);
		if (!free.length) return s;
		const r = rand();
		const i = pick(free);
		if (overItems && rand() < 0.6) {
			// too many ingredients: give this batch (or, half the time, every batch of the same recipe, so a
			// recipe can leave the plan in one move) the recipe adding the fewest new ones to the rest of the plan
			const recipeId = candidates[s[i].c].recipe.id;
			const all = rand() < 0.5;
			const targets = all ? free.filter((j) => candidates[s[j].c].recipe.id === recipeId) : [i];
			const rest = new Set<number>();
			s.forEach((b, j) => {
				if (!targets.includes(j)) for (const f of candidateItems[b.c]) rest.add(f);
			});
			let bestNew = Infinity;
			let choices: number[] = [];
			for (const c of candidates) {
				if (all && c.recipe.id === recipeId) continue;
				const n = candidateItems[c.idx].reduce((a, f) => a + (rest.has(f) ? 0 : 1), 0);
				if (n < bestNew) {
					bestNew = n;
					choices = [c.idx];
				} else if (n === bestNew) choices.push(c.idx);
			}
			if (choices.length) {
				const c = pick(choices);
				for (const j of targets) s[j].c = c;
			}
			return s;
		}
		if (r < 0.35) {
			// replace the recipe, preferably with one using a food that would otherwise be wasted
			let c: number;
			if (lastWaste.size && rand() < 0.5) {
				const foods = [...lastWaste.keys()];
				const list = byFood.get(pick(foods));
				c = list?.length ? pick(list) : pick(candidates).idx;
			} else c = pick(candidates).idx;
			s[i].c = c;
		} else if (r < 0.5) {
			const same = candidates.filter((c) => c.recipe.id === candidates[s[i].c].recipe.id);
			s[i].c = pick(same).idx;
		} else if (r < 0.7 && free.length > 1) {
			const j = pick(free.filter((x) => x !== i));
			if (s[i].k > 1) {
				s[i].k--;
				s[j].k++;
			}
		} else if (r < 0.85) {
			if (s[i].k > 1) {
				const half = Math.floor(s[i].k / 2);
				s[i].k -= half;
				s.push({ c: pick(candidates).idx, k: half });
			}
		} else if (free.length > 1) {
			const j = pick(free.filter((x) => x !== i));
			s[j].k += s[i].k;
			s.splice(i, 1);
		}
		return s;
	}

	let best: StateBatch[] = locked.map((b) => ({ ...b }));
	let bestEval = evaluate(best);
	if (freeMeals > 0) {
		const iterations = input.iterations ?? 2500;
		const restarts = 3;
		for (let r = 0; r < restarts; r++) {
			let cur = randomState();
			let curEval = evaluate(cur);
			const T0 = 0.2;
			const T1 = 0.002;
			for (let it = 0; it < iterations; it++) {
				const T = T0 * Math.pow(T1 / T0, it / iterations);
				const next = neighbour(cur, curEval.wasted, !!maxItems && curEval.items > maxItems);
				const e = evaluate(next);
				if (e.cost < curEval.cost || rand() < Math.exp((curEval.cost - e.cost) / T)) {
					cur = next;
					curEval = e;
					if (e.cost < bestEval.cost || best.length === locked.length) {
						best = next;
						bestEval = e;
					}
				}
			}
		}
	}

	// ----- Build the result -----
	const ev = bestEval;
	const batchMeals: SlotRequest[][] = best.map(() => []);
	ev.placement.assign.forEach((b, s) => batchMeals[b].push(remainingSlots[s]));
	mergeDuplicateBatches(best, batchMeals, ev.portions, candidates, input.batchLevel);

	const proposed: ProposedBatch[] = [];
	best.forEach((b, i) => {
		if (!batchMeals[i].length) return;
		const c = candidates[b.c];
		const portions = ev.portions[i];
		const active = Math.round(activeFor(c, portions));
		proposed.push({
			recipeId: c.recipe.id,
			recipeName: c.recipe.name,
			variant: c.variant,
			variantLabel: variantLabel(c.recipe, c.variant, ctx),
			portions,
			meals: batchMeals[i],
			cookDate: batchMeals[i][0].date,
			activeMinutes: active,
			easiness: easinessScore(c.baseActive),
			kcalPerPortion: c.kcal,
			proteinPerPortion: c.protein,
			offSeason: c.offSeason,
			fromLeftovers: false,
			locked: !!b.locked,
			keepsDays: c.span
		});
	});
	for (const lp of leftoverPlacements) {
		proposed.push({
			recipeId: lp.fl.recipe.id,
			recipeName: lp.fl.recipe.name,
			variant: [],
			variantLabel: 'restes',
			portions: lp.meals.reduce((s, m) => s + m.people, 0),
			meals: lp.meals,
			cookDate: lp.meals[0].date,
			activeMinutes: 0,
			easiness: 5,
			kcalPerPortion: null,
			proteinPerPortion: null,
			offSeason: [],
			fromLeftovers: true,
			locked: false,
			keepsDays: 0
		});
	}
	proposed.sort((a, b) => a.cookDate.localeCompare(b.cookDate));

	// purchases for the proposal (plus what is already planned), trip by trip
	const finalDemands: Demand[] = [];
	best.forEach((b, i) => {
		if (!batchMeals[i].length) return;
		for (const [f, g] of candidates[b.c].perPortion) finalDemands.push({ date: batchMeals[i][0].date, foodId: f, grams: g * ev.portions[i], ref: i });
	});
	const fin = freshness(finalDemands, true);
	const purchases: PurchaseLine[] = [];
	const lineByFood = new Map<number, PurchaseLine>();
	let wastedGrams = 0;
	const trips: Proposal['trips'] = [];
	for (const t of fin.trips) {
		const items: Proposal['trips'][number]['items'] = [];
		for (const [f, g] of t.items) {
			const food = ctx.foods.get(f);
			if (!food) continue;
			const pur = purchaseFor(food, g);
			const w = pur.leftoverGrams * wasteFactor(food);
			items.push({ name: food.name, count: pur.count, unit: pur.unit, grams: pur.buyGrams });
			const line = lineByFood.get(f);
			if (line) {
				line.purchase = {
					buyGrams: line.purchase.buyGrams + pur.buyGrams,
					count: line.purchase.unit === pur.unit ? line.purchase.count + pur.count : line.purchase.buyGrams + pur.buyGrams,
					unit: line.purchase.unit === pur.unit ? pur.unit : 'g',
					leftoverGrams: line.purchase.leftoverGrams + pur.leftoverGrams
				};
				line.wastedGrams += w > 3 ? w : 0;
			} else {
				const l: PurchaseLine = { foodId: f, name: food.name, needGrams: fin.needByFood.get(f) ?? g, stockGrams: fin.used.get(f) ?? 0, purchase: pur, wastedGrams: w > 3 ? w : 0 };
				lineByFood.set(f, l);
				purchases.push(l);
			}
			wastedGrams += w > 3 ? w : 0;
		}
		items.sort((a, b) => a.name.localeCompare(b.name));
		trips.push({ date: t.date, forDates: t.forDates, items });
	}
	const inventoryUsed: { name: string; grams: number }[] = [];
	for (const [f, g] of fin.used) if (g > 0) inventoryUsed.push({ name: ctx.foods.get(f)?.name ?? '?', grams: g });
	const expiringUnused: { name: string; grams: number }[] = [];
	for (const [f, lots] of fin.remaining) {
		const unused = lots.filter((l) => l.expiresOn && l.expiresOn <= expiringBy).reduce((x, l) => x + l.grams, 0);
		if (unused > 3) {
			expiringUnused.push({ name: ctx.foods.get(f)?.name ?? '?', grams: unused });
			wastedGrams += unused;
		}
	}
	const spoiled: Proposal['spoiled'] = fin.spoiled
		.filter((sp) => sp.ref >= 0)
		.map((sp) => ({
			name: ctx.foods.get(sp.foodId)?.name ?? '?',
			recipeName: candidates[best[sp.ref].c].recipe.name,
			cookDate: sp.date,
			boughtOn: sp.boughtOn,
			daysLate: sp.daysLate
		}));
	if (spoiled.length)
		warnings.push(
			`Avec une seule session de courses, certains produits ne seront plus frais : ${[...new Set(spoiled.map((x) => `${x.name} (${x.recipeName})`))].join(', ')}.`
		);
	const boughtItems = itemsToBuy(fin.missing);
	if (maxItems && boughtItems.size > maxItems)
		warnings.push(
			`Impossible de rester à ${maxItems} ingrédients avec ces repas : il en faut ${boughtItems.size} (hors épices et huiles). Augmentez la limite, planifiez moins de repas ou plus de batch cooking.`
		);
	purchases.sort((a, b) => b.wastedGrams - a.wastedGrams || a.name.localeCompare(b.name));

	const sessionsMap = new Map<string, { date: string; recipes: string[]; activeMinutes: number }>();
	for (const b of proposed) {
		if (b.fromLeftovers) continue;
		const s = sessionsMap.get(b.cookDate) ?? { date: b.cookDate, recipes: [], activeMinutes: 0 };
		s.recipes.push(b.recipeName);
		s.activeMinutes += b.activeMinutes;
		sessionsMap.set(b.cookDate, s);
	}
	if (ev.placement.violations > 0)
		warnings.push('Certains repas sont prévus après la durée de conservation conseillée : pensez à congeler ou à cuisiner plus tard.');
	const unknown = new Set(best.flatMap((b) => candidates[b.c].unknown));
	if (unknown.size) warnings.push(`Quantités inconnues (non comptées dans les courses) : ${[...unknown].join(', ')}`);

	// ----- Summary -----
	const diets: Record<Diet, number> = { vegan: 0, vegetarian: 0, fish: 0, meat: 0 };
	let kcalSum = 0;
	let kcalPortions = 0;
	let protSum = 0;
	let oneByOne = 0;
	best.forEach((b, i) => {
		const c = candidates[b.c];
		const meals = batchMeals[i];
		if (!meals.length) return;
		diets[c.diet] += meals.length;
		const p = ev.portions[i];
		if (c.kcal !== null) {
			kcalSum += c.kcal * p;
			protSum += (c.protein ?? 0) * p;
			kcalPortions += p;
		}
		for (const m of meals) oneByOne += activeFor(c, m.people);
	});
	const leftoverMeals = leftoverPlacements.reduce((s, lp) => s + lp.meals.length, 0);
	const summary: ProposalSummary = {
		meals: slots.length,
		portions: slots.reduce((s, x) => s + x.people, 0),
		recipes: new Set(proposed.filter((b) => !b.fromLeftovers).map((b) => b.recipeId)).size,
		sessions: sessionsMap.size,
		activeMinutes: proposed.reduce((s, b) => s + b.activeMinutes, 0),
		activeMinutesOneByOne: Math.round(oneByOne),
		kcal: kcalPortions ? kcalSum / kcalPortions : null,
		protein: kcalPortions ? protSum / kcalPortions : null,
		diets,
		purchases: purchases.length,
		items: boughtItems.size,
		maxItems,
		trips: trips.length,
		fromStock: inventoryUsed.length,
		leftoverMeals,
		wastedGrams,
		offSeason: new Set(proposed.flatMap((b) => b.offSeason)).size,
		firstDate: slots[0].date,
		lastDate: slots[slots.length - 1].date
	};

	const toScore = (x: number) => Math.max(0, Math.min(100, Math.round(100 * Math.exp(-Math.max(0, x) * 1.2))));
	return {
		batches: proposed,
		scores: {
			total: toScore(ev.cost / 3),
			waste: toScore(ev.parts.waste),
			season: toScore(ev.parts.season * 2),
			nutrition: toScore(ev.parts.nutrition * 2),
			easiness: toScore(ev.parts.easiness / 1.5),
			variety: toScore(ev.parts.variety * 2)
		},
		purchases,
		wastedGrams,
		expiringUnused,
		inventoryUsed,
		offSeason: [...new Set(proposed.flatMap((b) => b.offSeason))],
		activeMinutes: proposed.reduce((s, b) => s + b.activeMinutes, 0),
		sessions: [...sessionsMap.values()].sort((a, b) => a.date.localeCompare(b.date)),
		warnings,
		candidates: candidates.length,
		summary,
		shoppingMode,
		trips,
		spoiled
	};
}

// ---------- "What can I cook with what I have?" ----------

export interface StockMatch {
	recipeId: number;
	name: string;
	kind: Recipe['kind'];
	variant: Variant;
	variantLabel: string;
	coverage: number;
	usesExpiring: string[];
	missing: string[];
	activeMinutes: number;
}

export function rankByStock(options: { diet: Settings['diet']; soonDays?: number; disliked?: number[] } = { diet: 'any' }): StockMatch[] {
	const ctx = getContext();
	const allow = allowWithout(options.disliked ?? [], ctx);
	const stock = stockByFood();
	const soon = addDays(new Date().toISOString().slice(0, 10), options.soonDays ?? 3);
	const results: StockMatch[] = [];
	for (const recipe of ctx.recipes.values()) {
		if (recipe.kind === 'composant' || !recipe.ingredients.length) continue;
		let best: StockMatch | null = null;
		for (const variant of enumerateVariants(recipe, 8, allow)) {
			if (!dietAllowed(recipeDiet(recipe, variant, ctx), options.diet)) continue;
			const flat = flatten(recipe, variant, recipe.servings, ctx);
			let total = 0;
			let covered = 0;
			const missing: string[] = [];
			const expiring: string[] = [];
			for (const [f, g] of flat.grams) {
				const food = ctx.foods.get(f);
				if (!food) continue;
				// pantry staples (spices, oil, salt) barely matter
				const weight = food.shelfDays === null && ['epices', 'matieres-grasses', 'condiments'].includes(food.category) ? 0.1 : 1;
				const entries = stock.get(f) ?? [];
				const have = entries.reduce((s, e) => s + e.grams, 0);
				total += g * weight;
				covered += Math.min(g, have) * weight;
				if (have < g * 0.9 && weight === 1) missing.push(food.name);
				if (entries.some((e) => e.expiresOn && e.expiresOn <= soon)) expiring.push(food.name);
			}
			const coverage = total ? covered / total : 0;
			const m: StockMatch = {
				recipeId: recipe.id,
				name: recipe.name,
				kind: recipe.kind,
				variant,
				variantLabel: variantLabel(recipe, variant, ctx),
				coverage,
				usesExpiring: expiring,
				missing,
				activeMinutes: recipe.activeMinutes + flat.subActiveMinutes
			};
			if (!best || m.coverage + m.usesExpiring.length * 0.1 > best.coverage + best.usesExpiring.length * 0.1) best = m;
		}
		if (best && best.coverage > 0) results.push(best);
	}
	return results.sort((a, b) => b.coverage + b.usesExpiring.length * 0.1 - (a.coverage + a.usesExpiring.length * 0.1));
}
