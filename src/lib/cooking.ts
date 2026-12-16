// Cooking plan shared by the recipe page and the cooking-session page: sub-recipes ("Tonkatsu" inside
// "Katsudon") become their own sections, prepared first, with quantities scaled to what the dishes need.
import type { Recipe, Variant } from './types';
import { normalizeVariant, optionLabel, subRecipePortions, subVariant, type AnalysisContext } from './analysis';
import { describeQuantity } from './units';

export interface CookRoot {
	recipe: Recipe;
	variant: Variant | null;
	portions: number;
	/** Batch id when cooked as part of the plan. */
	batchId?: number;
}

export interface CookIngredient {
	name: string;
	main: string;
	hint: string | null;
	note: string | null;
	/** Ingredient made by another section of the plan. */
	recipeId: number | null;
	optional: boolean;
}

export interface CookSection {
	key: string;
	recipeId: number;
	name: string;
	portions: number;
	variant: Variant;
	isSub: boolean;
	/** Dishes that need this sub-recipe. */
	usedBy: string[];
	batchId: number | null;
	ingredients: CookIngredient[];
	/** Steps as displayed (timing annotations such as "[four 25 min]" removed). */
	steps: string[];
	/** Steps as written, annotations included. */
	rawSteps: string[];
	notes: string;
	activeMinutes: number;
	passiveMinutes: number;
}

export function scaledActive(recipe: Recipe, portions: number): number {
	const factor = Math.max(1, portions / (recipe.servings || 1));
	return Math.round(recipe.activeMinutes * (1 + 0.25 * (factor - 1)));
}

function ingredientsOf(recipe: Recipe, variant: Variant, portions: number, ctx: AnalysisContext): CookIngredient[] {
	const scale = portions / (recipe.servings || 1);
	const out: CookIngredient[] = [];
	recipe.ingredients.forEach((line, i) => {
		const c = variant[i];
		if (c < 0) return;
		const o = line.options[c];
		if (!o) return;
		const food = o.foodId ? (ctx.foods.get(o.foodId) ?? null) : null;
		const q = describeQuantity(o.quantity === null ? null : o.quantity * scale, o.unit, food);
		out.push({
			name: optionLabel(line, c, ctx),
			main: q.main,
			hint: q.hint,
			note: o.note ?? null,
			recipeId: o.recipeId ?? null,
			optional: !!line.optional
		});
	});
	return out;
}

/**
 * Sections to cook for some dishes: every sub-recipe once (portions summed over the dishes that need it),
 * deepest first, then the dishes themselves.
 */
export function cookPlan(roots: CookRoot[], ctx: AnalysisContext): CookSection[] {
	const subs = new Map<number, { portions: number; usedBy: Set<string>; depth: number; variant: Variant | null }>();
	const walk = (recipe: Recipe, variant: Variant | null, portions: number, parent: string, depth: number) => {
		if (depth > 6) return;
		const v = normalizeVariant(recipe, variant);
		const scale = portions / (recipe.servings || 1);
		recipe.ingredients.forEach((line, i) => {
			const o = v[i] >= 0 ? line.options[v[i]] : undefined;
			if (!o?.recipeId) return;
			const sub = ctx.recipes.get(o.recipeId);
			if (!sub) return;
			const p = subRecipePortions(o, scale, ctx) ?? sub.servings;
			const sv = subVariant(sub, ctx);
			const e = subs.get(sub.id) ?? { portions: 0, usedBy: new Set<string>(), depth, variant: sv };
			e.portions += p;
			e.usedBy.add(parent);
			e.depth = Math.max(e.depth, depth);
			subs.set(sub.id, e);
			walk(sub, sv, p, sub.name, depth + 1);
		});
	};
	for (const r of roots) walk(r.recipe, r.variant, r.portions, r.recipe.name, 0);

	const sections: CookSection[] = [];
	for (const [id, e] of [...subs].sort((a, b) => b[1].depth - a[1].depth)) {
		const recipe = ctx.recipes.get(id)!;
		const v = normalizeVariant(recipe, e.variant);
		const portions = Math.round(e.portions * 100) / 100;
		sections.push({
			key: `sub-${id}`,
			recipeId: id,
			name: recipe.name,
			portions,
			variant: v,
			isSub: true,
			usedBy: [...e.usedBy],
			batchId: null,
			ingredients: ingredientsOf(recipe, v, portions, ctx),
			steps: recipe.steps.map(stripAnnotations),
			rawSteps: recipe.steps,
			notes: recipe.notes,
			activeMinutes: scaledActive(recipe, portions),
			passiveMinutes: recipe.passiveMinutes
		});
	}
	roots.forEach((r, i) => {
		const v = normalizeVariant(r.recipe, r.variant);
		sections.push({
			key: `main-${r.batchId ?? i}`,
			recipeId: r.recipe.id,
			name: r.recipe.name,
			portions: r.portions,
			variant: v,
			isSub: false,
			usedBy: [],
			batchId: r.batchId ?? null,
			ingredients: ingredientsOf(r.recipe, v, r.portions, ctx),
			steps: r.recipe.steps.map(stripAnnotations),
			rawSteps: r.recipe.steps,
			notes: r.recipe.notes,
			activeMinutes: scaledActive(r.recipe, r.portions),
			passiveMinutes: r.recipe.passiveMinutes
		});
	});
	return sections;
}

export interface Schedule {
	order: CookSection[];
	activeMinutes: number;
	/** Rough elapsed time: hands-on work done one after the other, oven/simmering running in the background. */
	totalMinutes: number;
}

/**
 * Suggested order for a session: sub-recipes before the dishes using them, and within each group the
 * longest unattended cooking first, so the oven works while you prepare the rest.
 */
export function schedule(sections: CookSection[]): Schedule {
	const order = [
		...sections.filter((s) => s.isSub),
		...sections.filter((s) => !s.isSub).sort((a, b) => b.passiveMinutes - a.passiveMinutes || b.activeMinutes - a.activeMinutes)
	];
	let t = 0;
	let end = 0;
	for (const s of order) {
		t += s.activeMinutes;
		end = Math.max(end, t + s.passiveMinutes);
	}
	return { order, activeMinutes: t, totalMinutes: Math.max(t, end) };
}

/** Durations mentioned in a step ("cuire 25 min", "1 h 30", "10 à 12 minutes"), in minutes, for timers. */
export function stepDurations(text: string): number[] {
	const out: number[] = [];
	const re = /(\d+(?:[.,]\d+)?)\s*(?:(?:à|-|–)\s*(\d+(?:[.,]\d+)?)\s*)?(h|heures?|min(?:utes?)?|mn)\b\.?\s*(\d{1,2})?/gi;
	for (const m of text.matchAll(re)) {
		const a = parseFloat(m[1].replace(',', '.'));
		const b = m[2] ? parseFloat(m[2].replace(',', '.')) : a;
		const hours = /^h/i.test(m[3]);
		let minutes = hours ? b * 60 + (m[4] ? parseInt(m[4], 10) : 0) : b;
		minutes = Math.round(minutes);
		if (minutes > 0 && minutes <= 24 * 60 && !out.includes(minutes)) out.push(minutes);
	}
	return out;
}

// ---------------------------------------------------------------------------------------------------------
// Timed session plan: the steps of every dish of a session interleaved for one cook, so that something can
// bake or simmer while the next thing is chopped.
//
// Recipes only give a total of active and unattended minutes plus plain-text steps, so each step is guessed:
// - an annotation in the step wins: "[four 25 min]", "[feu 20 min]", "[passif 2 h]" (unattended, using the
//   oven / a burner / nothing), "[5 min]" or "[actif 5 min]" (hands-on);
// - otherwise the text: "enfourner 20 min", "laisser mijoter 30 min", "réserver 30 min au frais" are
//   unattended, "faire revenir 5 min" is hands-on; "préchauffer le four" heats in the background;
// - steps without a duration share what is left of the recipe's active time (by length of text), and the
//   recipe's unattended time not found in the text goes to its cooking step ("Cuire les pâtes…").
// ---------------------------------------------------------------------------------------------------------

export type StepResource = 'oven' | 'hob' | null;

export interface TimedStep {
	/** Index of the recipe step (a step can be split: preheating, then the rest). */
	index: number;
	text: string;
	/** Minutes the cook is busy. */
	handsOn: number;
	/** Unattended minutes after that (baking, simmering, resting). */
	wait: number;
	resource: StepResource;
	/** Oven temperature (°C), when known: dishes share the oven only at the same temperature. */
	temp: number | null;
	/** Preheating: runs in the background, only the oven steps wait for it. */
	preheat: boolean;
	/** "Pendant ce temps…": can be done while the previous step cooks. */
	parallel: boolean;
	/** Where the timing comes from. */
	source: 'annotation' | 'text' | 'estimate';
}

const ANNOTATION = /\s*\[\s*(four|feu|plaques?|passif|actif)?\s*(\d+(?:[.,]\d+)?)\s*(h|heures?|min(?:utes?)?|mn)?\s*(\d{1,2})?\s*\]/i;

/** Step text without its timing annotation. */
export function stripAnnotations(step: string): string {
	return step.replace(new RegExp(ANNOTATION.source, 'gi'), '').trim();
}

function norm(t: string): string {
	return t.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
}

const STRONG_PASSIVE = /laiss|repos|reserv|marin|refroidi|au frais|enfourn|au four|gratin|\bfour\b|\bfrigo|refrigerat|lever|pousser|tremper/;
const ATTENTION = /revenir|rissol|sauter|suer|poel|fondre|dorer|griller|saisir|fouett|petrir|remuer sans cesse/;
const SOFT_PASSIVE = /cuire|cuisson|mijot|bouill|vapeur|fremi|ebullition|confire|compot/;
const OVEN = /\bfour\b|enfourn|gratin/;
const HOB = /\bfeu\b|casserole|poele|sauteuse|\bwok\b|mijot|bouill|vapeur|fremi|revenir|rissol|sauter|suer|fondre|saisir/;
const LIQUID = /\beau\b|\blait\b|bouillon|dans l'huile|dans le beurre/;
const COLD = /frais|frigo|refroidi|repos|marin|lever|pousser|tremper|hors du feu/;
const RELATIVE = /avant la fin|a mi-cuisson|apres \d/;
const PARALLEL = /^(pendant ce temps|pendant la cuisson|en attendant|entre-temps|en meme temps)/;
const LIGHT = /^(servir|ajouter|verser|assaisonner|saler|poivrer|parsemer|arroser|napper|mixer|egoutter)/;
const HEAVY = /couper|emincer|hacher|eplucher|raper|trancher|ciseler|laver|peler|detailler|paner|passer chaque/;

function tempOf(t: string): number | null {
	const m = t.match(/(\d{2,3})\s*°/);
	return m ? parseInt(m[1], 10) : null;
}

/** Guesses the timing of a section's steps (see above). */
export function timeSteps(section: Pick<CookSection, 'rawSteps' | 'activeMinutes' | 'passiveMinutes' | 'name'>): TimedStep[] {
	const raw = section.rawSteps.length ? section.rawSteps : [`Préparer ${section.name}`];
	let ovenTemp: number | null = null;
	let ovenSeen = false;
	type Draft = TimedStep & { known: boolean; weight: number };
	const steps: Draft[] = [];
	const base = (index: number, text: string): Omit<Draft, 'handsOn' | 'wait' | 'resource' | 'source' | 'known' | 'weight'> => ({
		index,
		text,
		temp: null,
		preheat: false,
		parallel: PARALLEL.test(norm(text))
	});
	raw.forEach((rawText, index) => {
		let text = stripAnnotations(rawText);
		// "Préchauffer le four à 200 °C. Étaler la pâte…": preheating, then the rest of the step
		const pre = text.match(/^([^.]*pr[ée]chauff[^.]*)(?:\.\s*|$)/i);
		if (pre) {
			ovenSeen = true;
			ovenTemp = tempOf(pre[1]) ?? ovenTemp;
			steps.push({ ...base(index, pre[1].trim() + '.'), temp: ovenTemp, preheat: true, handsOn: 1, wait: 12, resource: 'oven', source: 'text', known: true, weight: 0 });
			text = text.slice(pre[0].length).trim();
			if (!text) return;
		}
		const t = norm(text);
		const ann = rawText.match(ANNOTATION);
		const temp = tempOf(text);
		if (ann) {
			const kind = (ann[1] ?? '').toLowerCase();
			const n = parseFloat(ann[2].replace(',', '.'));
			const minutes = Math.max(1, Math.round(/^h/i.test(ann[3] ?? '') ? n * 60 + (ann[4] ? parseInt(ann[4], 10) : 0) : n));
			if (kind === '' || kind === 'actif') {
				steps.push({ ...base(index, text), handsOn: minutes, wait: 0, resource: HOB.test(t) ? 'hob' : null, source: 'annotation', known: true, weight: 0 });
				return;
			}
			const resource: StepResource = kind === 'four' ? 'oven' : kind === 'passif' ? null : 'hob';
			if (resource === 'oven') ovenSeen = true;
			steps.push({ ...base(index, text), temp: resource === 'oven' ? (temp ?? ovenTemp) : null, handsOn: 1, wait: minutes, resource, source: 'annotation', known: true, weight: 0 });
			return;
		}
		const minutes = RELATIVE.test(t) ? undefined : stepDurations(text).sort((a, b) => b - a)[0];
		const passive = STRONG_PASSIVE.test(t) || (!ATTENTION.test(t) && SOFT_PASSIVE.test(t));
		let resource: StepResource = null;
		if (OVEN.test(t)) resource = 'oven';
		else if (passive && COLD.test(t) && !HOB.test(t)) resource = null;
		else if (HOB.test(t) || (passive && LIQUID.test(t))) resource = 'hob';
		else if (passive && SOFT_PASSIVE.test(t)) resource = ovenSeen ? 'oven' : 'hob'; // "Cuire 35 min." after preheating
		const ovenT = resource === 'oven' ? (temp ?? ovenTemp) : null;
		if (minutes !== undefined && passive) steps.push({ ...base(index, text), temp: ovenT, handsOn: 1, wait: minutes, resource, source: 'text', known: true, weight: 0 });
		else if (minutes !== undefined && ATTENTION.test(t)) steps.push({ ...base(index, text), handsOn: minutes, wait: 0, resource, source: 'text', known: true, weight: 0 });
		// no usable duration: hands-on, sharing the recipe's active time; a cooking step may get its passive time
		else
			steps.push({
				...base(index, text),
				temp: ovenT,
				handsOn: 0,
				wait: 0,
				resource: passive || ATTENTION.test(t) ? resource : null,
				source: 'estimate',
				known: false,
				weight: LIGHT.test(t) ? 0.5 : HEAVY.test(t) ? 1.5 : 1
			});
	});

	// unattended time of the recipe not found in the text: on its last cooking step without a duration
	const foundWait = steps.reduce((a, x) => a + (x.preheat ? 0 : x.wait), 0);
	const missingWait = section.passiveMinutes - foundWait;
	if (missingWait >= 3) {
		const target = [...steps].reverse().find((x) => !x.known && SOFT_PASSIVE.test(norm(x.text)));
		if (target) {
			target.wait = missingWait;
			target.handsOn = 1;
			target.known = true;
			target.resource ??= 'hob';
		}
	}
	// what is left of the active time goes to the steps without a duration, by length of text
	const unknown = steps.filter((x) => !x.known);
	const usedActive = steps.reduce((a, x) => a + (x.known ? x.handsOn : 0), 0);
	const budget = Math.max(unknown.length, section.activeMinutes - usedActive);
	const share = (x: Draft) => x.weight * Math.max(20, x.text.length);
	const totalWeight = unknown.reduce((a, x) => a + share(x), 0) || 1;
	for (const x of unknown) x.handsOn = Math.max(1, Math.round((budget * share(x)) / totalWeight));
	return steps.map(({ known: _k, weight: _w, ...x }) => x);
}

export interface TimelineEntry {
	sectionKey: string;
	sectionName: string;
	stepIndex: number;
	text: string;
	/** Minutes from the start of the session. */
	start: number;
	/** End of the hands-on part. */
	handsOnEnd: number;
	/** End of the step, unattended part included. */
	end: number;
	wait: number;
	resource: StepResource;
	preheat: boolean;
	source: TimedStep['source'];
}

export interface Timeline {
	entries: TimelineEntry[];
	/** Elapsed minutes with this plan. */
	totalMinutes: number;
	/** Elapsed minutes cooking the dishes one after the other. */
	sequentialMinutes: number;
	/** Minutes the cook is busy. */
	activeMinutes: number;
	/** Steps whose timing was guessed without a duration in the text. */
	estimated: number;
}

/** Ovens dishes can share (same temperature assumed) and burners. */
export const KITCHEN = { oven: 2, hob: 4 };

const STOP = new Set(['maison', 'fait', 'faite', 'frais', 'fraiche', 'nature', 'cuit', 'cuite', 'des', 'les', 'aux', 'pour', 'avec']);

/**
 * Interleaves the steps of the sections for one cook: a step waits for the previous one of its dish (and
 * for the preheating, for oven steps), a dish's step using a sub-recipe waits for that sub-recipe, the oven
 * and burners are limited (KITCHEN). Among the steps that can start, the one with the longest chain after
 * it goes first, so long bakes are launched early and the chopping happens meanwhile.
 */
export function timeline(sections: CookSection[], kitchen = KITCHEN): Timeline {
	interface Node {
		id: number;
		section: CookSection;
		index: number;
		step: TimedStep;
		preds: number[];
		/** Steps that must have started (hands-on part done) but not finished. */
		soft: number[];
		succs: number[];
		tail: number;
		start: number;
		end: number;
		handsOnEnd: number;
	}
	const nodes: Node[] = [];
	const bySection = new Map<string, Node[]>();
	let estimated = 0;
	for (const sec of sections) {
		const list: Node[] = [];
		// steps a step waits for: the previous one, and the one before too for "pendant ce temps" steps
		let after: Node[] = [];
		let preheat: Node | null = null;
		timeSteps(sec).forEach((step) => {
			if (step.source === 'estimate') estimated++;
			const n: Node = { id: nodes.length, section: sec, index: step.index, step, preds: [], soft: [], succs: [], tail: 0, start: -1, end: -1, handsOnEnd: -1 };
			if (step.parallel && after.length) {
				// starts once the previous step is under way (its hands-on part done), not finished
				const last = after[after.length - 1];
				n.soft.push(last.id);
				for (const p of last.preds) if (!n.preds.includes(p)) n.preds.push(p);
			} else for (const p of after) n.preds.push(p.id);
			if (step.resource === 'oven' && !step.preheat && preheat) n.preds.push(preheat.id);
			nodes.push(n);
			list.push(n);
			if (step.preheat) preheat = n;
			else after = step.parallel && after.length ? [after[after.length - 1], n] : [n];
		});
		bySection.set(sec.key, list);
	}
	// a dish waits for its sub-recipes at the first step naming them (or at its first step)
	for (const sec of sections) {
		if (!sec.isSub) continue;
		const subLast = bySection.get(sec.key)!;
		const last = subLast[subLast.length - 1];
		const words = norm(sec.name).split(/[^a-z]+/).filter((w) => w.length >= 3 && !STOP.has(w));
		for (const user of sections) {
			if (!sec.usedBy.includes(user.name) || user.key === sec.key) continue;
			const list = bySection.get(user.key)!;
			const at = list.find((n) => words.some((w) => norm(n.step.text).includes(w))) ?? list[0];
			at.preds.push(last.id);
		}
	}
	for (const n of nodes) for (const p of [...n.preds, ...n.soft]) nodes[p].succs.push(n.id);
	// longest chain from each step to the end (processed in reverse topological order)
	const indeg = nodes.map((n) => n.preds.length + n.soft.length);
	const topo: Node[] = [];
	const queue = nodes.filter((n) => !n.preds.length && !n.soft.length);
	while (queue.length) {
		const n = queue.shift()!;
		topo.push(n);
		for (const s of n.succs) if (--indeg[s] === 0) queue.push(nodes[s]);
	}
	for (const n of [...topo].reverse()) n.tail = n.step.handsOn + n.step.wait + Math.max(0, ...n.succs.map((s) => nodes[s].tail));

	// list scheduling: one cook, limited oven and burners
	const use: { node: number; resource: StepResource; from: number; until: number; temp: number | null }[] = [];
	const busy = (r: StepResource, from: number, until: number) => use.filter((u) => u.resource === r && u.until > from && u.from < until);
	const free = (step: TimedStep, t: number) => {
		if (step.resource === null) return true;
		const now = busy(step.resource, t, t + 1);
		if (now.length >= kitchen[step.resource]) return false;
		// one oven temperature at a time
		return step.resource !== 'oven' || now.every((u) => u.temp === null || step.temp === null || Math.abs(u.temp - step.temp) <= 10);
	};
	let t = 0;
	let done = 0;
	let guard = 0;
	while (done < topo.length && guard++ < 10000) {
		const ready = topo.filter(
			(n) =>
				n.start < 0 &&
				n.preds.every((p) => nodes[p].end >= 0 && nodes[p].end <= t) &&
				n.soft.every((p) => nodes[p].handsOnEnd >= 0 && nodes[p].handsOnEnd <= t) &&
				free(n.step, t)
		);
		if (ready.length) {
			// the longest remaining chain first
			ready.sort((a, b) => b.tail - a.tail || a.id - b.id);
			const n = ready[0];
			n.start = t;
			n.handsOnEnd = t + n.step.handsOn;
			n.end = n.handsOnEnd + n.step.wait;
			if (n.step.resource) use.push({ node: n.id, resource: n.step.resource, from: n.start, until: n.end, temp: n.step.temp });
			done++;
			t = n.handsOnEnd; // the cook is busy until then
			continue;
		}
		// nothing can start: wait for the next step to finish or a resource to be released
		const next = Math.min(
			...nodes.filter((n) => n.end > t).map((n) => n.end),
			...nodes.filter((n) => n.handsOnEnd > t).map((n) => n.handsOnEnd),
			...use.filter((u) => u.until > t).map((u) => u.until)
		);
		if (!Number.isFinite(next)) break;
		t = next;
	}
	// preheat just in time rather than as soon as the dish is started
	for (const n of nodes) {
		if (!n.step.preheat || n.start < 0) continue;
		const ovenStarts = n.succs.map((x) => nodes[x].start).filter((x) => x >= 0);
		if (!ovenStarts.length) continue;
		const latest = Math.min(...ovenStarts) - n.step.handsOn - n.step.wait;
		const clash = (from: number, until: number) =>
			use.some((u) => u.node !== n.id && u.resource === 'oven' && u.temp !== n.step.temp && u.temp !== null && n.step.temp !== null && u.until > from && u.from < until);
		if (latest > n.start && !clash(latest, latest + n.step.handsOn + n.step.wait)) {
			n.start = latest;
			n.handsOnEnd = latest + n.step.handsOn;
			n.end = n.handsOnEnd + n.step.wait;
			const u = use.find((x) => x.node === n.id);
			if (u) {
				u.from = n.start;
				u.until = n.end;
			}
		}
	}
	const entries: TimelineEntry[] = topo
		.filter((n) => n.start >= 0)
		.map((n) => ({
			sectionKey: n.section.key,
			sectionName: n.section.name,
			stepIndex: n.index,
			text: n.step.text,
			start: n.start,
			handsOnEnd: n.handsOnEnd,
			end: n.end,
			wait: n.step.wait,
			resource: n.step.resource,
			preheat: n.step.preheat,
			source: n.step.source
		}))
		.sort((a, b) => a.start - b.start || a.end - b.end);
	const totalMinutes = Math.max(0, ...entries.map((e) => e.end));
	const activeMinutes = entries.reduce((a, e) => a + (e.handsOnEnd - e.start), 0);
	// one dish after the other, each dish's own steps in order (preheating in the background)
	let sequentialMinutes = 0;
	for (const sec of sections) {
		const steps = timeSteps(sec);
		let tt = 0;
		let heatedAt = 0;
		for (const st of steps) {
			if (st.preheat) {
				tt += st.handsOn;
				heatedAt = tt + st.wait;
				continue;
			}
			if (st.resource === 'oven') tt = Math.max(tt, heatedAt);
			tt += st.handsOn + st.wait;
		}
		sequentialMinutes += tt;
	}
	return { entries, totalMinutes, sequentialMinutes, activeMinutes, estimated };
}
