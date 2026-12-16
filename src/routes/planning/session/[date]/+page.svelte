<script lang="ts">
	import { goto } from '$app/navigation';
	import { onDestroy } from 'svelte';
	import { makeContext } from '#lib/analysis';
	import { cookPlan, schedule, timeline } from '#lib/cooking';
	import { formatDate, formatMinutes, formatNumber, relativeDay, today } from '#lib/text';
	import { formatMass } from '#lib/units';
	import { api, act } from '#lib/client';
	import { toast } from '#lib/toast.svelte';
	import CookView from '#lib/components/CookView.svelte';
	import TimelineView from '#lib/components/TimelineView.svelte';
	import Sheet from '#lib/components/Sheet.svelte';

	let { data } = $props();
	const ctx = $derived(makeContext(data.foods, data.recipes, data.disliked));
	const roots = $derived(
		data.batches
			.filter((b) => !b.cooked && ctx.recipes.has(b.recipeId))
			.map((b) => ({ recipe: ctx.recipes.get(b.recipeId)!, variant: b.variant, portions: b.portions, batchId: b.id }))
	);
	const plan = $derived(schedule(cookPlan(roots, ctx)));
	const timed = $derived(plan.order.length ? timeline(plan.order) : null);
	// timed plan (steps of every dish interleaved) or recipe by recipe; remembered in this browser
	let view = $state<'timed' | 'recipes'>(typeof localStorage !== 'undefined' && localStorage.getItem('cook:view') === 'recipes' ? 'recipes' : 'timed');
	function setView(v: 'timed' | 'recipes') {
		view = v;
		localStorage.setItem('cook:view', v);
	}
	const su = $derived(data.summary);
	const slotShort = (s: string) => (s === 'lunch' ? 'midi' : 'soir');

	// ----- cooking mode: bigger text, screen kept on -----
	let cooking = $state(false);
	let wakeLock: WakeLockSentinel | null = null;
	async function toggleCooking() {
		cooking = !cooking;
		try {
			if (cooking && 'wakeLock' in navigator) wakeLock = await navigator.wakeLock.request('screen');
			else {
				await wakeLock?.release();
				wakeLock = null;
			}
		} catch {
			/* not supported */
		}
	}
	onDestroy(() => wakeLock?.release());

	// ----- ingredients check (remembered in this browser) -----
	const storeKey = `cook:session-${data.date}-ings`;
	let got = $state<Set<number>>(new Set(typeof localStorage !== 'undefined' ? JSON.parse(localStorage.getItem(storeKey) ?? '[]') : []));
	function toggleGot(id: number) {
		const n = new Set(got);
		if (n.has(id)) n.delete(id);
		else n.add(id);
		got = n;
		localStorage.setItem(storeKey, JSON.stringify([...n]));
	}
	const missing = $derived(data.useInventory ? data.needs.filter((n) => n.stockGrams < n.grams * 0.95) : []);

	// ----- finish -----
	let finishOpen = $state(false);
	async function finish(deduct: boolean) {
		finishOpen = false;
		const res = await act(() => api<{ cooked: number }>('POST', '/api/plan/session', { date: data.date, deduct }));
		if (res) {
			localStorage.removeItem(storeKey);
			localStorage.removeItem(`cook:session-${data.date}`);
			localStorage.removeItem(`cook:session-${data.date}-start`);
			toast(`Session terminée : ${res.cooked} plat${res.cooked > 1 ? 's' : ''} cuisiné${res.cooked > 1 ? 's' : ''}`);
			goto('/planning');
		}
	}
	function askFinish() {
		if (data.useInventory && data.deduction.length) finishOpen = true;
		else finish(false);
	}
</script>

<svelte:head><title>Session du {formatDate(data.date)} · Repas</title></svelte:head>

<a href="/planning" class="muted small">← Planning</a>
<div class="row between head">
	<h1>Session · {relativeDay(data.date)}</h1>
	<button class="btn small" class:primary={cooking} onclick={toggleCooking} title="Texte agrandi, écran toujours allumé">{cooking ? '🔆 Mode cuisine' : '🔅 Mode cuisine'}</button>
</div>
{#if data.date < today() && !su.done}<div class="alert small">Cette session était prévue le {formatDate(data.date)}.</div>{/if}

<div class="facts card flat">
	<div><b>{su.batches.length}</b><span>plat{su.batches.length > 1 ? 's' : ''}</span></div>
	<div><b>{su.meals}</b><span>repas</span></div>
	<div><b>{formatMinutes(su.activeMinutes)}</b><span>actif</span></div>
	<div><b>≈ {formatMinutes(su.totalMinutes)}</b><span>au total</span></div>
</div>

{#if su.done}
	<div class="card">✓ Tout est cuisiné pour cette session.</div>
{:else}
	<div class="section-title"><h2>Ordre conseillé</h2></div>
	<ol class="order card">
		{#each plan.order as s, i}
			<li>
				<a href="#cook-{s.key}"><b>{s.name}</b></a>
				<span class="small muted">
					{formatNumber(s.portions, { decimals: 1 })} portions · {formatMinutes(s.activeMinutes)} actif{s.passiveMinutes ? ` + ${formatMinutes(s.passiveMinutes)} sans surveillance` : ''}
				</span>
				{#if s.isSub}<div class="tiny">Préparé d’abord : sert pour {s.usedBy.join(', ')}.</div>
				{:else if s.passiveMinutes >= 15 && i < plan.order.length - 1}<div class="tiny">À lancer tôt : préparez la suite pendant la cuisson.</div>{/if}
			</li>
		{/each}
	</ol>

	<div class="section-title">
		<h2>Ingrédients de la session</h2>
		<span class="tiny muted">{got.size}/{data.needs.length} sortis</span>
	</div>
	{#if missing.length}
		<div class="alert small">Pas assez en stock pour : {missing.map((m) => m.name).join(', ')} — <a href="/courses">voir les courses</a></div>
	{/if}
	<ul class="needs card">
		{#each data.needs as n}
			<li>
				<button class:done={got.has(n.foodId)} onclick={() => toggleGot(n.foodId)}>
					<span class="box">{got.has(n.foodId) ? '✓' : ''}</span>
					<span class="qty">{n.main}</span>
					<span class="name">
						{n.name}
						{#if data.useInventory}
							{#if n.stockGrams >= n.grams * 0.95}<span class="chip green tiny">en stock</span>
							{:else if n.stockGrams > 0}<span class="chip warn tiny">{formatMass(n.stockGrams)} en stock</span>{/if}
							{#if n.expiredGrams > 0}<span class="chip red tiny">{formatMass(n.expiredGrams)} périmé d’ici là</span>{/if}
						{/if}
						{#if n.hint}<span class="hint">{n.hint}</span>{/if}
					</span>
				</button>
			</li>
		{/each}
	</ul>

	<div class="section-title">
		<h2>En cuisine</h2>
		<div class="segmented small">
			<button class:on={view === 'timed'} onclick={() => setView('timed')}>Déroulé minuté</button>
			<button class:on={view === 'recipes'} onclick={() => setView('recipes')}>Par recette</button>
		</div>
	</div>
	{#if view === 'timed' && timed}
		<TimelineView timeline={timed} big={cooking} storageKey="session-{data.date}" />
	{:else}
		<CookView sections={plan.order} big={cooking} storageKey="session-{data.date}" numbered />
	{/if}
{/if}

<div class="section-title"><h2>Au programme</h2></div>
<ul class="list card">
	{#each su.batches as b}
		<li class:cooked={b.cooked}>
			<a href="/recettes/{b.recipeId}"><b>{b.recipeName}</b></a>{#if b.variantLabel}<span class="small muted"> · {b.variantLabel}</span>{/if}
			{#if b.cooked}<span class="chip green tiny">cuisiné</span>{/if}
			<div class="tiny muted">{formatNumber(b.portions)} portions · {b.meals.map((m) => `${formatDate(m.date)} ${slotShort(m.slot)}`).join(' · ')}</div>
		</li>
	{/each}
</ul>

{#if !su.done}
	<div class="sticky-actions">
		<button class="btn primary block" onclick={askFinish}>✓ Session terminée</button>
	</div>
{/if}

<Sheet bind:open={finishOpen} title="Session terminée">
	<p class="small">Retirer du stock les ingrédients utilisés ?</p>
	<table class="simple">
		<tbody>
			{#each data.deduction as d}
				<tr><td>{d.name}</td><td class="num">{formatMass(d.fromStock)}</td></tr>
			{/each}
		</tbody>
	</table>
	{#snippet footer()}
		<button class="btn" onclick={() => finish(false)}>Ne pas toucher au stock</button>
		<button class="btn primary" onclick={() => finish(true)}>Retirer du stock</button>
	{/snippet}
</Sheet>

<style>
	.head {
		margin-bottom: 0.4rem;
		gap: 0.5rem;
	}
	h1 {
		text-transform: none;
	}
	.facts {
		display: grid;
		grid-template-columns: repeat(4, 1fr);
		gap: 0.3rem;
		margin: 0.6rem 0;
		padding: 0.7rem 0.5rem;
		text-align: center;
	}
	.facts div {
		display: flex;
		flex-direction: column;
	}
	.facts span {
		font-size: 0.72rem;
		color: var(--muted);
	}
	.order {
		margin: 0;
		padding: 0.6rem 0.9rem 0.6rem 2rem;
		display: flex;
		flex-direction: column;
		gap: 0.5rem;
	}
	.order span {
		display: block;
	}
	.needs {
		list-style: none;
		margin: 0;
		padding: 0.3rem 0.9rem;
	}
	.needs button {
		all: unset;
		box-sizing: border-box;
		display: flex;
		gap: 0.55rem;
		align-items: baseline;
		width: 100%;
		padding: 0.35rem 0;
		cursor: pointer;
	}
	.needs button.done {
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
	.name .chip {
		margin-left: 0.3rem;
	}
	.hint {
		display: block;
		font-size: 0.8rem;
		color: var(--muted);
	}
	li.cooked {
		opacity: 0.6;
	}
	.sticky-actions {
		position: sticky;
		bottom: calc(var(--nav-h) + env(safe-area-inset-bottom) + 8px);
		background: var(--bg);
		padding: 0.5rem 0;
		margin-top: 1rem;
	}
	@media (min-width: 900px) {
		.sticky-actions {
			bottom: 0;
		}
	}
</style>
