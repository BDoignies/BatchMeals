import { endpoint } from '#lib/server/http';
import { generatePlan, type GenerateInput, type SlotRequest } from '#lib/server/recommender';
import { allRecipes } from '#lib/server/recipes';
import { getSettings } from '#lib/server/settings';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Validates the request and fills anything missing from the saved settings. */
function normalizeInput(body: Record<string, unknown>): GenerateInput {
	const s = getSettings();
	if (!Array.isArray(body.slots) || !body.slots.length) throw new Error('Aucun repas à planifier');
	const slots: SlotRequest[] = body.slots.map((x: unknown) => {
		const o = (x ?? {}) as Record<string, unknown>;
		const date = String(o.date ?? '');
		const slot = o.slot === 'lunch' || o.slot === 'dinner' ? o.slot : null;
		if (!DATE_RE.test(date) || !slot) throw new Error('Créneau invalide');
		const people = Number(o.people);
		return { date, slot, people: Number.isFinite(people) && people > 0 ? Math.min(people, 50) : s.people };
	});
	if (slots.length > 60) throw new Error('Trop de repas d’un coup (60 max)');
	const bool = (v: unknown, d: boolean) => (typeof v === 'boolean' ? v : d);
	const level = Number(body.batchLevel);
	const maxActive = Number(body.maxActiveMinutes);
	const ids = (v: unknown) => (Array.isArray(v) ? v.map(Number).filter((n) => Number.isInteger(n)) : undefined);
	let only = ids(body.only);
	if (body.only === 'favorites') {
		only = allRecipes().filter((r) => r.favorite).map((r) => r.id);
		if (!only.length) throw new Error('Aucune recette en favori');
	}
	return {
		slots,
		batchLevel: ([0, 1, 2, 3].includes(level) ? level : s.batchLevel) as GenerateInput['batchLevel'],
		avoidOffSeason: bool(body.avoidOffSeason, s.avoidOffSeason),
		useInventory: bool(body.useInventory, s.useInventory),
		useLeftovers: bool(body.useLeftovers, true),
		diet: (['any', 'pescetarian', 'vegetarian', 'vegan'].includes(body.diet as string) ? body.diet : s.diet) as GenerateInput['diet'],
		freezer: bool(body.freezer, s.freezer),
		equipment: Array.isArray(body.equipment) ? body.equipment.map(String) : s.equipment,
		maxActiveMinutes: Number.isFinite(maxActive) && maxActive > 0 ? maxActive : s.maxActiveMinutes,
		weights: { ...s.weights, ...((body.weights as object) ?? {}) },
		locked: Array.isArray(body.locked) ? (body.locked as GenerateInput['locked']) : [],
		exclude: ids(body.exclude) ?? [],
		only,
		disliked: ids(body.disliked) ?? s.dislikedFoods,
		// "maxItems": a number, or null for no limit; absent: the saved setting
		maxItems: body.maxItems === null ? null : Number.isInteger(Number(body.maxItems)) && Number(body.maxItems) > 0 ? Number(body.maxItems) : s.maxItems,
		shoppingMode: body.shoppingMode === 'once' || body.shoppingMode === 'multiple' ? body.shoppingMode : s.shoppingMode,
		shoppingDate: typeof body.shoppingDate === 'string' && DATE_RE.test(body.shoppingDate) ? body.shoppingDate : undefined,
		seed: Number.isFinite(Number(body.seed)) ? Number(body.seed) : undefined
	};
}

export const POST = endpoint(async ({ request }) => generatePlan(normalizeInput(await request.json())));
