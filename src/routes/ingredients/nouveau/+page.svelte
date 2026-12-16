<script lang="ts">
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import FoodForm from '#lib/components/FoodForm.svelte';
	import { api, act } from '#lib/client';
	import type { Food } from '#lib/types';

	const name = page.url.searchParams.get('nom') ?? '';
	let food = $state<Omit<Food, 'id'>>({
		name: name ? name.charAt(0).toUpperCase() + name.slice(1) : '',
		aliases: name ? [name] : [],
		ciqualCode: null,
		category: 'autres',
		diet: 'vegan',
		pieceName: null,
		pieceWeight: null,
		density: null,
		soldBy: 'weight',
		packageQty: null,
		packageUnit: 'g',
		shelfDays: null,
		season: null,
		nutrition: null,
		needsReview: false,
		homemadeRecipeId: null
	});

	async function save() {
		const res = await act(() => api<{ id: number }>('POST', '/api/foods', food), 'Ingrédient créé');
		if (res) goto(name ? '/ingredients?filtre=unlinked' : `/ingredients/${res.id}`);
	}
</script>

<svelte:head><title>Nouvel ingrédient · Repas</title></svelte:head>
<a href="/ingredients" class="muted small">← Ingrédients</a>
<div class="row between"><h1>Nouvel ingrédient</h1><button class="btn primary" onclick={save}>Créer</button></div>
<div class="card"><FoodForm bind:food /></div>
