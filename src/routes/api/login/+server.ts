import { json } from '@sveltejs/kit';
import { checkPassword, clearFailures, createSession, isLocked, passwordConfigured, recordFailure, SESSION_COOKIE } from '#lib/server/auth';

/** Client IP for the lockout. With ADDRESS_HEADER set, direct LAN requests lack the header and adapter-node throws. */
function clientIp(getClientAddress: () => string): string {
	try {
		return getClientAddress() || 'unknown';
	} catch {
		return 'direct';
	}
}

export async function POST({ request, cookies, getClientAddress }) {
	const ip = clientIp(getClientAddress);
	const locked = isLocked(ip);
	if (locked) return json({ message: `Trop d’essais. Réessayez dans ${locked} min.` }, { status: 429 });
	if (!passwordConfigured()) return json({ message: 'APP_PASSWORD n’est pas configuré sur le serveur.' }, { status: 500 });
	const { password } = await request.json().catch(() => ({ password: '' }));
	if (typeof password !== 'string' || !checkPassword(password)) {
		recordFailure(ip);
		await new Promise((r) => setTimeout(r, 600));
		return json({ message: 'Mot de passe incorrect' }, { status: 401 });
	}
	clearFailures(ip);
	const { token, maxAge } = createSession(request.headers.get('user-agent'));
	// Node itself only speaks plain HTTP: the cookie is "Secure" only when an HTTPS reverse proxy says so
	// (adapter-node reports https whenever ORIGIN/PROTOCOL_HEADER are unset, so url.protocol can't be trusted here).
	const secure = process.env.COOKIE_SECURE === 'true' || request.headers.get('x-forwarded-proto')?.split(',')[0].trim() === 'https';
	cookies.set(SESSION_COOKIE, token, { path: '/', httpOnly: true, sameSite: 'lax', secure, maxAge });
	return json({ ok: true });
}
