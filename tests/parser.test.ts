import { describe, expect, it } from 'vitest';
import { parseQuantity, parseOption, splitNote } from '../src/lib/ingredient-parser';
import { parseRecipeText, recipeToText } from '../src/lib/textformat';
import { describeQuantity, toGrams } from '../src/lib/units';
import { parseDuration, pluralize } from '../src/lib/text';

const foods = [
	{ id: 1, name: 'Carotte', aliases: ['carottes'] },
	{ id: 2, name: "Huile d'olive", aliases: ['huile'] },
	{ id: 3, name: 'Huile de sésame', aliases: [] },
	{ id: 4, name: 'Filet de poulet', aliases: ['poulet'] },
	{ id: 5, name: 'Tofu ferme', aliases: ['tofu'] },
	{ id: 6, name: 'Ail', aliases: ["gousse d'ail"] },
	{ id: 7, name: 'Pois chiches (conserve)', aliases: ['pois chiches'] },
	{ id: 8, name: 'Jus de citron', aliases: [] },
	{ id: 9, name: 'Citron', aliases: [] },
	{ id: 10, name: 'Beurre', aliases: [] }
];
const ctx = { foods, recipes: [{ id: 100, name: 'Riz basmati' }] };

describe('quantities', () => {
	it('parses numbers, fractions and units', () => {
		expect(parseQuantity('200 g de carottes')).toEqual({ quantity: 200, unit: 'g', rest: 'carottes' });
		expect(parseQuantity("2 c. à soupe d'huile d'olive")).toMatchObject({ quantity: 2, unit: 'cs', rest: "huile d'olive" });
		expect(parseQuantity('1/2 oignon')).toMatchObject({ quantity: 0.5, unit: 'pc', rest: 'oignon' });
		expect(parseQuantity('1 ½ cuillère à café de sel')).toMatchObject({ quantity: 1.5, unit: 'cc', rest: 'sel' });
		expect(parseQuantity('2-3 carottes')).toMatchObject({ quantity: 2.5, unit: 'pc' });
		expect(parseQuantity('25 cl de crème')).toMatchObject({ quantity: 25, unit: 'cl', rest: 'crème' });
		expect(parseQuantity('1 noix de beurre')).toMatchObject({ quantity: 15, unit: 'g', rest: 'beurre' });
		expect(parseQuantity('un filet d’huile')).toMatchObject({ quantity: 1, unit: 'cs' });
		expect(parseQuantity('sel')).toMatchObject({ quantity: null, rest: 'sel' });
		expect(parseQuantity('1 boîte de pois chiches')).toMatchObject({ quantity: 1, unit: 'pkg', rest: 'pois chiches' });
		expect(parseQuantity('3 gousses d’ail')).toMatchObject({ quantity: 3, unit: 'pc', rest: 'ail' });
		expect(parseQuantity("1/2 cup d'eau")).toMatchObject({ quantity: 125, unit: 'ml', rest: 'eau' });
		expect(parseQuantity('2 cups of flour')).toMatchObject({ rest: 'flour' });
	});
	it('splits notes', () => {
		expect(splitNote('oignon (émincé)')).toEqual({ name: 'oignon', note: 'émincé' });
		expect(splitNote('carottes, râpées finement')).toEqual({ name: 'carottes', note: 'râpées finement' });
	});
	it('matches foods, most specific first', () => {
		expect(parseOption("1 c. à soupe d'huile de sésame", ctx).foodId).toBe(3);
		expect(parseOption('2 c. à soupe huile', ctx).foodId).toBe(2);
		expect(parseOption('300 g de poulet', ctx).foodId).toBe(4);
		expect(parseOption('2 carottes râpées', ctx)).toMatchObject({ foodId: 1, note: 'râpées' });
		expect(parseOption('le jus de 1 citron', ctx).foodId).toBe(8);
		expect(parseOption('1 portion @Riz basmati', ctx)).toMatchObject({ recipeId: 100, unit: 'portion', quantity: 1 });
		expect(parseOption('3 courgettes', ctx)).toMatchObject({ foodId: null, name: 'courgettes' });
	});
	it('converts and describes quantities', () => {
		const carrot = { name: 'Carotte', density: null, pieceWeight: 125, pieceName: 'carotte moyenne', packageQty: null, packageUnit: null };
		expect(toGrams(2, 'pc', carrot)).toBe(250);
		expect(describeQuantity(250, 'g', carrot)).toEqual({ main: '250 g', hint: '≈ 2 carottes moyennes' });
		expect(describeQuantity(1.5, 'pc', carrot).main).toBe('1 ½ carottes moyennes');
		const oil = { name: 'Huile', density: 0.92, pieceWeight: null, pieceName: null, packageQty: 750, packageUnit: 'ml' as const };
		expect(toGrams(1, 'cs', oil)).toBeCloseTo(13.8);
		expect(toGrams(1, 'pkg', oil)).toBeCloseTo(690);
	});
	it('parses durations', () => {
		expect(parseDuration('PT1H30M')).toBe(90);
		expect(parseDuration('1 h 15')).toBe(75);
		expect(parseDuration('45 min')).toBe(45);
		expect(parseDuration('20')).toBe(20);
	});
	it('pluralizes', () => {
		expect(pluralize('carotte moyenne', 2)).toBe('carottes moyennes');
		expect(pluralize("gousse d'ail", 3)).toBe("gousses d'ail");
		expect(pluralize('poireau', 2)).toBe('poireaux');
	});
});

describe('text format', () => {
	const text = `# Curry
> Un curry.
type: plat
portions: 4
actif: 20 min
passif: 1 h
équipement: plaques, mixeur
tags: indien
frigo: 4
congélateur: non

## Ingrédients
2 carottes (en dés)
Protéine: 300 g poulet | 300 g tofu
? 1 c. à soupe huile de sésame
1 portion @Base
sel

## Étapes
1. Couper.
2. Cuire.

## Notes
Bon réchauffé.

# Base
type: composant
portions: 2
actif: 5 min

## Ingrédients
1 boîte pois chiches
`;
	it('parses a multi-recipe file', () => {
		const res = parseRecipeText(text, ctx);
		expect(res).toHaveLength(2);
		const r = res[0].recipe;
		expect(r).toMatchObject({ name: 'Curry', kind: 'plat', servings: 4, activeMinutes: 20, passiveMinutes: 60, fridgeDays: 4, freezerDays: null });
		expect(r.equipment).toEqual(['plaques', 'mixeur']);
		expect(r.ingredients).toHaveLength(5);
		expect(r.ingredients[1]).toMatchObject({ label: 'Protéine', optional: false });
		expect(r.ingredients[1].options.map((o) => o.foodId)).toEqual([4, 5]);
		expect(r.ingredients[2]).toMatchObject({ optional: true });
		expect(r.ingredients[3].options[0]).toMatchObject({ recipeId: null, name: '@Base', unit: 'portion' });
		expect(r.ingredients[4].options[0]).toMatchObject({ quantity: null, name: 'sel' });
		expect(r.steps).toEqual(['Couper.', 'Cuire.']);
		expect(r.notes).toBe('Bon réchauffé.');
		expect(res[1].recipe.kind).toBe('composant');
	});
	it('round-trips through recipeToText', () => {
		const r = parseRecipeText(text, ctx)[0].recipe;
		const out = recipeToText(r, (id) => foods.find((f) => f.id === id) as never, () => undefined);
		const again = parseRecipeText(out, ctx)[0].recipe;
		expect(again.ingredients.map((l) => l.options.map((o) => [o.foodId, o.quantity, o.unit]))).toEqual(
			r.ingredients.map((l) => l.options.map((o) => [o.foodId, o.quantity, o.unit]))
		);
		expect(again.activeMinutes).toBe(20);
		expect(again.passiveMinutes).toBe(60);
	});
});
