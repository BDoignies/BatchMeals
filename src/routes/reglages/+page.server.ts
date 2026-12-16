import { getSettings } from '#lib/server/settings';
import { getMeta, getDb } from '#lib/server/db';
import { getContext } from '#lib/server/cache';

export function load() {
	const sessions = (getDb().prepare('SELECT COUNT(*) AS n FROM sessions').get() as { n: number }).n;
	const foods = [...getContext().foods.values()].map((f) => ({ type: 'food' as const, id: f.id, name: f.name, aliases: f.aliases }));
	return { settings: getSettings(), ciqualVersion: getMeta('ciqual_version'), sessions, foods };
}
