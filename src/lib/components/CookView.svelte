<script lang="ts">
	import type { CookSection } from '#lib/cooking';
	import { markQuantities, stepDurations } from '#lib/cooking';
	import StepText from './StepText.svelte';
	import { startTimer } from '#lib/timers.svelte';
	import { formatMinutes, formatNumber } from '#lib/text';

	let {
		sections,
		big = false,
		ingredients = 'all',
		storageKey = null,
		numbered = false
	}: {
		sections: CookSection[];
		big?: boolean;
		/** Which sections list their ingredients ("subs": the main dish's are already shown elsewhere). */
		ingredients?: 'all' | 'subs' | 'none';
		/** Remember ticked items (e.g. per cooking session) in this browser. */
		storageKey?: string | null;
		/** Prefix section titles with their position in the suggested order. */
		numbered?: boolean;
	} = $props();

	function load(): Set<string> {
		if (!storageKey || typeof localStorage === 'undefined') return new Set();
		try {
			return new Set(JSON.parse(localStorage.getItem('cook:' + storageKey) ?? '[]'));
		} catch {
			return new Set();
		}
	}
	let done = $state<Set<string>>(load());
	function toggle(key: string) {
		const n = new Set(done);
		if (n.has(key)) n.delete(key);
		else n.add(key);
		done = n;
		if (storageKey) localStorage.setItem('cook:' + storageKey, JSON.stringify([...n]));
	}
	const showIngs = (s: CookSection) => ingredients === 'all' || (ingredients === 'subs' && s.isSub);
	const progress = (s: CookSection) => s.steps.filter((_, i) => done.has(`${s.key}:s${i}`)).length;
</script>

{#each sections as s, n (s.key)}
	<section class="cook" class:sub={s.isSub} id="cook-{s.key}">
		<header>
			<h3>
				{#if numbered}<span class="pos">{n + 1}</span>{/if}
				{#if s.isSub && ingredients === 'subs'}D’abord : {/if}{s.name}
			</h3>
			<div class="tiny muted">
				{formatNumber(s.portions, { decimals: 1 })} portion{s.portions > 1 ? 's' : ''}
				{#if s.activeMinutes} · {formatMinutes(s.activeMinutes)} actif{/if}
				{#if s.passiveMinutes} · {formatMinutes(s.passiveMinutes)} de cuisson/repos{/if}
				{#if s.usedBy.length} · pour {s.usedBy.join(', ')}{/if}
				{#if s.steps.length} · {progress(s)}/{s.steps.length} étapes{/if}
			</div>
		</header>
		{#if showIngs(s) && s.ingredients.length}
			<ul class="ings">
				{#each s.ingredients as ing, i}
					{@const key = `${s.key}:i${i}`}
					<li>
						<button class:done={done.has(key)} onclick={() => toggle(key)}>
							<span class="box">{done.has(key) ? '✓' : ''}</span>
							<span class="qty">{ing.main || '—'}</span>
							<span class="name">
								{ing.name}{#if ing.note}<span class="muted">, {ing.note}</span>{/if}
								{#if ing.recipeId}<span class="chip tiny blue">préparé avant</span>{/if}
								{#if ing.hint}<span class="hint">{ing.hint}</span>{/if}
							</span>
						</button>
					</li>
				{/each}
			</ul>
		{/if}
		{#if s.steps.length}
			<ol class="steps" class:big>
				{#each s.steps as step, i}
					{@const key = `${s.key}:s${i}`}
					<li class:done={done.has(key)}>
						<button class="step" onclick={() => toggle(key)}>
							<span class="num">{i + 1}</span><StepText parts={markQuantities(s, i, step)} />
						</button>
						{#each stepDurations(s.rawSteps?.[i] ?? step) as m}
							<button class="timer-btn" onclick={() => startTimer(`${s.name} · étape ${i + 1}`, m)}>⏱ {formatMinutes(m)}</button>
						{/each}
					</li>
				{/each}
			</ol>
		{:else}
			<p class="muted small">Pas d’étapes renseignées.</p>
		{/if}
		{#if s.notes}<p class="notes small muted">{s.notes}</p>{/if}
	</section>
{/each}

<style>
	.cook {
		margin-bottom: 1.1rem;
	}
	.cook.sub {
		border-left: 3px solid var(--accent);
		padding-left: 0.7rem;
	}
	header {
		margin-bottom: 0.45rem;
	}
	h3 {
		margin: 0;
		font-size: 1.02rem;
		display: flex;
		align-items: center;
		gap: 0.45rem;
	}
	.pos {
		display: inline-grid;
		place-items: center;
		width: 1.5rem;
		height: 1.5rem;
		border-radius: 50%;
		background: var(--primary);
		color: #fff;
		font-size: 0.8rem;
	}
	.ings {
		list-style: none;
		margin: 0 0 0.6rem;
		padding: 0;
		display: flex;
		flex-direction: column;
		gap: 0.15rem;
	}
	.ings button {
		all: unset;
		box-sizing: border-box;
		display: flex;
		gap: 0.55rem;
		align-items: baseline;
		width: 100%;
		padding: 0.3rem 0;
		cursor: pointer;
	}
	.ings button.done {
		opacity: 0.45;
	}
	.box {
		flex: none;
		width: 1.05rem;
		height: 1.05rem;
		border: 1.5px solid var(--border);
		border-radius: 4px;
		font-size: 0.75rem;
		display: grid;
		place-items: center;
		color: var(--primary);
		align-self: center;
	}
	.qty {
		flex: none;
		width: 6.2rem;
		font-weight: 700;
		font-variant-numeric: tabular-nums;
	}
	.name {
		flex: 1;
	}
	.hint {
		display: block;
		font-size: 0.8rem;
		color: var(--muted);
	}
	.name .chip {
		margin-left: 0.3rem;
	}
	.steps {
		list-style: none;
		padding: 0;
		margin: 0;
		display: flex;
		flex-direction: column;
		gap: 0.5rem;
	}
	.step {
		all: unset;
		box-sizing: border-box;
		display: flex;
		gap: 0.7rem;
		width: 100%;
		padding: 0.75rem 0.85rem;
		background: var(--surface);
		border: 1px solid var(--border);
		border-radius: var(--radius-sm);
		cursor: pointer;
	}
	.steps.big .step {
		font-size: 1.15rem;
		padding: 1rem;
	}
	.num {
		flex: none;
		width: 1.6rem;
		height: 1.6rem;
		border-radius: 50%;
		background: var(--primary-soft);
		color: var(--primary);
		font-weight: 700;
		display: grid;
		place-items: center;
		font-size: 0.85rem;
	}
	li.done .step {
		opacity: 0.45;
		text-decoration: line-through;
	}
	.timer-btn {
		all: unset;
		cursor: pointer;
		margin: 0.3rem 0.3rem 0 2.6rem;
		padding: 0.25rem 0.6rem;
		border-radius: 999px;
		background: var(--primary-soft);
		color: var(--primary);
		font-size: 0.82rem;
		font-weight: 700;
		display: inline-block;
	}
	.timer-btn + .timer-btn {
		margin-left: 0;
	}
	.notes {
		white-space: pre-line;
		margin-top: 0.5rem;
	}
</style>
