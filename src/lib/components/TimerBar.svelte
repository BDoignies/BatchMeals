<script lang="ts">
	import { timers, clock, stopTimer, addTime, remaining } from '#lib/timers.svelte';
</script>

{#if timers.length}
	<div class="timers" role="status">
		{#each timers as t (t.id)}
			<div class="timer" class:done={t.done}>
				<span class="time">{t.done ? '⏰' : remaining(t, clock.now)}</span>
				<span class="label">{t.label}</span>
				<button onclick={() => addTime(t.id, 1)} aria-label="Ajouter une minute">+1</button>
				<button onclick={() => stopTimer(t.id)} aria-label="Arrêter">✕</button>
			</div>
		{/each}
	</div>
{/if}

<style>
	.timers {
		position: fixed;
		top: calc(env(safe-area-inset-top) + 8px);
		left: 50%;
		transform: translateX(-50%);
		z-index: 90;
		display: flex;
		flex-direction: column;
		gap: 0.35rem;
		width: min(94vw, 420px);
	}
	.timer {
		display: flex;
		align-items: center;
		gap: 0.6rem;
		padding: 0.45rem 0.5rem 0.45rem 0.8rem;
		border-radius: 12px;
		background: var(--text);
		color: var(--bg);
		box-shadow: 0 6px 24px rgb(0 0 0 / 20%);
	}
	.timer.done {
		background: var(--accent);
		color: #fff;
		animation: blink 1s infinite;
	}
	.time {
		font-weight: 800;
		font-variant-numeric: tabular-nums;
		min-width: 3.6em;
	}
	.label {
		flex: 1;
		font-size: 0.85rem;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	button {
		all: unset;
		cursor: pointer;
		padding: 0.25rem 0.5rem;
		border-radius: 8px;
		font-size: 0.85rem;
		font-weight: 700;
		background: rgb(255 255 255 / 15%);
	}
	@keyframes blink {
		50% {
			opacity: 0.75;
		}
	}
</style>
