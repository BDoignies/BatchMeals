// The plain-text recipe format (see docs/FORMAT.md).
import type { Food, IngredientLine, IngredientOption, Recipe, RecipeKind } from './types';
import { RECIPE_KINDS } from './constants';
import { parseOption, type ParseContext } from './ingredient-parser';
import { formatNumber, normalize, parseDuration } from './text';
import { unitLabel } from './units';

export type RecipeDraft = Omit<Recipe, 'id' | 'favorite' | 'photo' | 'createdAt' | 'updatedAt'>;

export interface ParsedRecipe {
	recipe: RecipeDraft;
	warnings: string[];
}

export function emptyRecipe(): RecipeDraft {
	return {
		name: '',
		description: '',
		kind: 'plat',
		servings: 4,
		activeMinutes: 0,
		passiveMinutes: 0,
		equipment: [],
		tags: [],
		ingredients: [],
		steps: [],
		notes: '',
		sourceUrl: null,
		fridgeDays: 3,
		freezerDays: null
	};
}

const KEYS: Record<string, string> = {
	type: 'kind', categorie: 'kind', kind: 'kind',
	portions: 'servings', personnes: 'servings', parts: 'servings', servings: 'servings',
	actif: 'active', 'temps actif': 'active', preparation: 'active', prep: 'active', 'temps de preparation': 'active',
	passif: 'passive', 'temps passif': 'passive', cuisson: 'passive', repos: 'passive', 'temps de cuisson': 'passive',
	equipement: 'equipment', equipements: 'equipment', materiel: 'equipment', ustensiles: 'equipment',
	tags: 'tags', etiquettes: 'tags', 'mots cles': 'tags',
	frigo: 'fridge', refrigerateur: 'fridge', conservation: 'fridge',
	congelateur: 'freezer', congelation: 'freezer', congel: 'freezer',
	source: 'source', url: 'source', lien: 'source',
	description: 'description'
};

const SECTIONS: Record<string, 'ingredients' | 'steps' | 'notes'> = {
	ingredients: 'ingredients', ingredient: 'ingredients',
	etapes: 'steps', etape: 'steps', preparation: 'steps', instructions: 'steps', recette: 'steps', methode: 'steps',
	notes: 'notes', note: 'notes', remarques: 'notes', astuces: 'notes'
};

function parseKind(v: string): RecipeKind | null {
	const n = normalize(v);
	const found = RECIPE_KINDS.find((k) => normalize(k.label) === n || normalize(k.value) === n || normalize(k.label).startsWith(n));
	if (found) return found.value;
	if (n.startsWith('compos') || n === 'base' || n === 'sous recette') return 'composant';
	if (n.startsWith('accomp')) return 'accompagnement';
	if (n.includes('petit')) return 'petit-dejeuner';
	return null;
}

function splitList(v: string): string[] {
	return v
		.split(/[,;]/)
		.map((s) => s.trim())
		.filter(Boolean);
}

/** Parse one ingredient line of the text format. */
export function parseIngredientLine(raw: string, ctx: ParseContext): IngredientLine | null {
	let line = raw.trim().replace(/^[-•*]\s+/, '');
	if (!line) return null;
	let optional = false;
	if (line.startsWith('?')) {
		optional = true;
		line = line.slice(1).trim();
	} else if (/\((facultatif|optionnel)\)\s*$/i.test(line)) {
		optional = true;
		line = line.replace(/\((facultatif|optionnel)\)\s*$/i, '').trim();
	}
	let label: string | null = null;
	const lm = /^([^:|@\d][^:|]{0,40}):\s*(.+)$/.exec(line);
	if (lm && !/^https?$/i.test(lm[1])) {
		label = lm[1].trim();
		line = lm[2].trim();
	}
	const options: IngredientOption[] = line
		.split('|')
		.map((s) => s.trim())
		.filter(Boolean)
		.map((s) => parseOption(s, ctx));
	if (!options.length) return null;
	return { label, optional, options };
}

/** Parse a text containing one or more recipes (each starting with "# Name"). */
export function parseRecipeText(text: string, ctx: ParseContext): ParsedRecipe[] {
	const results: ParsedRecipe[] = [];
	let current: ParsedRecipe | null = null;
	let section: 'meta' | 'ingredients' | 'steps' | 'notes' = 'meta';
	const notes: string[] = [];

	const flushNotes = () => {
		if (current && notes.length) current.recipe.notes = notes.join('\n').trim();
		notes.length = 0;
	};

	// Recipe names first, so "@Name" references inside the same file resolve.
	const localNames = [...text.matchAll(/^#\s+(.+)$/gm)].map((m, i) => ({ id: -(i + 1), name: m[1].trim() }));
	const fullCtx: ParseContext = { foods: ctx.foods, recipes: [...ctx.recipes, ...localNames] };

	for (const rawLine of text.replace(/\r\n?/g, '\n').split('\n')) {
		const line = rawLine.trimEnd();
		const trimmed = line.trim();
		if (trimmed.startsWith('//')) continue;

		const h1 = /^#\s+(.+)$/.exec(trimmed);
		if (h1) {
			flushNotes();
			current = { recipe: { ...emptyRecipe(), name: h1[1].trim() }, warnings: [] };
			results.push(current);
			section = 'meta';
			continue;
		}
		if (!current) {
			if (trimmed) {
				// text before the first title: treat as an untitled recipe
				current = { recipe: { ...emptyRecipe(), name: 'Sans titre' }, warnings: ['Titre manquant (ligne « # Nom »)'] };
				results.push(current);
			} else continue;
		}
		const h2 = /^#{2,3}\s+(.+)$/.exec(trimmed);
		if (h2) {
			flushNotes();
			const key = normalize(h2[1]);
			const s = SECTIONS[key] ?? Object.entries(SECTIONS).find(([k]) => key.startsWith(k))?.[1];
			if (s) section = s;
			else current.warnings.push(`Section inconnue : « ${h2[1]} »`);
			continue;
		}
		if (!trimmed) continue;

		if (section === 'meta') {
			if (trimmed.startsWith('>')) {
				current.recipe.description = (current.recipe.description + ' ' + trimmed.slice(1).trim()).trim();
				continue;
			}
			const kv = /^([^:]+):\s*(.*)$/.exec(trimmed);
			if (!kv) {
				current.recipe.description = (current.recipe.description + ' ' + trimmed).trim();
				continue;
			}
			const key = KEYS[normalize(kv[1])];
			const value = kv[2].trim();
			switch (key) {
				case 'kind': {
					const k = parseKind(value);
					if (k) current.recipe.kind = k;
					else current.warnings.push(`Type inconnu : « ${value} »`);
					break;
				}
				case 'servings': {
					const n = parseFloat(value.replace(',', '.'));
					if (n > 0) current.recipe.servings = n;
					break;
				}
				case 'active':
					current.recipe.activeMinutes = parseDuration(value);
					break;
				case 'passive':
					current.recipe.passiveMinutes = parseDuration(value);
					break;
				case 'equipment':
					current.recipe.equipment = splitList(value).map((s) => s.toLowerCase());
					break;
				case 'tags':
					current.recipe.tags = splitList(value).map((s) => s.toLowerCase());
					break;
				case 'fridge': {
					const n = parseInt(value, 10);
					current.recipe.fridgeDays = Number.isFinite(n) ? n : null;
					break;
				}
				case 'freezer': {
					const n = parseInt(value, 10);
					current.recipe.freezerDays = Number.isFinite(n) ? n : /^(oui|yes)/i.test(value) ? 90 : null;
					break;
				}
				case 'source':
					current.recipe.sourceUrl = value || null;
					break;
				case 'description':
					current.recipe.description = value;
					break;
				default:
					current.warnings.push(`Champ inconnu : « ${kv[1]} »`);
			}
		} else if (section === 'ingredients') {
			const ing = parseIngredientLine(trimmed, fullCtx);
			if (ing) {
				current.recipe.ingredients.push(ing);
				for (const o of ing.options) {
					if (!o.foodId && !o.recipeId) current.warnings.push(`Ingrédient non reconnu : « ${o.name} »`);
				}
			}
		} else if (section === 'steps') {
			const step = trimmed.replace(/^(\d+[.)]|[-•*])\s*/, '').trim();
			if (step) current.recipe.steps.push(step);
		} else {
			notes.push(line);
		}
	}
	flushNotes();
	// References to recipes of the same file get resolved when saving: keep them by name.
	for (const r of results)
		for (const l of r.recipe.ingredients)
			for (const o of l.options)
				if (o.recipeId && o.recipeId < 0) {
					o.name = '@' + localNames[-o.recipeId - 1].name;
					o.recipeId = null;
				}
	for (const r of results) {
		if (!r.recipe.ingredients.length) r.warnings.push('Aucun ingrédient');
	}
	return results;
}

// ---------- Serialisation ----------

type FoodLookup = (id: number) => Pick<Food, 'name' | 'pieceName' | 'packageUnit' | 'packageQty' | 'density' | 'pieceWeight'> | undefined;
type RecipeLookup = (id: number) => Pick<Recipe, 'name'> | undefined;

const UNIT_TEXT: Record<string, string> = {
	g: 'g', kg: 'kg', ml: 'ml', cl: 'cl', l: 'l', cs: 'c. à soupe', cc: 'c. à café', pincee: 'pincée', pkg: 'boîte', portion: 'portion'
};

export function optionToText(o: IngredientOption, food: FoodLookup, recipe: RecipeLookup): string {
	const name = o.recipeId ? '@' + (recipe(o.recipeId)?.name ?? o.name ?? '?') : o.foodId ? (food(o.foodId)?.name ?? o.name ?? '?') : (o.name ?? '?');
	const note = o.note ? ` (${o.note})` : '';
	if (o.quantity === null || o.quantity === undefined) return `${name}${note}`;
	const q = formatNumber(o.quantity, { decimals: 3 }).replace(/\s/g, '');
	let unit: string;
	if (o.unit === 'pc') unit = '';
	else if (o.unit === 'portion' || o.unit === 'pincee') unit = unitLabel(o.unit, o.quantity) + ' ';
	else unit = UNIT_TEXT[o.unit] + ' ';
	return `${q} ${unit}${name}${note}`.replace(/\s+/g, ' ');
}

export function recipeToText(r: RecipeDraft, food: FoodLookup, recipe: RecipeLookup): string {
	const out: string[] = [`# ${r.name}`];
	if (r.description) out.push(`> ${r.description}`);
	out.push(`type: ${RECIPE_KINDS.find((k) => k.value === r.kind)?.label.toLowerCase() ?? r.kind}`);
	out.push(`portions: ${formatNumber(r.servings, { decimals: 2 })}`);
	out.push(`actif: ${r.activeMinutes} min`);
	if (r.passiveMinutes) out.push(`passif: ${r.passiveMinutes} min`);
	if (r.equipment.length) out.push(`équipement: ${r.equipment.join(', ')}`);
	if (r.tags.length) out.push(`tags: ${r.tags.join(', ')}`);
	if (r.fridgeDays !== null) out.push(`frigo: ${r.fridgeDays}`);
	out.push(`congélateur: ${r.freezerDays ?? 'non'}`);
	if (r.sourceUrl) out.push(`source: ${r.sourceUrl}`);
	out.push('', '## Ingrédients');
	for (const line of r.ingredients) {
		const opts = line.options.map((o) => optionToText(o, food, recipe)).join(' | ');
		out.push(`${line.optional ? '? ' : ''}${line.label ? line.label + ': ' : ''}${opts}`);
	}
	out.push('', '## Étapes');
	r.steps.forEach((s, i) => out.push(`${i + 1}. ${s}`));
	if (r.notes) out.push('', '## Notes', r.notes);
	return out.join('\n') + '\n';
}
