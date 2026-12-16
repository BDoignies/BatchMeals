import { getDb } from './db';
import { invalidate } from './cache';
import type { Category, Diet, Food, FoodData, Nutrients, SoldBy, Unit } from '#lib/types';
import { tokens } from '#lib/text';

interface FoodRow {
	id: number;
	name: string;
	aliases: string;
	ciqual_code: number | null;
	category: string;
	diet: string;
	piece_name: string | null;
	piece_weight: number | null;
	density: number | null;
	sold_by: string;
	package_qty: number | null;
	package_unit: string | null;
	shelf_days: number | null;
	season: string | null;
	nutrition: string | null;
	needs_review: number;
	recipe_id: number | null;
	ciqual_name?: string | null;
	ciqual_nutrients?: string | null;
}

function toFood(r: FoodRow): Food {
	return {
		id: r.id,
		name: r.name,
		aliases: JSON.parse(r.aliases || '[]'),
		ciqualCode: r.ciqual_code,
		category: r.category as Category,
		diet: r.diet as Diet,
		pieceName: r.piece_name,
		pieceWeight: r.piece_weight,
		density: r.density,
		soldBy: r.sold_by as SoldBy,
		packageQty: r.package_qty,
		packageUnit: r.package_unit as Unit | null,
		shelfDays: r.shelf_days,
		season: r.season ? JSON.parse(r.season) : null,
		nutrition: r.nutrition ? JSON.parse(r.nutrition) : null,
		needsReview: !!r.needs_review,
		homemadeRecipeId: r.recipe_id ?? null
	};
}

let foodCache: FoodData[] | null = null;

export function clearFoodCache() {
	foodCache = null;
}

/** All foods with their effective nutrients (manual values override Ciqual ones). */
export function allFoodData(): FoodData[] {
	if (foodCache) return foodCache;
	const rows = getDb()
		.prepare(
			`SELECT f.*, c.name AS ciqual_name, c.nutrients AS ciqual_nutrients
			 FROM foods f LEFT JOIN ciqual c ON c.code = f.ciqual_code ORDER BY f.name COLLATE NOCASE`
		)
		.all() as FoodRow[];
	foodCache = rows.map((r) => {
		const food = toFood(r);
		const ciq: Nutrients | null = r.ciqual_nutrients ? JSON.parse(r.ciqual_nutrients) : null;
		let nutrients: Nutrients | null = ciq;
		if (food.nutrition) nutrients = { ...(ciq ?? {}), ...stripNulls(food.nutrition) };
		return { ...food, nutrients, ciqualName: r.ciqual_name ?? null };
	});
	return foodCache;
}

function stripNulls(n: Nutrients): Nutrients {
	const out: Nutrients = {};
	for (const [k, v] of Object.entries(n)) if (v !== null && v !== undefined && !Number.isNaN(v)) out[k] = v;
	return out;
}

export function getFood(id: number): FoodData | undefined {
	return allFoodData().find((f) => f.id === id);
}

export type FoodInput = Omit<Food, 'id'>;

function params(f: Partial<FoodInput>) {
	return {
		name: f.name?.trim(),
		aliases: JSON.stringify((f.aliases ?? []).map((a) => a.trim()).filter(Boolean)),
		ciqual_code: f.ciqualCode ?? null,
		category: f.category ?? 'autres',
		diet: f.diet ?? 'vegan',
		piece_name: f.pieceName?.trim() || null,
		piece_weight: f.pieceWeight || null,
		density: f.density || null,
		sold_by: f.soldBy ?? 'weight',
		package_qty: f.packageQty || null,
		package_unit: f.packageQty ? (f.packageUnit ?? 'g') : null,
		shelf_days: f.shelfDays ?? null,
		season: f.season?.length ? JSON.stringify([...new Set(f.season)].sort((a, b) => a - b)) : null,
		nutrition: f.nutrition && Object.keys(stripNulls(f.nutrition)).length ? JSON.stringify(stripNulls(f.nutrition)) : null,
		needs_review: f.needsReview ? 1 : 0,
		recipe_id: f.homemadeRecipeId || null
	};
}

export function createFood(f: FoodInput): number {
	if (!f.name?.trim()) throw new Error('Le nom est obligatoire');
	const res = getDb()
		.prepare(
			`INSERT INTO foods (name, aliases, ciqual_code, category, diet, piece_name, piece_weight, density, sold_by,
			 package_qty, package_unit, shelf_days, season, nutrition, needs_review, recipe_id)
			 VALUES (@name, @aliases, @ciqual_code, @category, @diet, @piece_name, @piece_weight, @density, @sold_by,
			 @package_qty, @package_unit, @shelf_days, @season, @nutrition, @needs_review, @recipe_id)`
		)
		.run(params(f));
	invalidate();
	return Number(res.lastInsertRowid);
}

export function updateFood(id: number, f: FoodInput) {
	getDb()
		.prepare(
			`UPDATE foods SET name=@name, aliases=@aliases, ciqual_code=@ciqual_code, category=@category, diet=@diet,
			 piece_name=@piece_name, piece_weight=@piece_weight, density=@density, sold_by=@sold_by,
			 package_qty=@package_qty, package_unit=@package_unit, shelf_days=@shelf_days, season=@season,
			 nutrition=@nutrition, needs_review=@needs_review, recipe_id=@recipe_id WHERE id=@id`
		)
		.run({ ...params(f), id });
	invalidate();
}

/** Link an ingredient to the recipe that makes it at home (null to unlink). */
export function setHomemadeRecipe(foodId: number, recipeId: number | null) {
	getDb().prepare('UPDATE foods SET recipe_id = ? WHERE id = ?').run(recipeId, foodId);
	invalidate();
}

export function deleteFood(id: number) {
	getDb().prepare('DELETE FROM foods WHERE id = ?').run(id);
	invalidate();
}

export function findFoodByName(name: string): FoodData | undefined {
	const n = name.trim().toLowerCase();
	return allFoodData().find((f) => f.name.toLowerCase() === n || f.aliases.some((a) => a.toLowerCase() === n));
}

// ---------- Ciqual ----------

export interface CiqualHit {
	code: number;
	name: string;
	group: string | null;
	kcal: number | null;
}

let ciqualIndex: { code: number; name: string; grp: string; ssgrp: string; tokens: string[]; kcal: number | null }[] | null = null;

function loadCiqualIndex() {
	if (ciqualIndex) return ciqualIndex;
	const rows = getDb().prepare('SELECT code, name, grp, ssgrp, nutrients FROM ciqual').all() as {
		code: number;
		name: string;
		grp: string;
		ssgrp: string;
		nutrients: string;
	}[];
	ciqualIndex = rows.map((r) => ({
		code: r.code,
		name: r.name,
		grp: r.grp,
		ssgrp: r.ssgrp,
		tokens: tokens(r.name),
		kcal: JSON.parse(r.nutrients).energy_kcal ?? null
	}));
	return ciqualIndex;
}

/** Fuzzy search in the Ciqual table, favouring raw/basic foods. */
export function searchCiqual(q: string, limit = 15): CiqualHit[] {
	const qt = tokens(q);
	if (!qt.length) return [];
	const idx = loadCiqualIndex();
	const scored: { s: number; e: (typeof idx)[number] }[] = [];
	for (const e of idx) {
		let s = 0;
		let all = true;
		for (const t of qt) {
			const i = e.tokens.findIndex((x) => x === t || (t.length >= 4 && x.startsWith(t)));
			if (i < 0) {
				all = false;
				break;
			}
			s += i === 0 ? 3 : i < 3 ? 2 : 1;
		}
		if (!all) continue;
		if (e.tokens.includes('cru') || e.tokens.includes('crue')) s += 1.5;
		if (e.grp === '01' || e.ssgrp === '0105' || e.name.includes('préemballé')) s -= 2;
		s -= e.tokens.length * 0.15;
		scored.push({ s, e });
	}
	scored.sort((a, b) => b.s - a.s);
	return scored.slice(0, limit).map(({ e }) => ({ code: e.code, name: e.name, group: e.ssgrp, kcal: e.kcal }));
}

export function getCiqual(code: number): { code: number; name: string; nutrients: Nutrients; grp: string; ssgrp: string } | null {
	const r = getDb().prepare('SELECT * FROM ciqual WHERE code = ?').get(code) as
		| { code: number; name: string; nutrients: string; grp: string; ssgrp: string }
		| undefined;
	return r ? { code: r.code, name: r.name, grp: r.grp, ssgrp: r.ssgrp, nutrients: JSON.parse(r.nutrients) } : null;
}

/** Guess category and diet of a new food from its Ciqual group. */
export function guessFromCiqual(code: number | null): { category: Category; diet: Diet } {
	const c = code ? getCiqual(code) : null;
	if (!c) return { category: 'autres', diet: 'vegan' };
	const ss = c.ssgrp;
	const name = c.name.toLowerCase();
	const map: Record<string, [Category, Diet]> = {
		'0201': ['legumes', 'vegan'],
		'0202': ['legumes', 'vegan'],
		'0203': ['legumineuses', 'vegan'],
		'0204': ['fruits', 'vegan'],
		'0205': ['epicerie', 'vegan'],
		'0301': ['feculents', 'vegan'],
		'0302': ['feculents', 'vegan'],
		'0401': ['viandes', 'meat'],
		'0402': ['viandes', 'meat'],
		'0403': ['viandes', 'meat'],
		'0404': ['viandes', 'meat'],
		'0405': ['poissons', 'fish'],
		'0406': ['poissons', 'fish'],
		'0407': ['poissons', 'fish'],
		'0408': ['poissons', 'fish'],
		'0409': ['poissons', 'fish'],
		'0410': ['oeufs', 'vegetarian'],
		'0411': ['proteines-vegetales', 'vegan'],
		'0501': ['laitiers', 'vegetarian'],
		'0502': ['laitiers', 'vegetarian'],
		'0503': ['laitiers', 'vegetarian'],
		'0504': ['laitiers', 'vegetarian'],
		'0901': ['matieres-grasses', 'vegetarian'],
		'0902': ['matieres-grasses', 'vegan'],
		'0903': ['matieres-grasses', 'vegan'],
		'1001': ['condiments', 'vegan'],
		'1002': ['condiments', 'vegan'],
		'1003': ['epicerie', 'vegan'],
		'1004': ['epices', 'vegan'],
		'1005': ['epices', 'vegan'],
		'1006': ['herbes', 'vegan'],
		'0701': ['epicerie', 'vegan']
	};
	const [category, diet] = map[ss] ?? (c.grp === '06' ? ['boissons', 'vegan'] : ['autres', 'vegan']);
	let d: Diet = diet;
	if (/(oeuf|œuf|lait|beurre|fromage|crème|miel)/.test(name) && d === 'vegan' && !/(soja|coco|amande|avoine|végétal)/.test(name)) d = 'vegetarian';
	if (/(poulet|boeuf|bœuf|porc|jambon|lardon|veau|agneau|dinde|canard)/.test(name) && !/végé/.test(name)) d = 'meat';
	if (/(saumon|thon|cabillaud|crevette|sardine|maquereau|poisson)/.test(name)) d = 'fish';
	return { category, diet: d };
}
