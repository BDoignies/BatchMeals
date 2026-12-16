<script lang="ts">
	import '../app.css';
	import { page } from '$app/state';
	import Icon from '#lib/components/Icon.svelte';
	import Toasts from '#lib/components/Toasts.svelte';
	import TimerBar from '#lib/components/TimerBar.svelte';

	let { children } = $props();

	const tabs = [
		{ href: '/', label: 'Accueil', icon: 'home' },
		{ href: '/recettes', label: 'Recettes', icon: 'book' },
		{ href: '/planning', label: 'Planning', icon: 'calendar' },
		{ href: '/courses', label: 'Courses', icon: 'cart' },
		{ href: '/plus', label: 'Plus', icon: 'more' }
	];
	const desktopExtra = [
		{ href: '/stock', label: 'Stock & restes', icon: 'box' },
		{ href: '/ingredients', label: 'Ingrédients', icon: 'carrot' },
		{ href: '/import', label: 'Importer', icon: 'import' },
		{ href: '/reglages', label: 'Réglages', icon: 'gear' }
	];
	const plusPaths = ['/plus', '/stock', '/ingredients', '/import', '/reglages'];

	function active(href: string) {
		const p = page.url.pathname;
		if (href === '/') return p === '/';
		if (href === '/plus') return plusPaths.some((x) => p.startsWith(x));
		return p.startsWith(href);
	}
	const bare = $derived(page.url.pathname === '/login');
</script>

{#if bare}
	{@render children()}
{:else}
	<div class="shell">
		<nav class="side" aria-label="Navigation">
			<div class="brand"><span>🥕</span> Repas</div>
			{#each [...tabs.filter((t) => t.href !== '/plus'), ...desktopExtra] as t}
				<a href={t.href} class:on={page.url.pathname === t.href || (t.href !== '/' && page.url.pathname.startsWith(t.href))}>
					<Icon name={t.icon} />
					{t.label}
				</a>
			{/each}
		</nav>
		<main>
			{@render children()}
		</main>
		<nav class="tabs" aria-label="Navigation">
			{#each tabs as t}
				<a href={t.href} class:on={active(t.href)}>
					<Icon name={t.icon} />
					<span>{t.label}</span>
				</a>
			{/each}
		</nav>
	</div>
{/if}
<Toasts />
<TimerBar />

<style>
	.shell {
		min-height: 100dvh;
	}
	main {
		max-width: 880px;
		margin: 0 auto;
		padding: calc(env(safe-area-inset-top) + 0.9rem) 1rem calc(var(--nav-h) + env(safe-area-inset-bottom) + 1.5rem);
	}
	.tabs {
		position: fixed;
		bottom: 0;
		left: 0;
		right: 0;
		z-index: 50;
		display: grid;
		grid-template-columns: repeat(5, 1fr);
		height: calc(var(--nav-h) + env(safe-area-inset-bottom));
		padding-bottom: env(safe-area-inset-bottom);
		background: color-mix(in srgb, var(--surface) 92%, transparent);
		backdrop-filter: blur(12px);
		border-top: 1px solid var(--border);
	}
	.tabs a {
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		gap: 2px;
		color: var(--muted);
		font-size: 0.7rem;
		font-weight: 600;
	}
	.tabs a.on {
		color: var(--primary);
	}
	.side {
		display: none;
	}
	@media (min-width: 900px) {
		.tabs {
			display: none;
		}
		.side {
			display: flex;
			flex-direction: column;
			gap: 2px;
			position: fixed;
			top: 0;
			bottom: 0;
			left: 0;
			width: 230px;
			padding: 1.2rem 0.8rem;
			background: var(--surface);
			border-right: 1px solid var(--border);
		}
		.brand {
			font-weight: 800;
			font-size: 1.25rem;
			padding: 0.2rem 0.7rem 1rem;
		}
		.side a {
			display: flex;
			align-items: center;
			gap: 0.7rem;
			padding: 0.6rem 0.75rem;
			border-radius: 10px;
			color: var(--text);
			font-weight: 600;
			font-size: 0.95rem;
		}
		.side a:hover {
			background: var(--surface-2);
		}
		.side a.on {
			background: var(--primary-soft);
			color: var(--primary);
		}
		main {
			margin-left: 230px;
			margin-right: 0;
			padding: 1.6rem 2rem 3rem;
			max-width: 1000px;
		}
	}
	@media (min-width: 1300px) {
		main {
			margin-left: calc(230px + (100vw - 230px - 1000px) / 2);
		}
	}
</style>
