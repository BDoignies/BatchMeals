<script lang="ts">
	import { toasts } from '#lib/toast.svelte';
</script>

<div class="toasts" aria-live="polite">
	{#each toasts as t (t.id)}
		<div class="toast" class:error={t.kind === 'error'}>{t.text}</div>
	{/each}
</div>

<style>
	.toasts {
		position: fixed;
		left: 50%;
		transform: translateX(-50%);
		bottom: calc(var(--nav-h) + env(safe-area-inset-bottom) + 12px);
		z-index: 100;
		display: flex;
		flex-direction: column;
		gap: 0.4rem;
		width: min(92vw, 420px);
		pointer-events: none;
	}
	.toast {
		background: var(--text);
		color: var(--bg);
		padding: 0.7rem 1rem;
		border-radius: 12px;
		font-size: 0.92rem;
		box-shadow: 0 6px 24px rgb(0 0 0 / 20%);
		animation: pop 0.18s ease-out;
	}
	.toast.error {
		background: var(--danger);
		color: #fff;
	}
	@keyframes pop {
		from {
			transform: translateY(8px);
			opacity: 0;
		}
	}
	@media (min-width: 900px) {
		.toasts {
			bottom: 24px;
		}
	}
</style>
