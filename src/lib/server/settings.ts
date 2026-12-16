import { getDb } from './db';
import { invalidate } from './cache';
import { DEFAULT_SETTINGS } from '#lib/constants';
import type { Settings } from '#lib/types';

export function getSettings(): Settings {
	const rows = getDb().prepare('SELECT key, value FROM settings').all() as { key: string; value: string }[];
	const s = structuredClone(DEFAULT_SETTINGS) as unknown as Record<string, unknown>;
	for (const r of rows) {
		try {
			s[r.key] = JSON.parse(r.value);
		} catch {
			/* ignore broken values */
		}
	}
	const out = s as unknown as Settings;
	out.weights = { ...DEFAULT_SETTINGS.weights, ...(out.weights ?? {}) };
	out.slots = { ...DEFAULT_SETTINGS.slots, ...(out.slots ?? {}) };
	out.dislikedFoods = Array.isArray(out.dislikedFoods) ? out.dislikedFoods.map(Number).filter(Number.isInteger) : [];
	out.shoppingMode = out.shoppingMode === 'once' ? 'once' : 'multiple';
	out.maxItems = Number.isInteger(Number(out.maxItems)) && Number(out.maxItems) > 0 ? Number(out.maxItems) : null;
	return out;
}

export function saveSettings(patch: Partial<Settings>) {
	const allowed = Object.keys(DEFAULT_SETTINGS);
	const stmt = getDb().prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)');
	getDb().transaction(() => {
		for (const [k, v] of Object.entries(patch)) {
			if (!allowed.includes(k) || v === undefined) continue;
			stmt.run(k, JSON.stringify(v));
		}
	})();
	// disliked foods change how sub-recipes are computed
	if ('dislikedFoods' in patch) invalidate();
}
