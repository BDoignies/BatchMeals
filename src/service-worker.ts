/// <reference types="@sveltejs/kit" />
/// <reference no-default-lib="true"/>
/// <reference lib="esnext" />
/// <reference lib="webworker" />
// Offline support: app files are cached at install; pages and their data are cached as you browse
// (network first), so recipes, the plan and the shopping list stay readable without a connection.
import { assets, immutable } from '$app/manifest';
import { version } from '$app/env';

const sw = self as unknown as ServiceWorkerGlobalScope;
const STATIC = `static-${version}`;
const PAGES = `pages-${version}`;
// photos never change under a given name: kept across versions
const PHOTOS = 'photos';
const abs = (p: string) => (p.startsWith('/') ? p : '/' + p);
const PRECACHE = [...immutable.map((f) => abs(f.path)), ...assets.map((f) => abs(f.path))];

sw.addEventListener('install', (event) => {
	event.waitUntil(
		caches
			.open(STATIC)
			.then((c) => c.addAll(PRECACHE))
			.then(() => sw.skipWaiting())
	);
});

sw.addEventListener('activate', (event) => {
	event.waitUntil(
		caches
			.keys()
			.then((keys) => Promise.all(keys.filter((k) => k !== STATIC && k !== PAGES && k !== PHOTOS).map((k) => caches.delete(k))))
			.then(() => sw.clients.claim())
	);
});

sw.addEventListener('fetch', (event) => {
	const req = event.request;
	if (req.method !== 'GET') return;
	const url = new URL(req.url);
	if (url.origin !== sw.location.origin) return;
	// never cache API calls (always fresh data, auth)
	if (url.pathname.startsWith('/api/')) return;

	if (PRECACHE.includes(url.pathname)) {
		event.respondWith(caches.match(req).then((r) => r ?? fetch(req)));
		return;
	}

	// recipe photos: from the cache once seen (readable offline)
	if (url.pathname.startsWith('/photos/')) {
		event.respondWith(
			caches.open(PHOTOS).then(async (cache) => {
				const hit = await cache.match(req);
				if (hit) return hit;
				const res = await fetch(req);
				if (res.ok && !res.redirected && (res.headers.get('content-type') ?? '').startsWith('image/')) cache.put(req, res.clone());
				return res;
			})
		);
		return;
	}

	// pages and their data (__data.json): network first, cache fallback
	event.respondWith(
		(async () => {
			try {
				const res = await fetch(req);
				if (res.ok && !res.redirected && (res.headers.get('content-type') ?? '').match(/text\/html|application\/json/)) {
					const cache = await caches.open(PAGES);
					cache.put(req, res.clone());
				}
				return res;
			} catch (err) {
				const cached = await caches.match(req);
				if (cached) return cached;
				if (req.mode === 'navigate') {
					const home = await caches.match('/');
					if (home) return home;
				}
				throw err;
			}
		})()
	);
});
