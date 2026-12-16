<script lang="ts">
	import { goto } from '$app/navigation';
	import { SLOTS, DIETS } from '#lib/constants';
	import { addDays, formatDate, formatMinutes, formatNumber, today } from '#lib/text';
	import { formatMass } from '#lib/units';
	import { api } from '#lib/client';
	import { toast } from '#lib/toast.svelte';
	import type { Slot, Variant } from '#lib/types';

	let { data } = $props();
	const s = data.settings;

	interface ProposedBatch {
		recipeId: number;
		recipeName: string;
		variant: Variant;
		variantLabel: string;
		portions: number;
		meals: { date: string; slot: Slot; people: number }[];
		cookDate: string;
		activeMinutes: number;
		easiness: number;
		kcalPerPortion: number | null;
		proteinPerPortion: number | null;
		offSeason: string[];
		fromLeftovers: boolean;
		locked: boolean;
		keepsDays: number;
	}
	interface Proposal {
		batches: ProposedBatch[];
		scores: Record<'total' | 'waste' | 'season' | 'nutrition' | 'easiness' | 'variety', number>;
		purchases: { foodId: number; name: string; needGrams: number; stockGrams: number; purchase: { count: number; unit: string; buyGrams: number; leftoverGrams: number }; wastedGrams: number }[];
		wastedGrams: number;
		expiringUnused: { name: string; grams: number }[];
		inventoryUsed: { name: string; grams: number }[];
		offSeason: string[];
		activeMinutes: number;
		sessions: { date: string; recipes: string[]; activeMinutes: number }[];
		warnings: string[];
		candidates: number;
		shoppingMode: 'once' | 'multiple';
		trips: { date: string; forDates: string[]; items: { name: string; count: number; unit: string; grams: number }[] }[];
		spoiled: { name: string; recipeName: string; cookDate: string; boughtOn: string; daysLate: number }[];
		summary: {
			meals: number;
			portions: number;
			recipes: number;
			sessions: number;
			activeMinutes: number;
			activeMinutesOneByOne: number;
			kcal: number | null;
			protein: number | null;
			diets: Record<'vegan' | 'vegetarian' | 'fish' | 'meat', number>;
			purchases: number;
			items: number;
			maxItems: number | null;
			trips: number;
			fromStock: number;
			leftoverMeals: number;
			wastedGrams: number;
			offSeason: number;
			firstDate: string;
			lastDate: string;
		};
	}

	let start = $state(addDays(today(), 1));
	let nDays = $state(7);
	let people = $state(s.people);
	let batchLevel = $state<0 | 1 | 2 | 3>(s.batchLevel);
	let avoidOffSeason = $state(s.avoidOffSeason);
	let useInventory = $state(s.useInventory);
	let useLeftovers = $state(true);
	let freezer = $state(s.freezer);
	let shopOnce = $state(s.shoppingMode === 'once');
	let maxItems = $state<number | null>(s.maxItems);
	let shoppingDate = $state('');
	let diet = $state(s.diet);
	let maxActive = $state(s.maxActiveMinutes);
	let weights = $state({ ...s.weights });
	let showAdvanced = $state(false);
	let favoritesOnly = $state(false);

	const taken = new Set(data.taken);
	let selected = $state<Set<string>>(new Set());
	const days = $derived(Array.from({ length: nDays }, (_, i) => addDays(start, i)));
	function resetSelection() {
		// default selection: enabled slots that are free
		const next = new Set<string>();
		for (const d of days) for (const sl of SLOTS) if (s.slots[sl.value] && !taken.has(`${d}|${sl.value}`)) next.add(`${d}|${sl.value}`);
		selected = next;
	}
	resetSelection();
	function toggle(key: string) {
		const n = new Set(selected);
		if (n.has(key)) n.delete(key);
		else n.add(key);
		selected = n;
	}
	let mealCount = $state(0);
	function setCount(n: number) {
		const out = new Set<string>();
		for (let i = 0; out.size < n && i < 60; i++) {
			const d = addDays(start, Math.floor(i / 2));
			const sl = i % 2 === 0 ? 'lunch' : 'dinner';
			if (!s.slots[sl as Slot] && (s.slots.lunch || s.slots.dinner)) continue;
			if (taken.has(`${d}|${sl}`)) continue;
			out.add(`${d}|${sl}`);
			if (Math.floor(i / 2) + 1 > nDays) nDays = Math.floor(i / 2) + 1;
		}
		selected = out;
	}

	let proposal = $state<Proposal | null>(null);
	let busy = $state(false);
	let locked = $state<Set<number>>(new Set());
	let excluded = $state<number[]>([]);

	async function generate(keepLocks = false) {
		if (!selected.size) {
			toast('Choisissez au moins un repas', 'error');
			return;
		}
		busy = true;
		try {
			const slots = [...selected].map((k) => {
				const [date, slot] = k.split('|');
				return { date, slot, people };
			});
			const lockedBatches = keepLocks && proposal ? proposal.batches.filter((b, i) => locked.has(i) && !b.fromLeftovers).map((b) => ({ recipeId: b.recipeId, variant: b.variant, meals: b.meals.length })) : [];
			proposal = await api<Proposal>('POST', '/api/plan/generate', {
				slots,
				batchLevel,
				avoidOffSeason,
				useInventory,
				useLeftovers,
				diet,
				freezer,
				shoppingMode: shopOnce ? 'once' : 'multiple',
				maxItems: maxItems && maxItems > 0 ? Math.floor(maxItems) : null,
				shoppingDate: shoppingDate || undefined,
				equipment: s.equipment,
				maxActiveMinutes: maxActive,
				weights,
				locked: lockedBatches,
				exclude: excluded,
				only: favoritesOnly ? 'favorites' : undefined,
				seed: Math.floor(Math.random() * 1e9)
			});
			// re-map locks onto the new proposal
			const newLocks = new Set<number>();
			proposal.batches.forEach((b, i) => b.locked && newLocks.add(i));
			locked = newLocks;
			setTimeout(() => document.getElementById('result')?.scrollIntoView({ behavior: 'smooth' }), 50);
		} catch (e) {
			toast((e as Error).message, 'error');
		} finally {
			busy = false;
		}
	}
	function exclude(i: number) {
		if (!proposal) return;
		excluded = [...excluded, proposal.batches[i].recipeId];
		generate(true);
	}
	function toggleLock(i: number) {
		const n = new Set(locked);
		if (n.has(i)) n.delete(i);
		else n.add(i);
		locked = n;
	}
	async function accept() {
		if (!proposal) return;
		busy = true;
		try {
			const res = await api<{ merged: number }>('POST', '/api/plan/accept', { batches: proposal.batches });
			toast(res.merged ? `Planning enregistré (${res.merged} plat${res.merged > 1 ? 's' : ''} regroupé${res.merged > 1 ? 's' : ''} avec un batch déjà prévu)` : 'Planning enregistré');
			goto(`/planning?du=${proposal.batches[0]?.meals[0]?.date ?? today()}`);
		} catch (e) {
			toast((e as Error).message, 'error');
		} finally {
			busy = false;
		}
	}
	const scoreLabels: [keyof Proposal['scores'], string][] = [
		['waste', 'Anti-gaspi'],
		['season', 'Saison'],
		['nutrition', 'Nutrition'],
		['easiness', 'Facilité'],
		['variety', 'Variété']
	];
	const levelLabels = ['Aucun', 'Un peu', 'Beaucoup', 'Max'];
	const dietWords: [keyof Proposal['summary']['diets'], string, string][] = [
		['vegan', 'végétalien', 'végétaliens'],
		['vegetarian', 'végétarien', 'végétariens'],
		['fish', 'avec poisson', 'avec poisson'],
		['meat', 'avec viande', 'avec viande']
	];
	const plural = (n: number, one: string, many = one + 's') => `${formatNumber(n)} ${n > 1 ? many : one}`;
	const slotShort = (sl: string) => (sl === 'lunch' ? 'midi' : 'soir');
</script>

<svelte:head><title>Générer un planning · Repas</title></svelte:head>

<a href="/planning" class="muted small">← Planning</a>
<h1>Générer un planning</h1>
<p class="muted small">L’algorithme choisit les recettes et les variantes pour limiter le gaspillage (paquets entamés, stock qui périme), privilégier la saison, équilibrer la nutrition, cuisiner en batch et réduire le temps actif.</p>

<div class="card stack">
	<div class="grid-3">
		<div class="field"><label for="st">À partir du</label><input id="st" type="date" bind:value={start} onchange={resetSelection} /></div>
		<div class="field"><label for="nd">Jours</label><input id="nd" type="number" min="1" max="21" bind:value={nDays} onchange={resetSelection} /></div>
		<div class="field"><label for="pp">Personnes</label><input id="pp" type="number" min="1" bind:value={people} /></div>
	</div>

	<div>
		<div class="row between">
			<span class="lbl">Repas à préparer : <b>{selected.size}</b></span>
			<div class="row">
				<input class="count" type="number" min="1" max="40" bind:value={mealCount} placeholder="nb" aria-label="Nombre de repas" />
				<button class="btn small" onclick={() => setCount(mealCount)}>Prochains repas libres</button>
			</div>
		</div>
		<div class="grid-days">
			{#each days as d}
				<div class="gd">
					<span class="tiny">{formatDate(d)}</span>
					{#each SLOTS as sl}
						{@const key = `${d}|${sl.value}`}
						<button class="chip" class:on={selected.has(key)} disabled={taken.has(key)} title={taken.has(key) ? 'Déjà prévu' : ''} onclick={() => toggle(key)}>
							{taken.has(key) ? '✓ prévu' : sl.label}
						</button>
					{/each}
				</div>
			{/each}
		</div>
	</div>

	<div class="field">
		<span class="lbl">Batch cooking</span>
		<div class="segmented">
			{#each levelLabels as l, i}
				<button class:on={batchLevel === i} onclick={() => (batchLevel = i as 0 | 1 | 2 | 3)}>{l}</button>
			{/each}
		</div>
		<span class="hint">{['Une recette par repas', 'Souvent 2 repas par préparation', 'Environ 3 repas par préparation', 'Le moins de sessions possible (dans la limite de conservation)'][batchLevel]}</span>
	</div>

	<div class="toggles">
		<label class="check"><input type="checkbox" bind:checked={avoidOffSeason} /> Éviter les légumes hors saison</label>
		<label class="check"><input type="checkbox" bind:checked={useInventory} /> Utiliser mon stock ({data.inventoryCount})</label>
		<label class="check"><input type="checkbox" bind:checked={useLeftovers} disabled={!useInventory} /> Finir les restes ({data.leftoverCount})</label>
		<label class="check"><input type="checkbox" bind:checked={freezer} /> J’ai un congélateur</label>
		<label class="check"><input type="checkbox" bind:checked={favoritesOnly} /> Seulement mes favoris</label>
		<label class="check"><input type="checkbox" bind:checked={shopOnce} /> Courses en une seule fois</label>
	</div>
	<div class="field shopday">
		<label for="sd">{shopOnce ? 'Jour des courses' : 'Premières courses à partir du'}</label>
		<input id="sd" type="date" bind:value={shoppingDate} placeholder="premier jour" />
		<span class="hint">{shoppingDate ? '' : 'Par défaut : le premier jour planifié (ou aujourd’hui). '}{shopOnce ? 'Les plats aux produits frais seront placés en premier.' : 'Les produits frais sont achetés assez près du jour où ils sont cuisinés.'}</span>
	</div>
	<div class="field shopday">
		<label for="mi">Ingrédients à acheter, au maximum</label>
		<input id="mi" type="number" min="1" step="1" placeholder="pas de limite" value={maxItems ?? ''} oninput={(e) => { const n = parseInt(e.currentTarget.value, 10); maxItems = n > 0 ? n : null; }} />
		<span class="hint">Épices, huiles et ce qui est déjà en stock ne comptent pas. Les recettes choisies partageront leurs ingrédients.</span>
	</div>
	{#if data.disliked.length}
		<p class="small muted">👎 Évités : {data.disliked.join(', ')} · <a href="/reglages">modifier</a></p>
	{/if}

	<button class="btn small ghost" onclick={() => (showAdvanced = !showAdvanced)}>{showAdvanced ? 'Moins d’options' : 'Plus d’options'}</button>
	{#if showAdvanced}
		<div class="grid-2">
			<div class="field">
				<label for="dt">Régime</label>
				<select id="dt" bind:value={diet}>
					<option value="any">Tout</option>
					<option value="pescetarian">Pescétarien</option>
					<option value="vegetarian">Végétarien</option>
					<option value="vegan">Végétalien</option>
				</select>
			</div>
			<div class="field"><label for="ma">Temps actif max / préparation (min)</label><input id="ma" type="number" min="10" bind:value={maxActive} /></div>
		</div>
		<div class="weights">
			<span class="lbl">Importance des critères</span>
			{#each [['waste', 'Anti-gaspi'], ['season', 'Saison'], ['nutrition', 'Nutrition'], ['easiness', 'Facilité'], ['variety', 'Variété']] as [k, l]}
				<label class="wrow"><span>{l}</span><input type="range" min="0" max="3" step="0.25" bind:value={weights[k as keyof typeof weights]} /><span class="tiny">{weights[k as keyof typeof weights]}</span></label>
			{/each}
		</div>
	{/if}

	<button class="btn primary block" onclick={() => generate(false)} disabled={busy}>{busy ? 'Calcul…' : '✨ Proposer un planning'}</button>
</div>

{#if proposal}
	<div id="result" class="section-title"><h2>Proposition</h2><span class="score">{proposal.scores.total}/100</span></div>

	{@const su = proposal.summary}
	<div class="card stack summary">
		<h3>En résumé</h3>
		<ul>
			<li>📅 <b>{plural(su.meals, 'repas', 'repas')}</b> du {formatDate(su.firstDate)} au {formatDate(su.lastDate)} ({plural(su.portions, 'portion')}){su.leftoverMeals ? `, dont ${plural(su.leftoverMeals, 'repas', 'repas')} de restes` : ''}.</li>
			<li>🍲 <b>{plural(su.recipes, 'recette')}</b> cuisinée{su.recipes > 1 ? 's' : ''} en <b>{plural(su.sessions, 'session')}</b> : environ <b>{formatMinutes(su.activeMinutes)}</b> de travail{su.activeMinutesOneByOne - su.activeMinutes >= 10 ? `, soit ${formatMinutes(su.activeMinutesOneByOne - su.activeMinutes)} de moins qu’en cuisinant chaque repas` : ''}.</li>
			{#if su.kcal !== null}<li>⚖️ En moyenne <b>{formatNumber(su.kcal, { decimals: 0 })} kcal</b> et <b>{formatNumber(su.protein ?? 0, { decimals: 0 })} g de protéines</b> par portion.</li>{/if}
			<li>🥗 Repas : {dietWords.filter(([k]) => su.diets[k]).map(([k, one, many]) => `${su.diets[k]} ${su.diets[k] > 1 ? many : one}`).join(' · ') || '—'}</li>
			<li>🛒 <b>{plural(su.purchases, 'article')}</b> à acheter ({plural(su.items, 'ingrédient')} hors épices et huiles{su.maxItems ? `, limite ${su.maxItems}` : ''}){su.trips > 1 ? ` en ${su.trips} fois (${proposal.trips.map((t) => formatDate(t.date)).join(', ')})` : su.trips === 1 ? ` le ${formatDate(proposal.trips[0].date)}` : ''}{su.fromStock ? `, ${plural(su.fromStock, 'ingrédient')} pris dans le stock` : ''} · gaspillage estimé {formatMass(su.wastedGrams)}.</li>
			{#if proposal.spoiled.length}<li>⚠ <b>{plural(proposal.spoiled.length, 'produit')}</b> ne sera plus frais le jour où il est cuisiné (voir plus bas).</li>{:else if su.trips}<li>✅ Tout sera encore frais le jour où il est cuisiné.</li>{/if}
			{#if su.offSeason}<li>⚠ {plural(su.offSeason, 'produit')} hors saison.</li>{/if}
		</ul>
	</div>

	<div class="card stack">
		<div class="scores">
			{#each scoreLabels as [k, l]}
				<div class="sc">
					<span class="tiny">{l}</span>
					<div class="bar"><span style="width:{proposal.scores[k]}%"></span></div>
				</div>
			{/each}
		</div>
		<div class="facts small">
			<span>🍳 <b>{proposal.sessions.length}</b> session{proposal.sessions.length > 1 ? 's' : ''} · {formatMinutes(proposal.activeMinutes)} actives</span>
			<span>🗑 gaspillage estimé : <b>{formatMass(proposal.wastedGrams)}</b></span>
			{#if proposal.inventoryUsed.length}<span>📦 utilise du stock : {proposal.inventoryUsed.map((i) => i.name).join(', ')}</span>{/if}
		</div>
		{#each proposal.warnings as w}<div class="alert small">{w}</div>{/each}
		{#if proposal.offSeason.length}<div class="alert small">Hors saison : {proposal.offSeason.join(', ')}</div>{/if}
		{#each proposal.spoiled as sp}<div class="alert small">Ne sera plus frais : <b>{sp.name}</b> pour {sp.recipeName} (acheté {formatDate(sp.boughtOn)}, cuisiné {formatDate(sp.cookDate)}, {plural(sp.daysLate, 'jour')} de trop)</div>{/each}
		{#if proposal.expiringUnused.length}<div class="alert small">Restera dans le stock et risque de périmer : {proposal.expiringUnused.map((e) => `${e.name} (${formatMass(e.grams)})`).join(', ')}</div>{/if}
	</div>

	<div class="batches">
		{#each proposal.batches as b, i}
			<div class="card batch" class:lockedb={locked.has(i)}>
				<div class="row between">
					<div class="grow">
						<a href="/recettes/{b.recipeId}" target="_blank"><b>{b.recipeName}</b></a>
						{#if b.variantLabel}<div class="small muted">{b.variantLabel}</div>{/if}
					</div>
					{#if !b.fromLeftovers}
						<button class="icon-btn" title={locked.has(i) ? 'Gardée en régénérant' : 'Garder en régénérant'} onclick={() => toggleLock(i)}>{locked.has(i) ? '🔒' : '🔓'}</button>
						<button class="icon-btn" title="Exclure cette recette" onclick={() => exclude(i)}>✕</button>
					{/if}
				</div>
				<div class="chips">
					{#if b.fromLeftovers}<span class="chip orange">restes du stock</span>{:else}
						<span class="chip green">cuisiné {formatDate(b.cookDate)}</span>
						<span class="chip">{formatNumber(b.portions)} portions · {formatMinutes(b.activeMinutes)} actif</span>
						{#if b.kcalPerPortion}<span class="chip">{formatNumber(b.kcalPerPortion, { decimals: 0 })} kcal · {formatNumber(b.proteinPerPortion ?? 0, { decimals: 0 })} g prot.</span>{/if}
						<span class="chip blue">se garde {b.keepsDays} j</span>
					{/if}
					{#each b.offSeason as o}<span class="chip warn">{o} hors saison</span>{/each}
				</div>
				<div class="tiny muted">{b.meals.map((m) => `${formatDate(m.date)} ${slotShort(m.slot)}`).join(' · ')}</div>
			</div>
		{/each}
	</div>

	{#if proposal.sessions.length > 1}
		<div class="section-title"><h2>Sessions de cuisine</h2></div>
		<ul class="list card">
			{#each proposal.sessions as se}
				<li><b>{formatDate(se.date)}</b> · {formatMinutes(se.activeMinutes)} : {se.recipes.join(', ')}</li>
			{/each}
		</ul>
	{/if}

	{#if proposal.trips.length > 1}
		<details class="card">
			<summary><b>Courses en {proposal.trips.length} fois</b></summary>
			{#each proposal.trips as t}
				<div class="trip">
					<b>{formatDate(t.date)}</b> <span class="tiny muted">pour {t.forDates.map((d) => formatDate(d)).join(', ')}</span>
					<div class="small">{t.items.map((it) => `${it.name} (${it.unit === 'g' ? formatMass(it.grams) : `${it.count} ${it.unit === 'pc' ? 'pc' : 'paq.'}`})`).join(' · ')}</div>
				</div>
			{/each}
		</details>
	{/if}

	<details class="card">
		<summary><b>Achats estimés ({proposal.purchases.length})</b></summary>
		<table class="simple">
			<thead><tr><th>Ingrédient</th><th class="num">Besoin</th><th class="num">Acheté</th><th class="num">Reste</th></tr></thead>
			<tbody>
				{#each proposal.purchases as p}
					<tr>
						<td>{p.name}</td>
						<td class="num">{formatMass(p.needGrams - p.stockGrams)}</td>
						<td class="num">{p.purchase.unit === 'g' ? formatMass(p.purchase.buyGrams) : `${p.purchase.count} ${p.purchase.unit === 'pc' ? 'pc' : 'paq.'}`}</td>
						<td class="num" class:waste={p.wastedGrams > 0}>{p.purchase.leftoverGrams > 3 ? formatMass(p.purchase.leftoverGrams) : '–'}</td>
					</tr>
				{/each}
			</tbody>
		</table>
		<p class="tiny muted">En orange : restes de produits frais qui risquent d’être jetés.</p>
	</details>

	<div class="row sticky-actions">
		<button class="btn grow" onclick={() => generate(true)} disabled={busy}>↻ Autre proposition</button>
		<button class="btn primary grow" onclick={accept} disabled={busy}>Valider</button>
	</div>
{/if}

<style>
	.shopday input {
		max-width: 12rem;
	}
	.trip {
		padding: 0.4rem 0;
		border-bottom: 1px solid var(--border);
	}
	.lbl {
		font-weight: 600;
		font-size: 0.88rem;
	}
	.count {
		width: 4.5rem;
		min-height: 34px;
		padding: 0.2rem 0.4rem;
	}
	.grid-days {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(98px, 1fr));
		gap: 0.4rem;
		margin-top: 0.5rem;
	}
	.gd {
		display: flex;
		flex-direction: column;
		gap: 0.25rem;
		background: var(--surface-2);
		border-radius: 10px;
		padding: 0.4rem;
	}
	.gd .chip {
		justify-content: center;
	}
	.gd .chip:disabled {
		opacity: 0.5;
	}
	.toggles {
		display: grid;
		gap: 0.5rem;
	}
	@media (min-width: 700px) {
		.toggles {
			grid-template-columns: 1fr 1fr;
		}
	}
	.weights {
		display: flex;
		flex-direction: column;
		gap: 0.3rem;
	}
	.wrow {
		display: grid;
		grid-template-columns: 6rem 1fr 2rem;
		gap: 0.5rem;
		align-items: center;
		font-weight: 500;
	}
	.score {
		font-size: 1.4rem;
		font-weight: 800;
		color: var(--primary);
	}
	.scores {
		display: grid;
		grid-template-columns: repeat(5, 1fr);
		gap: 0.5rem;
	}
	.sc .bar {
		height: 6px;
		border-radius: 3px;
		background: var(--surface-2);
		overflow: hidden;
		margin-top: 0.2rem;
	}
	.sc .bar span {
		display: block;
		height: 100%;
		background: var(--primary);
	}
	.summary h3 {
		margin: 0;
	}
	.summary ul {
		margin: 0;
		padding: 0;
		list-style: none;
		display: flex;
		flex-direction: column;
		gap: 0.35rem;
	}
	.facts {
		display: flex;
		flex-direction: column;
		gap: 0.2rem;
	}
	.batches {
		display: grid;
		gap: 0.6rem;
		margin: 0.8rem 0;
	}
	@media (min-width: 800px) {
		.batches {
			grid-template-columns: 1fr 1fr;
		}
	}
	.batch {
		display: flex;
		flex-direction: column;
		gap: 0.4rem;
	}
	.batch.lockedb {
		border-color: var(--primary);
	}
	details {
		margin: 0.8rem 0;
	}
	summary {
		cursor: pointer;
	}
	td.waste {
		color: var(--accent);
		font-weight: 700;
	}
	.sticky-actions {
		position: sticky;
		bottom: calc(var(--nav-h) + env(safe-area-inset-bottom) + 8px);
		background: var(--bg);
		padding: 0.5rem 0;
	}
	@media (min-width: 900px) {
		.sticky-actions {
			bottom: 0;
		}
	}
</style>
