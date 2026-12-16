import { json, redirect } from '@sveltejs/kit';
import type { Handle, ServerInit } from '@sveltejs/kit/hooks';
import { getDb } from '#lib/server/db';
import { seedIfNeeded } from '#lib/server/seed';
import { passwordConfigured, purgeExpiredSessions, SESSION_COOKIE, validateSession } from '#lib/server/auth';

export const init: ServerInit = () => {
	if (!passwordConfigured()) {
		console.error('[meals] APP_PASSWORD n’est pas défini : la connexion est impossible tant qu’il ne l’est pas.');
	}
	getDb();
	seedIfNeeded();
	purgeExpiredSessions();
};

/** Older browsers without Sec-Fetch-Site: compare the Origin host with the requested host. */
function sameHost(origin: string, headers: Headers, url: URL): boolean {
	try {
		const host = new URL(origin).host;
		return host === url.host || host === headers.get('host') || host === headers.get('x-forwarded-host')?.split(',')[0].trim();
	} catch {
		return false;
	}
}

const PUBLIC = ['/login', '/api/login', '/manifest.webmanifest', '/service-worker.js', '/offline'];

export const handle: Handle = async ({ event, resolve }) => {
	const { url, request, cookies } = event;
	const path = url.pathname;
	const isApi = path.startsWith('/api/');

	// CSRF: state-changing requests must come from this site.
	if (request.method !== 'GET' && request.method !== 'HEAD' && request.method !== 'OPTIONS') {
		const origin = request.headers.get('origin');
		const site = request.headers.get('sec-fetch-site');
		if (!(site === 'same-origin' || (origin && sameHost(origin, request.headers, url)) || (!origin && !site))) {
			return json({ message: 'Requête refusée (origine)' }, { status: 403 });
		}
	}

	event.locals.authenticated = validateSession(cookies.get(SESSION_COOKIE));

	if (!event.locals.authenticated && !PUBLIC.includes(path)) {
		if (isApi) return json({ message: 'Non connecté' }, { status: 401 });
		const next = path === '/' ? '' : `?next=${encodeURIComponent(path + url.search)}`;
		redirect(303, `/login${next}`);
	}

	const response = await resolve(event);
	response.headers.set('X-Frame-Options', 'DENY');
	response.headers.set('X-Content-Type-Options', 'nosniff');
	response.headers.set('Referrer-Policy', 'same-origin');
	if (isApi) response.headers.set('Cache-Control', 'no-store');
	return response;
};
