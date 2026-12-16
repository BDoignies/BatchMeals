<script lang="ts">
	import { invalidateAll } from '$app/navigation';
	import { CATEGORIES, UNITS } from '#lib/constants';
	import { daysBetween, formatDate, formatMinutes, formatNumber, today } from '#lib/text';
	import { describeQuantity } from '#lib/units';
	import { api, act } from '#lib/client';
	import ItemPicker from '#lib/components/ItemPicker.svelte';
	import Sheet from '#lib/components/Sheet.svelte';
	import type { PickItem, Unit } from '#lib/types';

	let { data } = $props();
	type Item = (typeof data.items)[number];

	const groups = $derived.by(() => {
		const map = new Map<string, Item[]>();
		for (const it of data.items) {
			const k = it.category;
			if (!map.has(k)) map.set(k, []);
			map.get(k)!.push(it);
		}
		const order = ['restes', ...CATEGORIES.map((c) => c.value)];
		return [...map.entries()].sort((a, b) => order.indexOf(a[0]) - order.indexOf(b[0]));
	});
	const catLabel = (c: string) => (c === 'restes' ? '🍲 Restes cuisinés' : (CATEGORIES.find((x) => x.value === c)?.icon ?? '') + ' ' + (CATEGORIES.find((x) => x.value === c)?.label ?? c));
	function expiry(it: Item) {
		if (!it.expiresOn) return null;
		const d = daysBetween(today(), it.expiresOn);
		if (d < 0) return { text: 'périmé', cls: 'red' };
		if (d === 0) return { text: "aujourd'hui", cls: 'red' };
		if (d <= 2) return { text: `${d} j`, cls: 'warn' };
		return { text: formatDate(it.expiresOn), cls: '' };
	}

	// ----- add -----
	let addOpen = $state(false);
	let pickedFood = $state<PickItem | null>(null);
	let qty = $state<number | null>(null);
	let unit = $state<Unit>('g');
	let expires = $state('');
	const pickItems = $derived<PickItem[]>([
		...data.foods.map((f) => ({ type: 'food' as const, id: f.id, name: f.name, aliases: f.aliases })),
		...data.recipes.map((r) => ({ type: 'recipe' as const, id: r.id, name: r.name }))
	]);
	function onPick(it: PickItem) {
		pickedFood = it;
		if (it.type === 'recipe') unit = 'portion';
		else {
			const f = data.foods.find((x) => x.id === it.id);
			unit = f?.pieceWeight ? 'pc' : f?.packageQty ? 'pkg' : 'g';
		}
	}
	async function add() {
		if (!pickedFood || !qty) return;
		const body = pickedFood.type === 'food' ? { foodId: pickedFood.id } : { recipeId: pickedFood.id };
		const ok = await act(() => api('POST', '/api/inventory', { ...body, quantity: qty, unit, ...(expires ? { expiresOn: expires } : {}) }), 'Ajouté au stock');
		if (ok) {
			pickedFood = null;
			qty = null;
			expires = '';
			invalidateAll();
		}
	}

	// ----- edit -----
	let edit = $state<Item | null>(null);
	let editOpen = $state(false);
	let eq = $state(0);
	let eu = $state<Unit>('g');
	let ee = $state('');
	function openEdit(it: Item) {
		edit = it;
		eq = it.quantity;
		eu = it.unit;
		ee = it.expiresOn ?? '';
		editOpen = true;
	}
	async function saveEdit() {
		await act(() => api('PATCH', `/api/inventory/${edit!.id}`, { quantity: eq, unit: eu, expiresOn: ee || null }));
		editOpen = false;
		invalidateAll();
	}
	async function bump(it: Item, delta: number) {
		const q = Math.max(0, Math.round((it.quantity + delta) * 100) / 100);
		await act(() => (q <= 0 ? api('DELETE', `/api/inventory/${it.id}`) : api('PATCH', `/api/inventory/${it.id}`, { quantity: q })));
		invalidateAll();
	}
	async function remove(it: Item) {
		await act(() => api('DELETE', `/api/inventory/${it.id}`));
		editOpen = false;
		invalidateAll();
	}
	async function clearAll() {
		if (!confirm('Vider tout le stock ?')) return;
		await act(() => api('DELETE', '/api/inventory'), 'Stock vidé');
		invalidateAll();
	}
	async function toggleUse() {
		await act(() => api('PUT', '/api/settings', { useInventory: !data.settings.useInventory }));
		invalidateAll();
	}
	const step = (u: Unit) => (u === 'g' || u === 'ml' ? 50 : 1);
</script>

<svelte:head><title>Stock · Repas</title></svelte:head>

<div class="row between">
	<h1>Stock & restes</h1>
	<button class="btn primary small" onclick={() => (addOpen = true)}>+ Ajouter</button>
</div>

<label class="check card flat tight use">
	<input type="checkbox" checked={data.settings.useInventory} onchange={toggleUse} />
	<span>
		Tenir compte du stock
		<span class="hint tiny muted">pour les courses, les propositions et la déduction quand on cuisine. Décochez pour l’ignorer complètement.</span>
	</span>
</label>

{#if !data.items.length}
	<div class="empty"><span class="big">📦</span>Le stock est vide. Ajoutez ce que vous avez (ou cochez les courses achetées pour les y ranger).</div>
{:else}
	{#each groups as [cat, items]}
		<h3 class="cat">{catLabel(cat)}</h3>
		<ul class="list card items">
			{#each items as it (it.id)}
				{@const ex = expiry(it)}
				{@const q = describeQuantity(it.quantity, it.unit, it)}
				<li class="row">
					<button class="grow name" onclick={() => openEdit(it)}>
						<span>{it.name}</span>
						<span class="small muted">{q.main}{q.hint ? ` · ${q.hint}` : ''}</span>
					</button>
					{#if ex}<span class="chip {ex.cls}">{ex.text}</span>{/if}
					<button class="icon-btn" onclick={() => bump(it, -step(it.unit))} aria-label="Moins">−</button>
					<button class="icon-btn" onclick={() => bump(it, step(it.unit))} aria-label="Plus">+</button>
				</li>
			{/each}
		</ul>
	{/each}
	<button class="btn small danger clear" onclick={clearAll}>Vider le stock</button>
{/if}

{#if data.suggestions.length}
	<div class="section-title"><h2>Que cuisiner avec ce que j’ai ?</h2></div>
	<div class="sugg">
		{#each data.suggestions as s}
			<a class="card tight sug" href="/recettes/{s.recipeId}">
				<div class="row between">
					<b>{s.name}</b>
					<span class="chip {s.coverage > 0.8 ? 'green' : s.coverage > 0.5 ? 'warn' : ''}">{Math.round(s.coverage * 100)} %</span>
				</div>
				{#if s.variantLabel}<div class="small muted">{s.variantLabel}</div>{/if}
				{#if s.usesExpiring.length}<div class="small">♻ Utilise : {s.usesExpiring.join(', ')}</div>{/if}
				{#if s.missing.length}<div class="small muted">Manque : {s.missing.slice(0, 5).join(', ')}{s.missing.length > 5 ? '…' : ''}</div>{/if}
				<div class="tiny muted">{formatMinutes(s.activeMinutes)} actif</div>
			</a>
		{/each}
	</div>
{/if}

<Sheet bind:open={addOpen} title="Ajouter au stock">
	<div class="stack">
		<ItemPicker items={pickItems} onpick={onPick} allowCreate={false} placeholder="Ingrédient, ou recette pour des restes…" />
		<div class="grid-2">
			<div class="field"><label for="aq">Quantité</label><input id="aq" type="number" step="any" min="0" bind:value={qty} /></div>
			<div class="field">
				<label for="au">Unité</label>
				<select id="au" bind:value={unit}>{#each UNITS as u}<option value={u.value}>{u.label}</option>{/each}</select>
			</div>
		</div>
		<div class="field"><label for="ae">À consommer avant <span class="hint">vide = automatique selon l’ingrédient</span></label><input id="ae" type="date" bind:value={expires} /></div>
		<button class="btn primary block" disabled={!pickedFood || !qty} onclick={add}>Ajouter{pickedFood ? ` : ${pickedFood.name}` : ''}</button>
		<p class="tiny muted">Astuce : la fenêtre reste ouverte pour enchaîner les ajouts.</p>
	</div>
</Sheet>

<Sheet bind:open={editOpen} title={edit?.name ?? ''}>
	<div class="stack">
		<div class="grid-2">
			<div class="field"><label for="eq">Quantité</label><input id="eq" type="number" step="any" min="0" bind:value={eq} /></div>
			<div class="field"><label for="eu">Unité</label><select id="eu" bind:value={eu}>{#each UNITS as u}<option value={u.value}>{u.label}</option>{/each}</select></div>
		</div>
		<div class="field"><label for="ee">À consommer avant</label><input id="ee" type="date" bind:value={ee} /></div>
	</div>
	{#snippet footer()}
		<button class="btn danger" onclick={() => remove(edit!)}>Supprimer</button>
		<button class="btn primary" onclick={saveEdit}>Enregistrer</button>
	{/snippet}
</Sheet>

<style>
	.use {
		align-items: flex-start;
		margin: 0.6rem 0 0.4rem;
	}
	.use .hint {
		display: block;
		font-weight: 400;
	}
	.cat {
		margin: 1.1rem 0 0.4rem;
		font-size: 0.95rem;
	}
	.items {
		padding: 0.1rem 0.6rem;
	}
	.items li {
		gap: 0.2rem;
		padding: 0.35rem 0;
	}
	.name {
		all: unset;
		cursor: pointer;
		display: flex;
		flex-direction: column;
		min-width: 0;
	}
	.clear {
		margin-top: 1rem;
	}
	.sugg {
		display: grid;
		gap: 0.5rem;
	}
	@media (min-width: 700px) {
		.sugg {
			grid-template-columns: 1fr 1fr;
		}
	}
	.sug {
		color: var(--text);
		display: flex;
		flex-direction: column;
		gap: 0.2rem;
	}
</style>
