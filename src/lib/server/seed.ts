// First-run data: starter foods (with Ciqual links, piece weights, packages, seasons) and recipes.
import fs from 'node:fs';
import path from 'node:path';
import { RESOURCES_DIR, getMeta, setMeta } from './db';
import { createFood, findFoodByName } from './foods';
import { importText, saveRecipes } from './importer';
import type { Food } from '#lib/types';

export function seedIfNeeded(force = false) {
	if (!force && (getMeta('seeded') || process.env.SEED === 'false')) return;
	const foodsFile = path.join(RESOURCES_DIR, 'seed-foods.json');
	const recipesFile = path.join(RESOURCES_DIR, 'seed-recipes.txt');
	let nFoods = 0;
	if (fs.existsSync(foodsFile)) {
		const foods = JSON.parse(fs.readFileSync(foodsFile, 'utf8')) as (Partial<Food> & { name: string; ciqual?: number | null })[];
		for (const f of foods) {
			if (findFoodByName(f.name)) continue;
			createFood({
				name: f.name,
				aliases: f.aliases ?? [],
				ciqualCode: f.ciqual ?? null,
				category: f.category ?? 'autres',
				diet: f.diet ?? 'vegan',
				pieceName: f.pieceName ?? null,
				pieceWeight: f.pieceWeight ?? null,
				density: f.density ?? null,
				soldBy: f.soldBy ?? 'weight',
				packageQty: f.packageQty ?? null,
				packageUnit: f.packageUnit ?? null,
				shelfDays: f.shelfDays ?? null,
				season: f.season ?? null,
				nutrition: null,
				needsReview: false,
				homemadeRecipeId: null
			});
			nFoods++;
		}
	}
	let nRecipes = 0;
	if (fs.existsSync(recipesFile)) {
		const parsed = importText(fs.readFileSync(recipesFile, 'utf8'));
		const warnings = parsed.flatMap((p) => p.warnings.map((w) => `${p.recipe.name}: ${w}`));
		if (warnings.length) console.warn('[meals] Avertissements des recettes de départ :\n  ' + warnings.join('\n  '));
		nRecipes = saveRecipes(
			parsed.map((p) => p.recipe),
			true
		).created.length;
	}
	setMeta('seeded', new Date().toISOString());
	console.log(`[meals] Données de départ : ${nFoods} ingrédients, ${nRecipes} recettes.`);
}
