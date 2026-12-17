import { getDb } from './db';
import { invalidate } from './cache';
import { removePhotoFile, writePhotoFile } from './photos';
import type { IngredientLine, Recipe, RecipeKind } from '#lib/types';
import type { RecipeDraft } from '#lib/textformat';

interface RecipeRow {
	id: number;
	name: string;
	description: string;
	kind: string;
	servings: number;
	active_minutes: number;
	passive_minutes: number;
	equipment: string;
	tags: string;
	ingredients: string;
	steps: string;
	notes: string;
	source_url: string | null;
	photo: string | null;
	fridge_days: number | null;
	freezer_days: number | null;
	favorite: number;
	created_at: string;
	updated_at: string;
}

function toRecipe(r: RecipeRow): Recipe {
	return {
		id: r.id,
		name: r.name,
		description: r.description,
		kind: r.kind as RecipeKind,
		servings: r.servings,
		activeMinutes: r.active_minutes,
		passiveMinutes: r.passive_minutes,
		equipment: JSON.parse(r.equipment),
		tags: JSON.parse(r.tags),
		ingredients: JSON.parse(r.ingredients),
		steps: JSON.parse(r.steps),
		notes: r.notes,
		sourceUrl: r.source_url,
		fridgeDays: r.fridge_days,
		freezerDays: r.freezer_days,
		favorite: !!r.favorite,
		photo: r.photo,
		createdAt: r.created_at,
		updatedAt: r.updated_at
	};
}

let cache: Recipe[] | null = null;

export function clearRecipeCache() {
	cache = null;
}

export function allRecipes(): Recipe[] {
	if (!cache) {
		cache = (getDb().prepare('SELECT * FROM recipes ORDER BY name COLLATE NOCASE').all() as RecipeRow[]).map(toRecipe);
	}
	return cache;
}

export function getRecipe(id: number): Recipe | undefined {
	return allRecipes().find((r) => r.id === id);
}

/** Clean up an ingredient list coming from a form or an import. */
export function sanitizeIngredients(lines: IngredientLine[]): IngredientLine[] {
	return (lines ?? [])
		.map((l) => ({
			label: l.label?.trim() || null,
			optional: !!l.optional,
			options: (l.options ?? [])
				.filter((o) => o.foodId || o.recipeId || o.name?.trim())
				.map((o) => ({
					foodId: o.foodId || null,
					recipeId: o.recipeId || null,
					name: o.foodId || o.recipeId ? null : (o.name?.trim() ?? null),
					quantity: o.quantity === null || o.quantity === undefined || Number.isNaN(Number(o.quantity)) || o.quantity === ('' as unknown) ? null : Number(o.quantity),
					unit: o.unit || 'g',
					note: o.note?.trim() || null
				}))
		}))
		.filter((l) => l.options.length > 0);
}

function params(d: RecipeDraft) {
	if (!d.name?.trim()) throw new Error('Le nom de la recette est obligatoire');
	return {
		name: d.name.trim(),
		description: d.description?.trim() ?? '',
		kind: d.kind ?? 'plat',
		servings: Math.max(0.5, Number(d.servings) || 1),
		active_minutes: Math.max(0, Math.round(Number(d.activeMinutes) || 0)),
		passive_minutes: Math.max(0, Math.round(Number(d.passiveMinutes) || 0)),
		equipment: JSON.stringify([...new Set((d.equipment ?? []).map((s) => s.trim().toLowerCase()).filter(Boolean))]),
		tags: JSON.stringify([...new Set((d.tags ?? []).map((s) => s.trim().toLowerCase()).filter(Boolean))]),
		ingredients: JSON.stringify(sanitizeIngredients(d.ingredients)),
		steps: JSON.stringify((d.steps ?? []).map((s) => s.trim()).filter(Boolean)),
		notes: d.notes?.trim() ?? '',
		source_url: d.sourceUrl?.trim() || null,
		fridge_days: d.fridgeDays === null || d.fridgeDays === undefined || (d.fridgeDays as unknown) === '' ? null : Number(d.fridgeDays),
		freezer_days: d.freezerDays === null || d.freezerDays === undefined || (d.freezerDays as unknown) === '' ? null : Number(d.freezerDays)
	};
}

export function createRecipe(d: RecipeDraft): number {
	const res = getDb()
		.prepare(
			`INSERT INTO recipes (name, description, kind, servings, active_minutes, passive_minutes, equipment, tags,
			 ingredients, steps, notes, source_url, fridge_days, freezer_days)
			 VALUES (@name, @description, @kind, @servings, @active_minutes, @passive_minutes, @equipment, @tags,
			 @ingredients, @steps, @notes, @source_url, @fridge_days, @freezer_days)`
		)
		.run(params(d));
	invalidate();
	return Number(res.lastInsertRowid);
}

export function updateRecipe(id: number, d: RecipeDraft) {
	if (wouldCreateCycle(id, d.ingredients)) throw new Error('Une recette ne peut pas s’utiliser elle-même (directement ou via une sous-recette).');
	getDb()
		.prepare(
			`UPDATE recipes SET name=@name, description=@description, kind=@kind, servings=@servings,
			 active_minutes=@active_minutes, passive_minutes=@passive_minutes, equipment=@equipment, tags=@tags,
			 ingredients=@ingredients, steps=@steps, notes=@notes, source_url=@source_url,
			 fridge_days=@fridge_days, freezer_days=@freezer_days, updated_at=datetime('now') WHERE id=@id`
		)
		.run({ ...params(d), id });
	invalidate();
}

/** Replace raw ingredient lines only (used when resolving references after an import). */
export function setIngredients(id: number, lines: IngredientLine[]) {
	getDb().prepare('UPDATE recipes SET ingredients = ? WHERE id = ?').run(JSON.stringify(sanitizeIngredients(lines)), id);
	invalidate();
}

function wouldCreateCycle(id: number, lines: IngredientLine[]): boolean {
	const seen = new Set<number>();
	const stack = lines.flatMap((l) => l.options.map((o) => o.recipeId).filter((x): x is number => !!x));
	while (stack.length) {
		const r = stack.pop()!;
		if (r === id) return true;
		if (seen.has(r)) continue;
		seen.add(r);
		const rec = getRecipe(r);
		if (rec) for (const l of rec.ingredients) for (const o of l.options) if (o.recipeId) stack.push(o.recipeId);
	}
	return false;
}

/** Recipes that use the given recipe as an ingredient. */
export function recipesUsingRecipe(id: number): Recipe[] {
	return allRecipes().filter((r) => r.ingredients.some((l) => l.options.some((o) => o.recipeId === id)));
}

export function recipesUsingFood(id: number): Recipe[] {
	return allRecipes().filter((r) => r.ingredients.some((l) => l.options.some((o) => o.foodId === id)));
}

export function deleteRecipe(id: number) {
	const users = recipesUsingRecipe(id);
	if (users.length) throw new Error(`Utilisée dans : ${users.map((r) => r.name).join(', ')}`);
	const photo = getRecipe(id)?.photo;
	getDb().prepare('DELETE FROM recipes WHERE id = ?').run(id);
	if (photo) removePhotoFile(photo);
	invalidate();
}

/** Store a photo of a recipe (JPEG, PNG or WebP bytes), replacing the previous one. Returns its path. */
export function setRecipePhoto(id: number, bytes: Uint8Array): string {
	const old = getRecipe(id);
	if (!old) throw new Error('Recette introuvable');
	const rel = writePhotoFile(`r${id}`, bytes);
	getDb().prepare('UPDATE recipes SET photo = ? WHERE id = ?').run(rel, id);
	if (old.photo && old.photo !== rel) removePhotoFile(old.photo);
	invalidate();
	return rel;
}

export function removeRecipePhoto(id: number) {
	const old = getRecipe(id);
	if (!old) throw new Error('Recette introuvable');
	getDb().prepare('UPDATE recipes SET photo = NULL WHERE id = ?').run(id);
	if (old.photo) removePhotoFile(old.photo);
	invalidate();
}

export function setFavorite(id: number, favorite: boolean) {
	getDb().prepare('UPDATE recipes SET favorite = ? WHERE id = ?').run(favorite ? 1 : 0, id);
	invalidate();
}

/** Raw (unlinked) ingredient names across all recipes, with counts. */
export function unlinkedIngredients(): { name: string; count: number; recipes: string[] }[] {
	const map = new Map<string, { name: string; count: number; recipes: Set<string> }>();
	for (const r of allRecipes())
		for (const l of r.ingredients)
			for (const o of l.options)
				if (!o.foodId && !o.recipeId && o.name) {
					const key = o.name.toLowerCase();
					const e = map.get(key) ?? { name: o.name, count: 0, recipes: new Set() };
					e.count++;
					e.recipes.add(r.name);
					map.set(key, e);
				}
	return [...map.values()].map((e) => ({ name: e.name, count: e.count, recipes: [...e.recipes] })).sort((a, b) => b.count - a.count);
}
