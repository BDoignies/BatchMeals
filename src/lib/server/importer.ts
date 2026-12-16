// Recipe import: web pages (schema.org JSON-LD), JSON, CSV and the plain-text format.
import dns from 'node:dns/promises';
import net from 'node:net';
import { addHomemadeAlternatives } from './relink';
import { getContext } from './cache';
import { createFood, findFoodByName, guessFromCiqual, searchCiqual, setHomemadeRecipe } from './foods';
import { allRecipes, createRecipe, setIngredients } from './recipes';
import type { IngredientLine, IngredientOption, Unit } from '#lib/types';
import { emptyRecipe, parseIngredientLine, parseRecipeText, type ParsedRecipe, type RecipeDraft } from '#lib/textformat';
import { parseOption, type ParseContext } from '#lib/ingredient-parser';
import { capitalize, normalize, parseDuration } from '#lib/text';
import { RECIPE_KINDS, UNITS } from '#lib/constants';

export function parseContext(): ParseContext {
	const ctx = getContext();
	return {
		foods: [...ctx.foods.values()].map((f) => ({ id: f.id, name: f.name, aliases: f.aliases })),
		recipes: [...ctx.recipes.values()].map((r) => ({ id: r.id, name: r.name }))
	};
}

// ---------- Text ----------

export function importText(text: string): ParsedRecipe[] {
	return parseRecipeText(text, parseContext());
}

// ---------- JSON ----------

interface JsonOption {
	food?: string;
	recipe?: string;
	name?: string;
	quantity?: number | string | null;
	unit?: string;
	note?: string;
}
interface JsonLine {
	label?: string;
	optional?: boolean;
	options?: (JsonOption | string)[];
	food?: string;
	recipe?: string;
	quantity?: number | string | null;
	unit?: string;
	note?: string;
}

const UNIT_VALUES = new Set(UNITS.map((u) => u.value));

function jsonOption(o: JsonOption | string, pctx: ParseContext): IngredientOption {
	if (typeof o === 'string') return parseOption(o, pctx);
	const q = o.quantity === null || o.quantity === undefined || o.quantity === '' ? null : Number(String(o.quantity).replace(',', '.'));
	let unit = (o.unit ?? (q === null ? 'g' : 'pc')) as Unit;
	if (!UNIT_VALUES.has(unit)) {
		const parsed = parseOption(`1 ${o.unit} x`, pctx);
		unit = parsed.unit;
	}
	if (o.recipe) {
		const r = pctx.recipes.find((x) => normalize(x.name) === normalize(o.recipe!));
		return { recipeId: r?.id ?? null, name: r ? null : '@' + o.recipe, quantity: q, unit: unit === 'pc' ? 'portion' : unit, note: o.note ?? null };
	}
	const name = o.food ?? o.name ?? '';
	const parsed = parseOption(name, pctx);
	return { foodId: parsed.foodId ?? null, name: parsed.foodId ? null : name, quantity: q, unit, note: o.note ?? parsed.note ?? null };
}

function jsonLine(l: JsonLine | string, pctx: ParseContext): IngredientLine | null {
	if (typeof l === 'string') return parseIngredientLine(l, pctx);
	const options = (l.options ?? [l as JsonOption]).map((o) => jsonOption(o, pctx));
	return { label: l.label ?? null, optional: !!l.optional, options };
}

function kindOf(v: unknown): RecipeDraft['kind'] {
	const n = normalize(String(v ?? ''));
	return RECIPE_KINDS.find((k) => normalize(k.value) === n || normalize(k.label) === n)?.value ?? 'plat';
}

function num(v: unknown, def: number | null): number | null {
	if (v === null || v === undefined || v === '') return def;
	const n = Number(String(v).replace(',', '.'));
	return Number.isFinite(n) ? n : def;
}

function jsonRecipe(o: Record<string, unknown>, pctx: ParseContext): ParsedRecipe {
	if (isSchemaRecipe(o)) return fromSchemaOrg(o, null, pctx);
	const warnings: string[] = [];
	const r: RecipeDraft = { ...emptyRecipe() };
	r.name = String(o.name ?? o.nom ?? '').trim();
	if (!r.name) warnings.push('Nom manquant');
	r.description = String(o.description ?? '');
	r.kind = kindOf(o.type ?? o.kind);
	r.servings = num(o.servings ?? o.portions, 4)!;
	r.activeMinutes = typeof o.activeMinutes === 'number' ? o.activeMinutes : parseDuration(String(o.activeMinutes ?? o.actif ?? ''));
	r.passiveMinutes = typeof o.passiveMinutes === 'number' ? o.passiveMinutes : parseDuration(String(o.passiveMinutes ?? o.passif ?? ''));
	r.equipment = Array.isArray(o.equipment) ? o.equipment.map(String) : [];
	r.tags = Array.isArray(o.tags) ? o.tags.map(String) : [];
	r.fridgeDays = num(o.fridgeDays ?? o.frigo, 3);
	r.freezerDays = num(o.freezerDays ?? o.congelateur, null);
	r.sourceUrl = (o.sourceUrl as string) ?? null;
	r.notes = String(o.notes ?? '');
	r.steps = Array.isArray(o.steps) ? o.steps.map(String) : typeof o.steps === 'string' ? o.steps.split('\n') : [];
	const ings = Array.isArray(o.ingredients) ? (o.ingredients as (JsonLine | string)[]) : [];
	r.ingredients = ings.map((l) => jsonLine(l, pctx)).filter((x): x is IngredientLine => !!x);
	for (const l of r.ingredients) for (const op of l.options) if (!op.foodId && !op.recipeId) warnings.push(`Ingrédient non reconnu : « ${op.name} »`);
	return { recipe: r, warnings };
}

export interface JsonImport {
	recipes: ParsedRecipe[];
	foods: Record<string, unknown>[];
}

export function importJson(text: string): JsonImport {
	let data: unknown;
	try {
		data = JSON.parse(text);
	} catch (e) {
		throw new Error('JSON invalide : ' + (e as Error).message);
	}
	const pctx = parseContext();
	const obj = data as Record<string, unknown>;
	const list: unknown[] = Array.isArray(data) ? data : Array.isArray(obj.recipes) ? (obj.recipes as unknown[]) : [data];
	const foods = !Array.isArray(data) && Array.isArray(obj.foods) ? (obj.foods as Record<string, unknown>[]) : [];
	// make recipe names of the file resolvable as sub-recipes
	const local = list.map((x, i) => ({ id: -(i + 1), name: String((x as Record<string, unknown>)?.name ?? '') }));
	const ctx2 = { ...pctx, recipes: [...pctx.recipes, ...local] };
	const recipes = list
		.filter((x) => x && typeof x === 'object')
		.map((x) => jsonRecipe(x as Record<string, unknown>, ctx2));
	for (const r of recipes)
		for (const l of r.recipe.ingredients)
			for (const o of l.options)
				if (o.recipeId && o.recipeId < 0) {
					o.name = '@' + local[-o.recipeId - 1].name;
					o.recipeId = null;
				}
	return { recipes, foods };
}

// ---------- CSV ----------

export function parseCsv(text: string): string[][] {
	const firstLine = text.split(/\r?\n/, 1)[0] ?? '';
	const counts = [';', ',', '\t'].map((d) => [d, firstLine.split(d).length] as const);
	const delim = counts.sort((a, b) => b[1] - a[1])[0][0];
	const rows: string[][] = [];
	let row: string[] = [];
	let cell = '';
	let quoted = false;
	for (let i = 0; i < text.length; i++) {
		const ch = text[i];
		if (quoted) {
			if (ch === '"') {
				if (text[i + 1] === '"') {
					cell += '"';
					i++;
				} else quoted = false;
			} else cell += ch;
		} else if (ch === '"' && cell === '') quoted = true;
		else if (ch === delim) {
			row.push(cell);
			cell = '';
		} else if (ch === '\n' || ch === '\r') {
			if (ch === '\r' && text[i + 1] === '\n') i++;
			row.push(cell);
			if (row.some((c) => c.trim())) rows.push(row);
			row = [];
			cell = '';
		} else cell += ch;
	}
	row.push(cell);
	if (row.some((c) => c.trim())) rows.push(row);
	return rows;
}

const CSV_COLUMNS: Record<string, string> = {
	nom: 'name', name: 'name', recette: 'name', titre: 'name',
	description: 'description', type: 'kind', categorie: 'kind',
	portions: 'servings', personnes: 'servings',
	actif: 'active', 'temps actif': 'active', preparation: 'active',
	passif: 'passive', 'temps passif': 'passive', cuisson: 'passive',
	equipement: 'equipment', materiel: 'equipment', tags: 'tags',
	frigo: 'fridge', congelateur: 'freezer', source: 'source', url: 'source',
	ingredients: 'ingredients', etapes: 'steps', instructions: 'steps', notes: 'notes'
};

export function importCsv(text: string): ParsedRecipe[] {
	const rows = parseCsv(text.replace(/^﻿/, ''));
	if (rows.length < 2) throw new Error('Le CSV doit contenir une ligne d’en-tête et au moins une recette.');
	const header = rows[0].map((h) => CSV_COLUMNS[normalize(h)] ?? null);
	if (!header.includes('name')) throw new Error('Colonne « nom » introuvable dans l’en-tête.');
	if (!header.includes('ingredients')) throw new Error('Colonne « ingredients » introuvable dans l’en-tête.');
	const split = (v: string) => v.split(/\r?\n|\s\/\/\s/).map((s) => s.trim()).filter(Boolean);
	const texts = rows.slice(1).map((cells) => {
		const get = (k: string) => {
			const i = header.indexOf(k);
			return i >= 0 ? (cells[i] ?? '').trim() : '';
		};
		const lines = [`# ${get('name') || 'Sans titre'}`];
		if (get('description')) lines.push(`> ${get('description').replace(/\n/g, ' ')}`);
		const meta: [string, string][] = [
			['type', get('kind')], ['portions', get('servings')], ['actif', get('active')], ['passif', get('passive')],
			['équipement', get('equipment')], ['tags', get('tags')], ['frigo', get('fridge')], ['congélateur', get('freezer')], ['source', get('source')]
		];
		for (const [k, v] of meta) if (v) lines.push(`${k}: ${v.replace(/\n/g, ' ')}`);
		lines.push('## Ingrédients', ...split(get('ingredients')));
		lines.push('## Étapes', ...split(get('steps')));
		if (get('notes')) lines.push('## Notes', get('notes'));
		return lines.join('\n');
	});
	return parseRecipeText(texts.join('\n\n'), parseContext());
}

// ---------- Web pages ----------

function isPrivateIp(ip: string): boolean {
	if (net.isIPv4(ip)) {
		const [a, b] = ip.split('.').map(Number);
		return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127);
	}
	const l = ip.toLowerCase();
	return l === '::1' || l === '::' || l.startsWith('fc') || l.startsWith('fd') || l.startsWith('fe80') || l.startsWith('::ffff:127.') || l.startsWith('::ffff:10.') || l.startsWith('::ffff:192.168.');
}

async function assertPublicUrl(url: URL) {
	if (!/^https?:$/.test(url.protocol)) throw new Error('Seuls les liens http(s) sont acceptés');
	if (process.env.ALLOW_PRIVATE_IMPORT === 'true') return;
	const addrs = net.isIP(url.hostname) ? [{ address: url.hostname }] : await dns.lookup(url.hostname, { all: true });
	if (addrs.some((a) => isPrivateIp(a.address))) throw new Error('Adresse locale refusée (ALLOW_PRIVATE_IMPORT=true pour l’autoriser)');
}

export async function fetchPage(rawUrl: string): Promise<{ html: string; url: string }> {
	let url = new URL(rawUrl.trim());
	for (let hop = 0; hop < 5; hop++) {
		await assertPublicUrl(url);
		const res = await fetch(url, {
			redirect: 'manual',
			signal: AbortSignal.timeout(15000),
			headers: {
				'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36',
				Accept: 'text/html,application/xhtml+xml',
				'Accept-Language': 'fr-FR,fr;q=0.9,en;q=0.5'
			}
		});
		if (res.status >= 300 && res.status < 400 && res.headers.get('location')) {
			url = new URL(res.headers.get('location')!, url);
			continue;
		}
		if (!res.ok) throw new Error(`La page a répondu ${res.status}`);
		const buf = await res.arrayBuffer();
		if (buf.byteLength > 5_000_000) throw new Error('Page trop volumineuse');
		return { html: new TextDecoder('utf-8').decode(buf), url: url.toString() };
	}
	throw new Error('Trop de redirections');
}

export function decodeEntities(s: string): string {
	return s
		.replace(/<br\s*\/?>/gi, '\n')
		.replace(/<[^>]+>/g, '')
		.replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n))
		.replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
		.replace(/&nbsp;/g, ' ')
		.replace(/&quot;/g, '"')
		.replace(/&apos;|&#39;/g, "'")
		.replace(/&rsquo;|&lsquo;/g, '’')
		.replace(/&eacute;/g, 'é')
		.replace(/&egrave;/g, 'è')
		.replace(/&agrave;/g, 'à')
		.replace(/&ccedil;/g, 'ç')
		.replace(/&oelig;/g, 'œ')
		.replace(/&deg;/g, '°')
		.replace(/&lt;/g, '<')
		.replace(/&gt;/g, '>')
		.replace(/&amp;/g, '&')
		.replace(/\s+/g, ' ')
		.trim();
}

function isSchemaRecipe(o: unknown): boolean {
	if (!o || typeof o !== 'object') return false;
	const t = (o as Record<string, unknown>)['@type'];
	return t === 'Recipe' || (Array.isArray(t) && t.includes('Recipe'));
}

function findRecipe(node: unknown, depth = 0): Record<string, unknown> | null {
	if (!node || depth > 6) return null;
	if (Array.isArray(node)) {
		for (const n of node) {
			const r = findRecipe(n, depth + 1);
			if (r) return r;
		}
		return null;
	}
	if (typeof node !== 'object') return null;
	if (isSchemaRecipe(node)) return node as Record<string, unknown>;
	const o = node as Record<string, unknown>;
	for (const key of ['@graph', 'mainEntity', 'itemListElement', 'item']) {
		const r = findRecipe(o[key], depth + 1);
		if (r) return r;
	}
	return null;
}

function instructions(v: unknown): string[] {
	if (!v) return [];
	if (typeof v === 'string') return decodeEntities(v.replace(/<\/(p|li)>/gi, '\n')).split(/\n|(?<=\.)\s+(?=\d+[.)]\s)/).map((s) => s.trim()).filter(Boolean);
	if (Array.isArray(v)) return v.flatMap((x) => instructions(x));
	if (typeof v === 'object') {
		const o = v as Record<string, unknown>;
		if (o.itemListElement) return instructions(o.itemListElement);
		if (o.text) return [decodeEntities(String(o.text))];
		if (o.name) return [decodeEntities(String(o.name))];
	}
	return [];
}

function fromSchemaOrg(o: Record<string, unknown>, sourceUrl: string | null, pctx: ParseContext): ParsedRecipe {
	const warnings: string[] = [];
	const r: RecipeDraft = { ...emptyRecipe() };
	r.name = decodeEntities(String(o.name ?? 'Recette importée'));
	r.description = decodeEntities(String(o.description ?? '')).slice(0, 500);
	const yieldRaw = Array.isArray(o.recipeYield) ? o.recipeYield[0] : o.recipeYield;
	const y = parseInt(String(yieldRaw ?? ''), 10);
	r.servings = y > 0 && y < 100 ? y : 4;
	const prep = parseDuration(String(o.prepTime ?? ''));
	const cook = parseDuration(String(o.cookTime ?? ''));
	const total = parseDuration(String(o.totalTime ?? ''));
	r.activeMinutes = prep || (total && !cook ? total : 0);
	r.passiveMinutes = cook || (total > prep ? total - prep : 0);
	if (!prep) warnings.push('Temps actif inconnu : à vérifier');
	const kw = [o.recipeCategory, o.recipeCuisine, o.keywords]
		.flatMap((k) => (Array.isArray(k) ? k : typeof k === 'string' ? k.split(',') : []))
		.map((s) => decodeEntities(String(s)).toLowerCase())
		.filter((s) => s && s.length < 25);
	r.tags = [...new Set(kw)].slice(0, 6);
	r.sourceUrl = sourceUrl ?? (o.url as string) ?? null;
	const ings = (Array.isArray(o.recipeIngredient) ? o.recipeIngredient : Array.isArray(o.ingredients) ? o.ingredients : []) as unknown[];
	r.ingredients = ings
		.map((s) => parseIngredientLine(decodeEntities(String(s)), pctx))
		.filter((x): x is IngredientLine => !!x);
	r.steps = instructions(o.recipeInstructions);
	for (const l of r.ingredients) for (const op of l.options) if (!op.foodId && !op.recipeId) warnings.push(`Ingrédient non reconnu : « ${op.name} »`);
	warnings.push('Durées de conservation par défaut (3 jours au frigo) : à ajuster');
	return { recipe: r, warnings };
}

export async function importUrl(rawUrl: string): Promise<ParsedRecipe> {
	const { html, url } = await fetchPage(rawUrl);
	const blocks = [...html.matchAll(/<script[^>]*type=["']?application\/ld\+json["']?[^>]*>([\s\S]*?)<\/script>/gi)];
	for (const b of blocks) {
		let data: unknown;
		try {
			data = JSON.parse(b[1].trim());
		} catch {
			try {
				data = JSON.parse(b[1].trim().replace(/[\u0000-\u001f]+/g, ' '));
			} catch {
				continue;
			}
		}
		const recipe = findRecipe(data);
		if (recipe) return fromSchemaOrg(recipe, url, parseContext());
	}
	throw new Error('Aucune recette structurée (schema.org) trouvée sur cette page. Utilisez l’import texte.');
}

// ---------- Saving ----------

export interface SaveResult {
	created: { id: number; name: string }[];
	foodsCreated: string[];
}

/**
 * Save imported recipes. Unknown ingredient names become new foods (linked to the closest Ciqual entry
 * and flagged "à vérifier") when `createFoods` is set; "@Name" references are resolved after creation.
 */
export function saveRecipes(drafts: RecipeDraft[], createFoods: boolean, foods: Record<string, unknown>[] = []): SaveResult {
	const foodsCreated: string[] = [];
	// foods given explicitly in a JSON backup
	for (const f of foods) {
		const name = String(f.name ?? '').trim();
		if (!name || findFoodByName(name)) continue;
		createFood({
			name,
			aliases: Array.isArray(f.aliases) ? f.aliases.map(String) : [],
			ciqualCode: (f.ciqualCode as number) ?? null,
			category: (f.category as never) ?? 'autres',
			diet: (f.diet as never) ?? 'vegan',
			pieceName: (f.pieceName as string) ?? null,
			pieceWeight: (f.pieceWeight as number) ?? null,
			density: (f.density as number) ?? null,
			soldBy: (f.soldBy as never) ?? 'weight',
			packageQty: (f.packageQty as number) ?? null,
			packageUnit: (f.packageUnit as never) ?? null,
			shelfDays: (f.shelfDays as number) ?? null,
			season: (f.season as number[]) ?? null,
			nutrition: (f.nutrition as never) ?? null,
			needsReview: !!f.needsReview,
			homemadeRecipeId: null
		});
		foodsCreated.push(name);
	}
	const created: { id: number; name: string }[] = [];
	for (const d of drafts) {
		const lines = d.ingredients.map((l) => ({
			...l,
			options: l.options.map((o) => {
				if (o.foodId || o.recipeId || !o.name || o.name.startsWith('@')) return o;
				const existing = findFoodByName(o.name);
				if (existing) return { ...o, foodId: existing.id, name: null };
				if (!createFoods) return o;
				const hit = searchCiqual(o.name, 1)[0];
				const guess = guessFromCiqual(hit?.code ?? null);
				const id = createFood({
					name: capitalize(o.name.trim()),
					aliases: [],
					ciqualCode: hit?.code ?? null,
					category: guess.category,
					diet: guess.diet,
					pieceName: null,
					pieceWeight: null,
					density: null,
					soldBy: 'weight',
					packageQty: null,
					packageUnit: null,
					shelfDays: null,
					season: null,
					nutrition: null,
					needsReview: true,
					homemadeRecipeId: null
				});
				foodsCreated.push(capitalize(o.name.trim()));
				return { ...o, foodId: id, name: null };
			})
		}));
		const id = createRecipe({ ...d, ingredients: lines });
		created.push({ id, name: d.name });
	}
	// resolve "@Recipe" references now that everything exists
	const all = allRecipes();
	for (const { id } of created) {
		const r = all.find((x) => x.id === id);
		if (!r) continue;
		let changed = false;
		const lines = r.ingredients.map((l) => ({
			...l,
			options: l.options.map((o) => {
				if (o.recipeId || !o.name?.startsWith('@')) return o;
				const target = all.find((x) => normalize(x.name) === normalize(o.name!.slice(1)));
				if (!target || target.id === id) return o;
				changed = true;
				return { ...o, recipeId: target.id, name: null, unit: (o.unit === 'pc' ? 'portion' : o.unit) as Unit };
			})
		}));
		if (changed) setIngredients(id, lines);
	}
	// "homemade" links of the foods in a backup ("Tonkatsu" the food ↔ "Tonkatsu" the recipe)
	const linked = new Set<number>();
	for (const f of foods) {
		if (typeof f.homemadeRecipe !== 'string') continue;
		const food = findFoodByName(String(f.name ?? ''));
		const target = allRecipes().find((x) => normalize(x.name) === normalize(f.homemadeRecipe as string));
		if (food && target && !food.homemadeRecipeId) {
			setHomemadeRecipe(food.id, target.id);
			linked.add(food.id);
		}
	}
	// new recipes using an ingredient that can be made at home get the homemade alternative
	addHomemadeAlternatives(created.map((c) => c.id));
	for (const foodId of linked) addHomemadeAlternatives(null, foodId);
	return { created, foodsCreated };
}
