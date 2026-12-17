<script lang="ts">
	// Timed plan of a cooking session: the steps of every dish interleaved for one cook.
	import type { Timeline, TimelineEntry } from '#lib/cooking';
	import { startTimer } from '#lib/timers.svelte';
	import { formatMinutes } from '#lib/text';
	import StepText from './StepText.svelte';

	let {
		timeline,
		big = false,
		storageKey
	}: {
		timeline: Timeline;
		big?: boolean;
		/** Same key as the recipe-by-recipe view, so ticks are shared. */
		storageKey: string;
	} = $props();

	const doneKey = () => 'cook:' + storageKey;
	const startKey = () => 'cook:' + storageKey + '-start';
	function load(): Set<string> {
		if (typeof localStorage === 'undefined') return new Set();
		try {
			return new Set(JSON.parse(localStorage.getItem(doneKey()) ?? '[]'));
		} catch {
			return new Set();
		}
	}
	let done = $state<Set<string>>(load());
	let startedAt = $state<number | null>(typeof localStorage !== 'undefined' && localStorage.getItem(startKey()) ? Number(localStorage.getItem(startKey())) : null);

	const keyOf = (e: TimelineEntry) => `${e.sectionKey}:s${e.stepIndex}${e.preheat ? 'p' : ''}`;
	function toggle(e: TimelineEntry) {
		const n = new Set(done);
		const k = keyOf(e);
		if (n.has(k)) n.delete(k);
		else n.add(k);
		done = n;
		localStorage.setItem(doneKey(), JSON.stringify([...n]));
	}
	function start() {
		startedAt = Date.now();
		now = startedAt;
		localStorage.setItem(startKey(), String(startedAt));
	}
	function reset() {
		startedAt = null;
		localStorage.removeItem(startKey());
	}

	const pad = (n: number) => String(n).padStart(2, '0');
	function when(m: number): string {
		if (startedAt === null) return `${Math.floor(m / 60)}:${pad(m % 60)}`;
		const d = new Date(startedAt + m * 60000);
		return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
	}
	let now = $state(Date.now());
	$effect(() => {
		if (startedAt === null) return;
		const id = setInterval(() => (now = Date.now()), 30_000);
		return () => clearInterval(id);
	});
	const elapsed = $derived(startedAt === null ? null : (now - startedAt) / 60000);
	const where = (r: TimelineEntry['resource']) => (r === 'oven' ? '🔥 four' : r === 'hob' ? '🍳 sur le feu' : '⏳');
	const saved = $derived(timeline.sequentialMinutes - timeline.totalMinutes);
	// what runs on its own while this step is done
	function running(e: TimelineEntry): TimelineEntry[] {
		return timeline.entries.filter((o) => o !== e && o.wait > 0 && o.handsOnEnd <= e.start && o.end > e.start);
	}
</script>

<div class="head card flat">
	<p class="small">
		Tout est prêt en <b>≈ {formatMinutes(timeline.totalMinutes)}</b>{#if saved >= 5}, au lieu de {formatMinutes(timeline.sequentialMinutes)} en enchaînant les plats{/if}, dont {formatMinutes(timeline.activeMinutes)} les mains occupées.
	</p>
	{#if startedAt === null}
		<button class="btn primary small" onclick={start}>▶ Commencer maintenant</button>
		<span class="tiny muted">pour afficher les heures</span>
	{:else}
		<span class="small">Commencé à {when(0)}</span>
		<button class="btn small ghost" onclick={reset}>Remettre à zéro</button>
	{/if}
	{#if timeline.estimated}
		<p class="tiny muted">
			{timeline.estimated} étape{timeline.estimated > 1 ? 's' : ''} sans durée dans la recette : leur temps est estimé à partir du temps actif. Pour préciser, ajoutez dans l’étape <code>[5 min]</code> (les mains occupées) ou <code>[four 25 min]</code>, <code>[feu 20 min]</code>, <code>[passif 1 h]</code> (sans surveillance).
		</p>
	{/if}
</div>

<ol class="tl" class:big>
	{#each timeline.entries as e (keyOf(e) + e.start)}
		{@const k = keyOf(e)}
		{@const bg = running(e)}
		{@const current = elapsed !== null && elapsed >= e.start && elapsed < Math.max(e.handsOnEnd, e.start + 1)}
		<li class:done={done.has(k)} class:now={current} class:passive={e.wait > 0}>
			<span class="when">{when(e.start)}</span>
			<div class="body">
				<button class="step" onclick={() => toggle(e)}>
					<span class="dish">{e.sectionName}</span>
					<StepText parts={e.parts} />
					{#if e.source === 'estimate'}<span class="tiny muted"> · ≈ {formatMinutes(e.handsOnEnd - e.start)}</span>{/if}
				</button>
				{#if e.wait > 0}
					<div class="wait small">
						{where(e.resource)}
						{e.preheat ? 'chauffe' : 'cuit tout seul'}
						{formatMinutes(e.wait)}, jusqu’à {when(e.end)}
						{#if e.wait >= 3}<button class="timer-btn" onclick={() => startTimer(`${e.sectionName}`, e.wait)}>⏱ {formatMinutes(e.wait)}</button>{/if}
					</div>
				{/if}
				{#if bg.length && e.wait === 0}
					<div class="tiny muted">Pendant ce temps : {bg.map((o) => o.sectionName + (o.resource === 'oven' ? ' au four' : o.resource === 'hob' ? ' sur le feu' : '')).join(', ')}</div>
				{/if}
			</div>
		</li>
	{/each}
	<li class="end">
		<span class="when">{when(timeline.totalMinutes)}</span>
		<div class="body small"><b>Tout est prêt</b></div>
	</li>
</ol>

<style>
	.head {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.5rem;
		padding: 0.7rem 0.8rem;
		margin-bottom: 0.7rem;
	}
	.head p {
		margin: 0;
		flex: 1 1 100%;
	}
	code {
		font-size: 0.85em;
		background: var(--surface-2, rgba(0, 0, 0, 0.05));
		padding: 0 0.25rem;
		border-radius: 4px;
	}
	.tl {
		list-style: none;
		padding: 0;
		margin: 0;
		display: flex;
		flex-direction: column;
		gap: 0.45rem;
	}
	.tl li {
		display: flex;
		gap: 0.55rem;
		align-items: flex-start;
	}
	.when {
		flex: none;
		width: 2.9rem;
		text-align: right;
		font-variant-numeric: tabular-nums;
		font-weight: 700;
		font-size: 0.85rem;
		color: var(--muted);
		padding-top: 0.75rem;
	}
	.body {
		flex: 1;
		min-width: 0;
	}
	.step {
		all: unset;
		box-sizing: border-box;
		display: block;
		width: 100%;
		padding: 0.65rem 0.8rem;
		background: var(--surface);
		border: 1px solid var(--border);
		border-radius: var(--radius-sm);
		cursor: pointer;
	}
	.big .step {
		font-size: 1.15rem;
		padding: 0.95rem;
	}
	.dish {
		display: block;
		font-size: 0.75rem;
		font-weight: 700;
		color: var(--primary);
		text-transform: uppercase;
		letter-spacing: 0.02em;
	}
	li.passive .step {
		border-left: 4px solid var(--warn, #d98c1f);
	}
	li.now .step {
		outline: 2px solid var(--primary);
	}
	li.now .when {
		color: var(--primary);
	}
	li.done .step {
		opacity: 0.45;
		text-decoration: line-through;
	}
	.wait {
		margin: 0.25rem 0 0 0.3rem;
		color: var(--muted);
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.4rem;
	}
	.timer-btn {
		all: unset;
		cursor: pointer;
		padding: 0.2rem 0.55rem;
		border-radius: 999px;
		background: var(--primary-soft);
		color: var(--primary);
		font-size: 0.82rem;
		font-weight: 700;
	}
	.end .body {
		padding-top: 0.7rem;
	}
</style>
