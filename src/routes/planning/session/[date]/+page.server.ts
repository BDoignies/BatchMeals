import { error } from '@sveltejs/kit';
import { sessionDetail } from '#lib/server/sessions';
import { getSettings } from '#lib/server/settings';

export function load({ params }) {
	if (!/^\d{4}-\d{2}-\d{2}$/.test(params.date)) error(404, 'Session introuvable');
	const detail = sessionDetail(params.date);
	if (!detail.batches.length) error(404, 'Rien à cuisiner ce jour-là');
	const settings = getSettings();
	return { date: params.date, ...detail, useInventory: settings.useInventory, disliked: settings.dislikedFoods };
}
