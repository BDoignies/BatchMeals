import { planView } from '#lib/server/planview';
import { getSettings } from '#lib/server/settings';
import { getContext } from '#lib/server/cache';
import { leftovers, planDeduction } from '#lib/server/inventory';
import { batchNeeds, pendingBatches } from '#lib/server/plan';
import { upcomingSessions } from '#lib/server/sessions';
import { addDays, parseISODate, toISODate, today } from '#lib/text';

export function load({ url }) {
	const settings = getSettings();
	let from = url.searchParams.get('du') ?? '';
	if (!/^\d{4}-\d{2}-\d{2}$/.test(from)) {
		// start on Monday of the current week
		const d = parseISODate(today());
		const dow = (d.getDay() + 6) % 7;
		d.setDate(d.getDate() - dow);
		from = toISODate(d);
	}
	const to = addDays(from, 6);
	const ctx = getContext();
	const recipes = [...ctx.recipes.values()]
		.filter((r) => r.kind !== 'composant')
		.map((r) => ({ id: r.id, name: r.name, kind: r.kind, activeMinutes: r.activeMinutes }));
	const pending = pendingBatches().map((b) => ({
		id: b.id,
		recipeName: ctx.recipes.get(b.recipeId)?.name ?? '?',
		cookDate: b.cookDate,
		portions: b.portions,
		deduction: settings.useInventory ? planDeduction(batchNeeds(b)) : []
	}));
	return {
		from,
		to,
		meals: planView(from, to),
		settings,
		recipes,
		pending,
		sessions: upcomingSessions(),
		leftovers: leftovers().map((l) => ({ ...l, name: ctx.recipes.get(l.recipeId)?.name ?? '?' }))
	};
}
