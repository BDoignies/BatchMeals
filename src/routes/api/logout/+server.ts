import { json } from '@sveltejs/kit';
import { deleteAllSessions, deleteSession, SESSION_COOKIE } from '#lib/server/auth';

export async function POST({ cookies, url, request }) {
	if (url.searchParams.get('all') === '1') deleteAllSessions();
	else deleteSession(cookies.get(SESSION_COOKIE));
	const secure = process.env.COOKIE_SECURE === 'true' || request.headers.get('x-forwarded-proto')?.split(',')[0].trim() === 'https';
	cookies.delete(SESSION_COOKIE, { path: '/', secure });
	return json({ ok: true });
}
