// Browser helpers.
import { toast } from './toast.svelte';

export async function api<T = unknown>(method: string, url: string, body?: unknown): Promise<T> {
	// Mutations always carry a JSON body: a request without Content-Type is treated by SvelteKit as a
	// cross-site form submission, which fails its origin check behind a proxy or on plain-HTTP LAN access.
	const mutating = method !== 'GET' && method !== 'HEAD';
	const res = await fetch(url, {
		method,
		headers: mutating || body !== undefined ? { 'Content-Type': 'application/json', Accept: 'application/json' } : { Accept: 'application/json' },
		body: body !== undefined ? JSON.stringify(body) : mutating ? '{}' : undefined
	});
	let data: unknown = null;
	try {
		data = await res.json();
	} catch {
		/* empty body */
	}
	if (res.status === 401 && typeof window !== 'undefined') {
		window.location.href = '/login?next=' + encodeURIComponent(location.pathname);
	}
	if (!res.ok) throw new Error((data as { message?: string })?.message ?? `Erreur ${res.status}`);
	return data as T;
}

/** Run an API call, show errors as a toast, optionally a success message. */
export async function act<T>(fn: () => Promise<T>, success?: string): Promise<T | undefined> {
	try {
		const r = await fn();
		if (success) toast(success);
		return r;
	} catch (e) {
		toast((e as Error).message, 'error');
		return undefined;
	}
}
