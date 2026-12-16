/// <reference types="vitest/config" />
import adapter from '@sveltejs/adapter-node';
import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig } from 'vite';

export default defineConfig({
	plugins: [
		sveltekit({
			adapter: adapter({ out: 'build' }),
			// CSRF is checked in hooks.server.ts (Sec-Fetch-Site / Origin host), which works behind a reverse
			// proxy and on plain-HTTP LAN access, where SvelteKit's own origin comparison cannot.
			csrf: { trustedOrigins: ['*'] }
		})
	],
	test: {
		include: ['tests/**/*.test.ts'],
		environment: 'node'
	}
});
