// Single-user authentication: one password (APP_PASSWORD), long-lived sessions stored in SQLite.
import crypto from 'node:crypto';
import { getDb } from './db';

export const SESSION_COOKIE = 'meals_session';
const SESSION_DAYS = 180;
const MAX_FAILS = 5;
const LOCK_MINUTES = 15;

function sha256(s: string): Buffer {
	return crypto.createHash('sha256').update(s).digest();
}

export function passwordConfigured(): boolean {
	return !!process.env.APP_PASSWORD;
}

export function checkPassword(input: string): boolean {
	const expected = process.env.APP_PASSWORD;
	if (!expected) return false;
	return crypto.timingSafeEqual(sha256(input), sha256(expected));
}

// --- brute-force protection (per client address, in memory) ---
const attempts = new Map<string, { fails: number; until: number }>();

export function isLocked(ip: string): number {
	const a = attempts.get(ip);
	if (!a || a.until < Date.now()) return 0;
	return Math.ceil((a.until - Date.now()) / 60000);
}

export function recordFailure(ip: string) {
	const a = attempts.get(ip) ?? { fails: 0, until: 0 };
	a.fails++;
	if (a.fails >= MAX_FAILS) {
		a.until = Date.now() + LOCK_MINUTES * 60000;
		a.fails = 0;
	}
	attempts.set(ip, a);
}

export function clearFailures(ip: string) {
	attempts.delete(ip);
}

// --- sessions ---
export function createSession(userAgent: string | null): { token: string; maxAge: number } {
	const token = crypto.randomBytes(32).toString('base64url');
	const now = Date.now();
	getDb()
		.prepare('INSERT INTO sessions (id, created_at, expires_at, user_agent) VALUES (?, ?, ?, ?)')
		.run(sha256(token).toString('hex'), now, now + SESSION_DAYS * 86400000, userAgent?.slice(0, 200) ?? null);
	return { token, maxAge: SESSION_DAYS * 86400 };
}

/** Returns true if the session is valid; extends sessions that are more than a day old. */
export function validateSession(token: string | undefined): boolean {
	if (!token) return false;
	const id = sha256(token).toString('hex');
	const row = getDb().prepare('SELECT expires_at FROM sessions WHERE id = ?').get(id) as { expires_at: number } | undefined;
	if (!row) return false;
	const now = Date.now();
	if (row.expires_at < now) {
		getDb().prepare('DELETE FROM sessions WHERE id = ?').run(id);
		return false;
	}
	if (row.expires_at - now < (SESSION_DAYS - 1) * 86400000) {
		getDb().prepare('UPDATE sessions SET expires_at = ? WHERE id = ?').run(now + SESSION_DAYS * 86400000, id);
	}
	return true;
}

export function deleteSession(token: string | undefined) {
	if (!token) return;
	getDb().prepare('DELETE FROM sessions WHERE id = ?').run(sha256(token).toString('hex'));
}

export function deleteAllSessions() {
	getDb().prepare('DELETE FROM sessions').run();
}

export function purgeExpiredSessions() {
	getDb().prepare('DELETE FROM sessions WHERE expires_at < ?').run(Date.now());
}
