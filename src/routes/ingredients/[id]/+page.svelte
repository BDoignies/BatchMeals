<script lang="ts">
	import { goto, invalidateAll } from '$app/navigation';
	import FoodForm from '#lib/components/FoodForm.svelte';
	import NutritionPanel from '#lib/components/NutritionPanel.svelte';
	import { api, act } from '#lib/client';
	import { NUTRIENTS } from '#lib/constants';
	import { toast } from '#lib/toast.svelte';
	import SameAsSheet from '#lib/components/SameAsSheet.svelte';

	let { data } = $props();
	const { id, nutrients, ciqualName, ...rest } = data.food;
	let food = $state(structuredClone(rest));

	async function save() {
		const res = await act(() => api<{ homemadeAdded: number }>('PUT', `/api/foods/${id}`, $state.snapshot(food)), 'Enregistré');
		if (res?.homemadeAdded) toast(`Version maison proposée dans ${res.homemadeAdded} recette${res.homemadeAdded > 1 ? 's' : ''}`);
		if (res !== undefined) invalidateAll();
	}
	let disliked = $state(data.disliked);
	async function toggleDisliked() {
		const settings = await api<{ dislikedFoods: number[] }>('GET', '/api/settings');
		const list = disliked ? settings.dislikedFoods.filter((x) => x !== id) : [...new Set([...settings.dislikedFoods, id])];
		const ok = await act(() => api('PUT', '/api/settings', { dislikedFoods: list }), disliked ? 'Retiré des ingrédients évités' : 'Sera évité dans les propositions');
		if (ok !== undefined) disliked = !disliked;
	}
	async function remove() {
		if (!confirm(`Supprimer « ${data.food.name} » ?`)) return;
		const ok = await act(() => api('DELETE', `/api/foods/${id}`));
		if (ok !== undefined) goto('/ingredients');
	}
	let mergeOpen = $state(false);
	const per100 = $derived({
		total: data.food.nutrients ?? {},
		perPortion: data.food.nutrients ?? Object.fromEntries(NUTRIENTS.map((n) => [n.key, null])),
		portionGrams: 100,
		coverage: data.food.nutrients ? 1 : 0,
		missing: []
	});
</script>

<svelte:head><title>{data.food.name} · Ingrédients</title></svelte:head>

<a href="/ingredients" class="muted small">← Ingrédients</a>
<div class="row between head">
	<h1>{data.food.name}</h1>
	<button class="btn primary" onclick={save}>Enregistrer</button>
</div>

<div class="cols">
	<div class="card"><FoodForm bind:food {ciqualName} /></div>
	<div class="stack">
		<div class="card stack">
			<h2>Fait maison</h2>
			<p class="small muted">Si cet ingrédient peut aussi se préparer (ex. tonkatsu, pâte brisée, bouillon), choisissez sa recette : les recettes qui l’utilisent passent à la version maison (la version achetée reste au choix) : ses ingrédients vont aux courses et ses étapes au mode cuisine.</p>
			<select bind:value={food.homemadeRecipeId} aria-label="Recette maison">
				<option value={null}>— Toujours acheté —</option>
				{#each data.recipes as r}<option value={r.id}>{r.name}{r.kind === 'composant' ? ' (base)' : ''}</option>{/each}
			</select>
			{#if food.homemadeRecipeId !== data.food.homemadeRecipeId}<span class="tiny muted">Enregistrez pour appliquer.</span>{/if}
		</div>
		<button class="btn" class:danger={disliked} onclick={toggleDisliked}>{disliked ? '👎 Je n’aime pas (évité) — annuler' : '👎 Je n’aime pas cet ingrédient'}</button>
		{#if data.food.nutrients}<NutritionPanel n={per100} title="Pour 100 g" />{/if}
		{#if data.usedIn.length}
			<div class="card">
				<h2>Utilisé dans</h2>
				<ul class="list">{#each data.usedIn as r}<li><a href="/recettes/{r.id}">{r.name}</a></li>{/each}</ul>
			</div>
		{/if}
		<button class="btn" onclick={() => (mergeOpen = true)}>C’est en fait un autre ingrédient… (fusionner)</button>
		<button class="btn danger" onclick={remove}>Supprimer l’ingrédient</button>
	</div>
</div>

<SameAsSheet bind:open={mergeOpen} target={{ kind: 'food', id, name: data.food.name }} foods={data.foods} ondone={(into) => goto(`/ingredients/${into.id}`)} />

<style>
	.head {
		margin-bottom: 0.6rem;
	}
	.cols {
		display: grid;
		gap: 1rem;
	}
	@media (min-width: 900px) {
		.cols {
			grid-template-columns: 1.2fr 1fr;
			align-items: start;
		}
	}
</style>
