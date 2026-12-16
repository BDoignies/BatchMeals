import { beforeEach, describe, expect, it } from 'vitest';
import { freshDb } from './setup';
import { getContext } from '../src/lib/server/cache';
import { allRecipes, createRecipe, getRecipe } from '../src/lib/server/recipes';
import { createFood, findFoodByName, getFood, updateFood } from '../src/lib/server/foods';
import { saveSettings } from '../src/lib/server/settings';
import { generatePlan } from '../src/lib/server/recommender';
import { addAliasAndLink, addHomemadeAlternatives, mergeFood } from '../src/lib/server/relink';
import { addInventory, listInventory } from '../src/lib/server/inventory';
import { addShopping, listShopping } from '../src/lib/server/shopping';
import { getSettings } from '../src/lib/server/settings';
import { unlinkedIngredients } from '../src/lib/server/recipes';
import { createBatch, getBatch, mergeDuplicateBatches, pendingNeeds } from '../src/lib/server/plan';
import { completeSession, sessionDetail, upcomingSessions } from '../src/lib/server/sessions';
import { dislikedIn, flatten, optionLabel, preferredVariant } from '../src/lib/analysis';
import { cookPlan, schedule, stepDurations } from '../src/lib/cooking';
import { emptyRecipe } from '../src/lib/textformat';
import { DEFAULT_SETTINGS } from '../src/lib/constants';
import { addDays, daysBetween, today } from '../src/lib/text';

const recipe = (name: string) => allRecipes().find((r) => r.name === name)!;
const food = (name: string) => findFoodByName(name)!;
function slots(n: number) {
	const out = [];
	for (let i = 0; out.length < n; i++) out.push({ date: addDays(today(), 1 + Math.floor(i / 2)), slot: (i % 2 ? 'dinner' : 'lunch') as 'lunch' | 'dinner', people: 2 });
	return out;
}
function input(extra: Record<string, unknown> = {}) {
	return {
		slots: slots(12),
		batchLevel: 1 as const,
		avoidOffSeason: true,
		useInventory: false,
		useLeftovers: false,
		diet: 'any' as const,
		freezer: false,
		equipment: [],
		maxActiveMinutes: 90,
		weights: DEFAULT_SETTINGS.weights,
		seed: 7,
		...extra
	};
}

describe('disliked ingredients', () => {
	beforeEach(() => freshDb());

	it('switches alternatives, including inside sub-recipes', () => {
		const chicken = food('Filet de poulet').id;
		saveSettings({ dislikedFoods: [chicken] });
		const ctx = getContext();
		const poulet = recipe('Poulet croustillant');
		expect(dislikedIn(poulet, null, [chicken], ctx)).toEqual(['Filet de poulet']);
		const v = preferredVariant(poulet, [chicken], ctx);
		expect(dislikedIn(poulet, v, [chicken], ctx)).toEqual([]);
		// the bowl uses "Poulet croustillant" as a sub-recipe: it is made with tofu
		const bowl = recipe('Bowl croustillant');
		const flat = flatten(bowl, null, 2, ctx);
		expect(flat.grams.has(chicken)).toBe(false);
		expect(flat.grams.has(food('Tofu ferme').id)).toBe(true);
	});

	it('never proposes a disliked food', () => {
		const egg = food('Œuf').id;
		const lentils = food('Lentilles vertes').id;
		const p = generatePlan(input({ disliked: [egg, lentils] }));
		expect(p.batches.length).toBeGreaterThan(0);
		const ctx = getContext();
		for (const b of p.batches) {
			const flat = flatten(ctx.recipes.get(b.recipeId)!, b.variant, 1, ctx);
			expect(flat.grams.has(egg), b.recipeName).toBe(false);
			expect(flat.grams.has(lentils), b.recipeName).toBe(false);
		}
		expect(p.summary.meals).toBe(12);
		expect(p.summary.recipes).toBeGreaterThan(0);
		expect(Object.values(p.summary.diets).reduce((a, b) => a + b, 0)).toBe(12);
	});
});

describe('homemade ingredients and cooking plan', () => {
	beforeEach(() => freshDb());

	it('adds the homemade version as an alternative and cooks it first', () => {
		// "Pâte brisée" bought, or made at home
		const pate = food('Pâte brisée');
		const homemade = createRecipe({
			...emptyRecipe(),
			name: 'Pâte brisée maison',
			kind: 'composant',
			servings: 1,
			activeMinutes: 10,
			passiveMinutes: 30,
			ingredients: [
				{ label: null, optional: false, options: [{ foodId: food('Farine de blé').id, quantity: 200, unit: 'g' }] },
				{ label: null, optional: false, options: [{ foodId: food('Beurre').id, quantity: 100, unit: 'g' }] }
			],
			steps: ['Sabler la farine et le beurre.', 'Laisser reposer 30 min au frais.']
		});
		updateFood(pate.id, { ...getFood(pate.id)!, homemadeRecipeId: homemade });
		const changed = addHomemadeAlternatives(null, pate.id);
		const quiche = recipe('Quiche');
		expect(changed).toContain(quiche.id);
		expect(addHomemadeAlternatives(null, pate.id)).toEqual([]); // idempotent
		expect(changed).not.toContain(homemade); // never inside itself

		const ctx = getContext();
		const q = ctx.recipes.get(quiche.id)!;
		const li = q.ingredients.findIndex((l) => l.options.some((o) => o.recipeId === homemade));
		const line = q.ingredients[li];
		expect(optionLabel(line, 0, ctx)).toContain('(acheté)');
		expect(optionLabel(line, 1, ctx)).toContain('(fait maison)');

		const variant = q.ingredients.map((l, i) => (i === li ? 1 : l.optional ? -1 : 0));
		const flat = flatten(q, variant, q.servings, ctx);
		expect(flat.grams.has(food('Beurre').id)).toBe(true);
		expect(flat.grams.has(pate.id)).toBe(false);

		const sections = cookPlan([{ recipe: q, variant, portions: q.servings }], ctx);
		expect(sections.map((s) => s.name)).toEqual(['Pâte brisée maison', 'Quiche']);
		expect(sections[0].isSub).toBe(true);
		expect(sections[0].usedBy).toEqual(['Quiche']);
		expect(sections[0].ingredients.map((i) => i.name)).toEqual(['Farine de blé', 'Beurre']);
		const sch = schedule(sections);
		expect(sch.order[0].name).toBe('Pâte brisée maison');
		expect(sch.totalMinutes).toBeGreaterThanOrEqual(sch.activeMinutes);

		// new recipes using the ingredient get the alternative too
		const tarte = createRecipe({
			...emptyRecipe(),
			name: 'Tarte test',
			ingredients: [{ label: null, optional: false, options: [{ foodId: pate.id, quantity: 1, unit: 'pc' }] }]
		});
		addHomemadeAlternatives([tarte]);
		const opts = getRecipe(tarte)!.ingredients[0].options;
		expect(opts[1]).toMatchObject({ recipeId: homemade, quantity: 1, unit: 'portion' });
	});

	it('finds timer durations in steps', () => {
		expect(stepDurations('Cuire 25 min à 200 °C')).toEqual([25]);
		expect(stepDurations('Laisser mijoter 1 h 30, puis 10 à 12 minutes à découvert')).toEqual([90, 12]);
		expect(stepDurations('Préchauffer le four à 220 °C.')).toEqual([]);
	});
});

describe('cooking sessions', () => {
	beforeEach(() => freshDb());

	it('groups batches by cooking day and completes them together', () => {
		const day = addDays(today(), 2);
		const a = createBatch({ recipeId: recipe('Velouté de potiron').id, meals: [{ date: day, slot: 'dinner', people: 2 }, { date: addDays(day, 1), slot: 'lunch', people: 2 }] });
		const b = createBatch({ recipeId: recipe('Bowl croustillant').id, meals: [{ date: day, slot: 'lunch', people: 2 }] });
		createBatch({ recipeId: recipe('Taboulé').id, meals: [{ date: addDays(day, 3), slot: 'lunch', people: 2 }] });
		const sessions = upcomingSessions();
		expect(sessions.map((s) => s.date)).toEqual([day, addDays(day, 3)]);
		expect(sessions[0].batches.map((x) => x.id).sort()).toEqual([a, b].sort());
		expect(sessions[0].isBatch).toBe(true);
		expect(sessions[0].subRecipes).toEqual(expect.arrayContaining(['Riz basmati', 'Poulet croustillant']));

		const detail = sessionDetail(day);
		expect(detail.needs.length).toBeGreaterThan(5);
		expect(pendingNeeds().grams.size).toBeGreaterThan(0);

		expect(completeSession(day, false)).toBe(2);
		expect(getBatch(a)!.cooked).toBe(true);
		expect(getBatch(b)!.cooked).toBe(true);
		expect(upcomingSessions().map((s) => s.date)).toEqual([addDays(day, 3)]);
	});
});

describe('homemade by default', () => {
	beforeEach(() => freshDb());
	it('starts from the homemade version once an ingredient is linked', () => {
		const pate = food('Pâte brisée');
		const homemade = createRecipe({
			...emptyRecipe(),
			name: 'Pâte maison',
			kind: 'composant',
			servings: 1,
			ingredients: [{ label: null, optional: false, options: [{ foodId: food('Farine de blé').id, quantity: 200, unit: 'g' }] }]
		});
		updateFood(pate.id, { ...getFood(pate.id)!, homemadeRecipeId: homemade });
		addHomemadeAlternatives(null, pate.id);
		const ctx = getContext();
		const q = ctx.recipes.get(recipe('Quiche').id)!;
		const li = q.ingredients.findIndex((l) => l.options.some((o) => o.recipeId === homemade));
		expect(preferredVariant(q, [], ctx)[li]).toBe(1);
		// unless the homemade one contains something you don't like
		expect(preferredVariant(q, [food('Farine de blé').id], ctx)[li]).toBe(0);
		// a dish added to the plan by hand is cooked with it
		const id = createBatch({ recipeId: q.id, meals: [{ date: addDays(today(), 1), slot: 'dinner', people: 2 }] });
		expect(getBatch(id)!.variant[li]).toBe(1);
	});
});

describe('duplicate batches', () => {
	beforeEach(() => freshDb());

	it('never proposes the same dish in two batches that one cooking could cover', () => {
		const ctx = getContext();
		for (let seed = 1; seed <= 25; seed++) {
			for (const batchLevel of [1, 2] as const) {
				const p = generatePlan(input({ seed, batchLevel, slots: slots(14).map((s) => ({ ...s, people: 1 })) }));
				const batches = p.batches.filter((b) => !b.fromLeftovers);
				for (let i = 0; i < batches.length; i++)
					for (let j = i + 1; j < batches.length; j++) {
						const a = batches[i];
						const b = batches[j];
						if (a.recipeId !== b.recipeId || a.variant.join() !== b.variant.join()) continue;
						const r = ctx.recipes.get(a.recipeId)!;
						const first = a.cookDate < b.cookDate ? a.cookDate : b.cookDate;
						const last = [...a.meals, ...b.meals].reduce((d, m) => (m.date > d ? m.date : d), first);
						const msg = `seed ${seed} level ${batchLevel}: ${r.name} ${a.cookDate} / ${b.cookDate}`;
						expect(a.cookDate, msg).not.toBe(b.cookDate);
						expect(daysBetween(first, last), msg).toBeGreaterThan(r.fridgeDays ?? 1);
					}
				const total = batches.reduce((s, b) => s + b.meals.length, 0);
				expect(total).toBe(14);
			}
		}
	}, 30_000);

	it('adds a dish to the batch already planned when it keeps long enough', () => {
		const soup = recipe('Soupe poireaux pommes de terre');
		const d0 = addDays(today(), 1);
		const a = createBatch({ recipeId: soup.id, meals: [{ date: d0, slot: 'lunch', people: 2 }] });
		const b = createBatch({ recipeId: soup.id, meals: [{ date: addDays(d0, 1), slot: 'dinner', people: 2 }] });
		expect(mergeDuplicateBatches([b]).get(b)).toBe(a);
		expect(getBatch(b)).toBeUndefined();
		expect(getBatch(a)!.portions).toBe(4);
		// too far away: cooked again
		const c = createBatch({ recipeId: soup.id, meals: [{ date: addDays(d0, 10), slot: 'dinner', people: 2 }] });
		expect(mergeDuplicateBatches([c]).get(c)).toBe(c);
	});
});

describe('alternatives inside sub-recipes', () => {
	beforeEach(() => freshDb());
	it('lists the depth-1 choices and makes the dish follow them', async () => {
		const { recipeDiet, subRecipesWithChoices, withSubChoices } = await import('../src/lib/analysis');
		const ctx = getContext();
		const bowl = recipe('Bowl croustillant');
		const subs = subRecipesWithChoices(bowl, null, ctx);
		expect(subs.map((s) => s.recipe.name)).toEqual(['Poulet croustillant']);
		const sub = subs[0];
		const li = sub.recipe.ingredients.findIndex((l) => l.options.length > 1);
		expect(recipeDiet(bowl, null, ctx)).toBe('meat');
		const tofu = sub.recipe.ingredients[li].options.findIndex((o) => o.foodId === food('Tofu ferme').id);
		const chosen = withSubChoices(ctx, { [sub.recipe.id]: sub.variant.map((x, j) => (j === li ? tofu : x)) });
		expect(recipeDiet(bowl, null, chosen)).toBe('vegetarian');
		expect(flatten(bowl, null, 2, chosen).grams.has(food('Tofu ferme').id)).toBe(true);
		expect(flatten(bowl, null, 2, ctx).grams.has(food('Tofu ferme').id)).toBe(false);
	});
});

describe('same ingredient under another name', () => {
	beforeEach(() => freshDb());
	const newFood = (name: string) =>
		createFood({ name, aliases: ['eau du robinet'], ciqualCode: null, category: 'autre', diet: 'vegan', pieceName: null, pieceWeight: null, density: null, soldBy: 'weight', packageQty: null, packageUnit: null, shelfDays: null, season: [], nutrition: null, needsReview: true } as never);
	it('merges a food into another one everywhere', () => {
		const water = newFood('Water');
		const carrot = food('Carotte');
		const r = createRecipe({
			...emptyRecipe(),
			name: 'Bouillon',
			servings: 2,
			ingredients: [
				{ label: null, optional: false, options: [{ foodId: water, quantity: 500, unit: 'ml' }] },
				{ label: null, optional: false, options: [{ foodId: null, name: 'Water', quantity: 1, unit: 'l' }] }
			]
		} as never);
		addInventory({ foodId: water, quantity: 1, unit: 'l' } as never);
		addShopping('Water', water, 1, 'l');
		saveSettings({ dislikedFoods: [water] });
		const res = mergeFood(water, carrot.id);
		expect(res.recipes).toBe(1);
		expect(res.linked).toBe(1);
		expect(getFood(water)).toBeUndefined();
		expect(getRecipe(r)!.ingredients.map((l) => l.options[0].foodId)).toEqual([carrot.id, carrot.id]);
		expect(getFood(carrot.id)!.aliases).toEqual(expect.arrayContaining(['Water', 'eau du robinet']));
		expect(findFoodByName('water')?.id).toBe(carrot.id);
		expect(listInventory().some((i) => i.foodId === carrot.id)).toBe(true);
		expect(listShopping().find((s) => s.foodId === carrot.id)?.label).toBe('Carotte');
		expect(getSettings().dislikedFoods).toEqual([carrot.id]);
		expect(() => mergeFood(carrot.id, carrot.id)).toThrow();
	});
	it('links an unlinked name to a food', () => {
		const r = createRecipe({
			...emptyRecipe(),
			name: 'Soupe test',
			servings: 2,
			ingredients: [{ label: null, optional: false, options: [{ foodId: null, name: 'carottes nouvelles bio', quantity: 2, unit: 'pc' }] }]
		} as never);
		expect(unlinkedIngredients().some((u) => u.name === 'carottes nouvelles bio')).toBe(true);
		expect(addAliasAndLink(food('Carotte').id, 'carottes nouvelles bio')).toBe(1);
		expect(getRecipe(r)!.ingredients[0].options[0].foodId).toBe(food('Carotte').id);
		expect(getFood(food('Carotte').id)!.aliases).toContain('carottes nouvelles bio');
		expect(unlinkedIngredients().some((u) => u.name === 'carottes nouvelles bio')).toBe(false);
	});
});
