<script lang="ts">
	import { invalidateAll } from '$app/navigation';
	import { CATEGORIES } from '#lib/constants';
	import { describeQuantity } from '#lib/units';
	import { api, act } from '#lib/client';
	import ItemPicker from '#lib/components/ItemPicker.svelte';
	import type { PickItem } from '#lib/types';
	import { addDays, formatDate, today } from '#lib/text';
	import { toast } from '#lib/toast.svelte';

	let { data } = $props();
	type Item = (typeof data.items)[number];
	let items = $state(data.items);
	$effect(() => {
		items = data.items;
	});

	function byCategory(list: Item[]) {
		const order = CATEGORIES.map((c) => c.value);
		const map = new Map<string, Item[]>();
		for (const it of list) {
			if (!map.has(it.category)) map.set(it.category, []);
			map.get(it.category)!.push(it);
		}
		return [...map.entries()].sort((a, b) => order.indexOf(a[0] as never) - order.indexOf(b[0] as never));
	}
	// one block per shopping trip when fresh food has to be bought later; manual items go with the first trip
	const trips = $derived.by(() => {
		const dates = [...new Set(items.map((i) => i.buyOn).filter((d): d is string => !!d))].sort();
		if (dates.length <= 1) return [{ date: null as string | null, groups: byCategory(items) }];
		const tripOf = (it: Item) => (it.buyOn && dates.includes(it.buyOn) ? it.buyOn : dates[0]);
		return dates.map((d) => ({ date: d as string | null, groups: byCategory(items.filter((it) => tripOf(it) === d)) }));
	});
	function tripTitle(d: string) {
		if (d <= today()) return 'Courses maintenant';
		if (d === addDays(today(), 1)) return 'Courses demain';
		return `Courses du ${formatDate(d)}`;
	}
	const checkedCount = $derived(items.filter((i) => i.checked).length);
	const cat = (c: string) => CATEGORIES.find((x) => x.value === c);

	async function toggle(it: Item) {
		it.checked = !it.checked;
		await act(() => api('PATCH', `/api/shopping/${it.id}`, { checked: it.checked }));
	}
	async function generate() {
		const r = await act(() => api<{ added: number; trips: string[]; spoiled: unknown[] }>('POST', '/api/shopping/generate'));
		if (r) {
			if (r.trips.length > 1) toast(`Courses en ${r.trips.length} fois pour que les produits frais le restent`);
			await invalidateAll();
		}
	}
	async function store() {
		const r = await act(() => api<{ stored: number }>('POST', '/api/shopping/store'), 'Rangé dans le stock');
		if (r) invalidateAll();
	}
	async function clear(onlyChecked: boolean) {
		if (!onlyChecked && !confirm('Vider toute la liste ?')) return;
		await act(() => api('POST', '/api/shopping/clear', { onlyChecked }));
		invalidateAll();
	}
	async function remove(it: Item) {
		await act(() => api('DELETE', `/api/shopping/${it.id}`));
		invalidateAll();
	}

	let label = $state('');
	let picked = $state<PickItem | null>(null);
	const pickItems = $derived<PickItem[]>(data.foods.map((f) => ({ type: 'food' as const, id: f.id, name: f.name, aliases: f.aliases })));
	async function addItem(name?: string) {
		const body = picked ? { foodId: picked.id, label: picked.name } : { label: name ?? label };
		if (!body.label?.trim()) return;
		await act(() => api('POST', '/api/shopping', body));
		label = '';
		picked = null;
		invalidateAll();
	}
	function qtyText(it: Item) {
		if (it.quantity === null || !it.unit) return '';
		const q = describeQuantity(it.quantity, it.unit, { ...it, name: it.label });
		return q.hint && it.unit !== 'g' ? `${q.main} (${q.hint})` : q.main + (q.hint ? ` (${q.hint})` : '');
	}
</script>

<svelte:head><title>Courses · Repas</title></svelte:head>

<div class="row between">
	<h1>Courses</h1>
	<button class="btn primary small" onclick={generate}>↻ Depuis le planning</button>
</div>
<p class="small muted">
	{data.pending} préparation{data.pending > 1 ? 's' : ''} à venir{data.useInventory ? ', moins le stock' : ''}, arrondi aux pièces et paquets.
</p>

{#each data.spoiled as sp}
	<div class="alert small">Ne sera plus frais : <b>{sp.name}</b> pour {sp.recipeName} (cuisiné {formatDate(sp.cookDate)}, {sp.daysLate} j de trop). Achetez-le plus tard ou décalez le plat.</div>
{/each}

<div class="add row">
	<div class="grow"><ItemPicker items={pickItems} placeholder="Ajouter un article…" onpick={(it) => { picked = it; addItem(); }} oncreate={(n) => addItem(n)} /></div>
</div>

{#if !items.length}
	<div class="empty"><span class="big">🛒</span>Liste vide. Générez-la depuis le planning ou ajoutez des articles.</div>
{:else}
	{#each trips as trip}
	{#if trip.date}<h2 class="trip">🛒 {tripTitle(trip.date)}</h2>{/if}
	{#each trip.groups as [c, list]}
		<h3 class="cat">{cat(c)?.icon} {cat(c)?.label ?? 'Autres'}</h3>
		<ul class="list card">
			{#each list as it (it.id)}
				<li class="row" class:checked={it.checked}>
					<label class="check grow">
						<input type="checkbox" checked={it.checked} onchange={() => toggle(it)} />
						<span class="grow">
							<span class="lbl">{it.label}</span>
							{#if qtyText(it)}<span class="small muted"> · {qtyText(it)}</span>{/if}
							{#if it.quantity === null && !it.manual}<span class="chip red tiny">quantité inconnue</span>{/if}
							{#if it.sources?.length}
								<span class="src tiny muted">
									pour {#each it.sources as s, i}{i ? ', ' : ''}<a href="/recettes/{s.recipeId}">{s.name}</a> <span class="when">({formatDate(s.date)})</span>{/each}
								</span>
							{/if}
						</span>
					</label>
					<button class="icon-btn" onclick={() => remove(it)} aria-label="Supprimer">✕</button>
				</li>
			{/each}
		</ul>
	{/each}
	{/each}
	<div class="row wrap actions">
		{#if checkedCount}
			<button class="btn primary" onclick={store}>📦 Ranger les {checkedCount} cochés dans le stock</button>
			<button class="btn" onclick={() => clear(true)}>Retirer les cochés</button>
		{/if}
		<button class="btn danger" onclick={() => clear(false)}>Vider</button>
	</div>
{/if}

<style>
	.add {
		margin: 0.6rem 0 0.4rem;
	}
	.trip {
		margin: 1.2rem 0 0;
		font-size: 1.1rem;
	}
	.cat {
		margin: 1rem 0 0.4rem;
		font-size: 0.95rem;
	}
	.list {
		padding: 0.1rem 0.8rem;
	}
	li.checked .lbl {
		text-decoration: line-through;
		color: var(--muted);
	}
	.lbl {
		font-weight: 600;
	}
	.actions {
		margin-top: 1rem;
	}
	.src {
		display: block;
		margin-top: 0.1rem;
	}
	.src a {
		color: inherit;
		text-decoration: underline dotted;
	}
	.src .when {
		white-space: nowrap;
	}
</style>
