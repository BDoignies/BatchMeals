import { beforeAll, describe, expect, it } from 'vitest';
import { freshDb } from './setup';
import { getContext } from '../src/lib/server/cache';
import { allRecipes } from '../src/lib/server/recipes';
import { recipeNutrition, summarize, recipeDiets, flatten } from '../src/lib/analysis';
import { generatePlan, rankByStock } from '../src/lib/server/recommender';
import { addInventory } from '../src/lib/server/inventory';
import { createBatch } from '../src/lib/server/plan';
import { generateShopping, listShopping } from '../src/lib/server/shopping';
import { DEFAULT_SETTINGS } from '../src/lib/constants';
import { addDays, today } from '../src/lib/text';
import { importCsv, importJson } from '../src/lib/server/importer';

beforeAll(() => freshDb());

describe('seed data', () => {
	it('loads recipes with every ingredient linked', () => {
		const recipes = allRecipes();
		expect(recipes.length).toBeGreaterThanOrEqual(20);
		const unlinked = recipes.flatMap((r) =>
			r.ingredients.flatMap((l) => l.options.filter((o) => !o.foodId && !o.recipeId).map((o) => `${r.name}: ${o.name}`))
		);
		expect(unlinked).toEqual([]);
	});
	it('computes plausible nutrition', () => {
		const ctx = getContext();
		const curry = allRecipes().find((r) => r.name === 'Curry de pois chiches')!;
		const n = recipeNutrition(curry, null, curry.servings, ctx);
		expect(n.coverage).toBeGreaterThan(0.9);
		expect(n.perPortion.energy_kcal!).toBeGreaterThan(350);
		expect(n.perPortion.energy_kcal!).toBeLessThan(900);
		expect(n.perPortion.protein!).toBeGreaterThan(10);
		expect(n.perPortion.vit_c).not.toBeNull();
		// sub-recipe (rice) is flattened
		const flat = flatten(curry, null, 4, ctx);
		expect(flat.subRecipes.size).toBe(1);
	});
	it('derives diets from choices', () => {
		const ctx = getContext();
		const chili = allRecipes().find((r) => r.name === 'Chili')!;
		expect(recipeDiets(chili, ctx)).toEqual({ min: 'vegan', default: 'meat' });
		const bowl = allRecipes().find((r) => r.name === 'Bowl croustillant')!;
		const s = summarize(bowl, ctx, 12);
		expect(s.diet).toBe('meat');
		expect(s.minDiet).toBe('vegetarian'); // tofu option, but eggs in the breading
		expect(s.totalActiveMinutes).toBeGreaterThan(bowl.activeMinutes);
	});
	it('flags off-season produce', () => {
		const ctx = getContext();
		const rata = allRecipes().find((r) => r.name === 'Ratatouille')!;
		expect(summarize(rata, ctx, 12).offSeason.length).toBeGreaterThan(2);
		expect(summarize(rata, ctx, 8).offSeason).toEqual([]);
	});
});

describe('recommender', () => {
	const start = addDays(today(), 1);
	const slots = Array.from({ length: 5 }, (_, d) => [
		{ date: addDays(start, d), slot: 'lunch' as const, people: 2 },
		{ date: addDays(start, d), slot: 'dinner' as const, people: 2 }
	]).flat();
	const base = {
		slots,
		batchLevel: 2 as const,
		avoidOffSeason: true,
		useInventory: true,
		useLeftovers: true,
		diet: 'any' as const,
		freezer: false,
		equipment: [],
		maxActiveMinutes: 60,
		weights: DEFAULT_SETTINGS.weights,
		seed: 42,
		iterations: 1500
	};
	it('covers every slot, within shelf life', () => {
		const p = generatePlan(base);
		const meals = p.batches.flatMap((b) => b.meals);
		expect(meals).toHaveLength(10);
		expect(p.batches.length).toBeLessThan(10);
		const ctx = getContext();
		for (const b of p.batches) {
			const r = ctx.recipes.get(b.recipeId)!;
			expect(r.kind).toBe('plat');
		}
		expect(p.scores.total).toBeGreaterThan(0);
		console.log(p.batches.map((b) => `${b.cookDate} ${b.recipeName} [${b.variantLabel}] x${b.meals.length}`).join('\n'), '\nwaste g:', Math.round(p.wastedGrams), p.scores);
	});
	it('respects diet filters', () => {
		const p = generatePlan({ ...base, diet: 'vegan' });
		const ctx = getContext();
		for (const b of p.batches) expect(recipeDiets(ctx.recipes.get(b.recipeId)!, ctx).min).toBe('vegan');
	});
	it('no batch cooking means one meal per batch', () => {
		const p = generatePlan({ ...base, batchLevel: 0, slots: slots.slice(0, 4) });
		expect(p.batches.every((b) => b.meals.length === 1)).toBe(true);
	});
	it('uses expiring stock', () => {
		const ctx = getContext();
		const leek = [...ctx.foods.values()].find((f) => f.name === 'Poireau')!;
		addInventory({ foodId: leek.id, quantity: 4, unit: 'pc', expiresOn: addDays(today(), 2) });
		const p = generatePlan({ ...base, slots: slots.slice(0, 4) });
		expect(p.inventoryUsed.some((i) => i.name === 'Poireau')).toBe(true);
		const ranked = rankByStock({ diet: 'any' });
		expect(ranked[0].usesExpiring).toContain('Poireau');
	});
});

describe('shopping list', () => {
	it('rounds to packages and subtracts stock', () => {
		const ctx = getContext();
		const curry = allRecipes().find((r) => r.name === 'Curry de pois chiches')!;
		createBatch({ recipeId: curry.id, meals: [{ date: addDays(today(), 1), slot: 'dinner', people: 2 }, { date: addDays(today(), 2), slot: 'lunch', people: 2 }] });
		generateShopping();
		const list = listShopping();
		const coco = list.find((i) => i.label === 'Lait de coco');
		expect(coco).toMatchObject({ quantity: 1, unit: 'pkg' });
		const leek = list.find((i) => i.label === 'Poireau');
		expect(leek).toBeUndefined();
		expect(ctx.foods.size).toBeGreaterThan(100);
	});
});

describe('imports', () => {
	it('imports JSON with string and structured ingredients', () => {
		const res = importJson(JSON.stringify({ recipes: [{ name: 'Test', servings: 2, ingredients: ['200 g carottes', { label: 'Protéine', options: [{ food: 'poulet', quantity: 200, unit: 'g' }, { food: 'tofu', quantity: 200, unit: 'g' }] }], steps: ['a'] }] }));
		expect(res.recipes[0].recipe.ingredients[1].options).toHaveLength(2);
		expect(res.recipes[0].recipe.ingredients[1].options.every((o) => o.foodId)).toBe(true);
	});
	it('imports CSV', () => {
		const csv = 'nom;portions;actif;ingredients;etapes\n"Salade";2;10 min;"1 laitue\n2 tomates\n1 portion @Vinaigrette moutarde";"Laver\nMélanger"\n';
		const res = importCsv(csv);
		expect(res[0].recipe.name).toBe('Salade');
		expect(res[0].recipe.ingredients).toHaveLength(3);
		expect(res[0].recipe.ingredients[2].options[0].recipeId).toBeTruthy();
		expect(res[0].recipe.steps).toEqual(['Laver', 'Mélanger']);
	});
});

describe('relinking', () => {
	it('links raw ingredient names when a food is created or gets an alias', async () => {
		const { createRecipe, getRecipe } = await import('../src/lib/server/recipes');
		const { createFood, updateFood, getFood } = await import('../src/lib/server/foods');
		const { relinkToFood } = await import('../src/lib/server/relink');
		const { emptyRecipe } = await import('../src/lib/textformat');
		const rid = createRecipe({
			...emptyRecipe(),
			name: 'Test relink',
			ingredients: [
				{ label: null, optional: false, options: [{ foodId: null, name: 'topinambours', quantity: 300, unit: 'g', note: null }] },
				{ label: null, optional: false, options: [{ foodId: null, name: 'ras el hanout', quantity: 1, unit: 'cc', note: null }] }
			]
		});
		const fid = createFood({ name: 'Topinambour', aliases: [], ciqualCode: null, category: 'legumes', diet: 'vegan', pieceName: null, pieceWeight: null, density: null, soldBy: 'weight', packageQty: null, packageUnit: null, shelfDays: 10, season: [], nutrition: null, needsReview: false } as never);
		expect(relinkToFood(fid)).toBe(1); // plural matched by the parser
		const sid = createFood({ name: 'Mélange marocain', aliases: [], ciqualCode: null, category: 'epices', diet: 'vegan', pieceName: null, pieceWeight: null, density: 0.5, soldBy: 'package', packageQty: 40, packageUnit: 'g', shelfDays: 365, season: [], nutrition: null, needsReview: false } as never);
		expect(relinkToFood(sid)).toBe(0);
		updateFood(sid, { ...getFood(sid)!, aliases: ['ras el hanout'] });
		expect(relinkToFood(sid)).toBe(1);
		const r = getRecipe(rid)!;
		expect(r.ingredients.map((l) => l.options[0].foodId)).toEqual([fid, sid]);
	});
});
