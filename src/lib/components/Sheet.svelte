<script lang="ts">
	import type { Snippet } from 'svelte';

	let {
		open = $bindable(false),
		title = '',
		tall = false,
		children,
		footer
	}: {
		open?: boolean;
		title?: string;
		/** Use most of the screen (for searching in a list). */
		tall?: boolean;
		children: Snippet;
		footer?: Snippet;
	} = $props();

	function onkeydown(e: KeyboardEvent) {
		if (e.key === 'Escape') open = false;
	}
</script>

<svelte:window {onkeydown} />

{#if open}
	<div class="backdrop" role="presentation" onclick={() => (open = false)}></div>
	<div class="sheet" class:tall role="dialog" aria-modal="true" aria-label={title}>
		<div class="handle"></div>
		<header>
			<h2>{title}</h2>
			<button class="icon-btn" aria-label="Fermer" onclick={() => (open = false)}>✕</button>
		</header>
		<div class="body">
			{@render children()}
		</div>
		{#if footer}
			<footer>{@render footer()}</footer>
		{/if}
	</div>
{/if}

<style>
	.backdrop {
		position: fixed;
		inset: 0;
		background: rgb(0 0 0 / 40%);
		z-index: 60;
		animation: fade 0.15s;
	}
	.sheet {
		position: fixed;
		z-index: 61;
		left: 0;
		right: 0;
		bottom: 0;
		max-height: 92dvh;
		display: flex;
		flex-direction: column;
		background: var(--surface);
		border-radius: 20px 20px 0 0;
		box-shadow: 0 -8px 30px rgb(0 0 0 / 20%);
		animation: up 0.2s ease-out;
		padding-bottom: env(safe-area-inset-bottom);
	}
	.sheet.tall {
		height: 85dvh;
	}
	.handle {
		width: 40px;
		height: 4px;
		border-radius: 2px;
		background: var(--border);
		margin: 8px auto 0;
	}
	header {
		display: flex;
		align-items: center;
		justify-content: space-between;
		padding: 0.4rem 0.6rem 0.2rem 1rem;
	}
	header h2 {
		margin: 0;
		font-size: 1.1rem;
	}
	.body {
		flex: 1;
		min-height: 0;
		overflow-y: auto;
		padding: 0.5rem 1rem 1rem;
		overscroll-behavior: contain;
	}
	footer {
		padding: 0.7rem 1rem;
		border-top: 1px solid var(--border);
		display: flex;
		gap: 0.5rem;
		justify-content: flex-end;
	}
	@media (min-width: 700px) {
		.sheet {
			left: 50%;
			right: auto;
			bottom: auto;
			top: 50%;
			transform: translate(-50%, -50%);
			width: min(620px, 94vw);
			border-radius: 18px;
			max-height: 86vh;
			animation: fade 0.15s;
		}
		.sheet.tall {
			height: min(680px, 86vh);
		}
		.handle {
			display: none;
		}
	}
	@keyframes up {
		from {
			transform: translateY(40px);
			opacity: 0.5;
		}
	}
	@keyframes fade {
		from {
			opacity: 0;
		}
	}
</style>
