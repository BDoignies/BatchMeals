import { json, type RequestEvent } from '@sveltejs/kit';

/** Wrap an endpoint: thrown errors become 400 JSON responses with a French message. */
export function endpoint<E extends RequestEvent>(fn: (e: E) => unknown | Promise<unknown>) {
	return async (e: E) => {
		try {
			const out = await fn(e);
			if (out instanceof Response) return out;
			return json(out ?? { ok: true });
		} catch (err) {
			const msg = (err as Error).message ?? 'Erreur';
			if (/UNIQUE constraint failed: foods.name/.test(msg)) return json({ message: 'Un ingrédient porte déjà ce nom' }, { status: 400 });
			// plain Errors are validation messages meant for the user; anything else is a bug
			if (err instanceof Error && err.constructor === Error) console.warn('[meals]', e.request.method, e.url.pathname, '→', msg);
			else console.error('[meals]', err);
			return json({ message: msg }, { status: 400 });
		}
	};
}

export function id(params: Record<string, string>, key = 'id'): number {
	const n = Number(params[key]);
	if (!Number.isInteger(n) || n <= 0) throw new Error('Identifiant invalide');
	return n;
}
