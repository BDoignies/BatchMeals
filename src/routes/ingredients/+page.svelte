<script lang="ts">
	import { page } from '$app/state';
	import { CATEGORIES, MONTHS } from '#lib/constants';
	import { invalidateAll } from '$app/navigation';
	import { normalize, formatNumber } from '#lib/text';
	import SameAsSheet, { type SameAsTarget } from '#lib/components/SameAsSheet.svelte';
	import type { PickItem } from '#lib/types';

	let { data } = $props();
	let q = $state('');
	let filter = $state(page.url.searchParams.get('filtre') ?? 'all');
	const month = new Date().getMonth() + 1;

	const list = $derived(
		data.foods.filter((f) => {
			if (filter === 'verifier' && !f.needsReview) return false;
			if (filter === 'sans' && f.hasNutrition) return false;
			if (filter === 'saison' && !f.season?.includes(month)) return false;
			return !q || normalize(f.name).includes(normalize(q));
		})
	);
	const cat = (c: string) => CATEGORIES.find((x) => x.value === c);

	// "C'est…": merge a food to check into another one, or link an unlinked name to a food.
	const pickFoods = $derived<PickItem[]>(data.foods.map((f) => ({ type: 'food', id: f.id, name: f.name, aliases: f.aliases })));
	let sameOpen = $state(false);
	let sameTarget = $state<SameAsTarget | null>(null);
	function sameAs(t: SameAsTarget) {
		sameTarget = t;
		sameOpen = true;
	}
</script>

<svelte:head><title>Ingrédients · Repas</title></svelte:head>

<div class="row between">
	<h1>Ingrédients</h1>
	<a class="btn primary small" href="/ingredients/nouveau">+ Nouveau</a>
</div>
<input type="search" placeholder="Rechercher…" bind:value={q} />
<div class="chips filters">
	<button class="chip" class:on={filter === 'all'} onclick={() => (filter = 'all')}>Tous ({data.foods.length})</button>
	<button class="chip" class:on={filter === 'verifier'} onclick={() => (filter = 'verifier')}>À vérifier ({data.foods.filter((f) => f.needsReview).length})</button>
	<button class="chip" class:on={filter === 'sans'} onclick={() => (filter = 'sans')}>Sans nutrition ({data.foods.filter((f) => !f.hasNutrition).length})</button>
	<button class="chip" class:on={filter === 'saison'} onclick={() => (filter = 'saison')}>🌱 De saison</button>
	{#if data.unlinked.length}<button class="chip red" class:on={filter === 'unlinked'} onclick={() => (filter = 'unlinked')}>Non reliés ({data.unlinked.length})</button>{/if}
</div>

{#if filter === 'unlinked'}
	<p class="small muted">Noms utilisés dans des recettes sans ingrédient correspondant. Créez l’ingrédient, ou « C’est… » pour en faire un autre nom d’un ingrédient existant : les recettes sont alors reliées.</p>
	<ul class="list card">
		{#each data.unlinked as u}
			<li class="row between">
				<span class="grow"><b>{u.name}</b><br /><span class="tiny muted">{u.recipes.join(', ')}</span></span>
				<button class="btn small" onclick={() => sameAs({ kind: 'name', name: u.name, count: u.count })}>C’est…</button>
				<a class="btn small" href="/ingredients/nouveau?nom={encodeURIComponent(u.name)}">Créer</a>
			</li>
		{/each}
	</ul>
{:else}
	{#if filter === 'verifier'}
		<p class="small muted">Ingrédients créés automatiquement à l’import. Si c’est le même qu’un ingrédient existant (« eau froide » → « Eau »), « C’est… » les fusionne : les recettes sont reliées au bon ingrédient et le nom est gardé comme autre nom.</p>
	{/if}
	<ul class="list card">
		{#each list as f (f.id)}
			<li class="row">
				<a class="row item" href="/ingredients/{f.id}">
					<span class="ic">{cat(f.category)?.icon}</span>
					<span class="grow">
						<b>{f.name}</b>
						{#if f.needsReview}<span class="chip warn">à vérifier</span>{/if}
						<span class="tiny muted sub">{f.ciqualName ?? (f.hasNutrition ? 'valeurs manuelles' : 'pas de nutrition')}{f.kcal !== null ? ` · ${formatNumber(f.kcal, { decimals: 0 })} kcal/100 g` : ''}</span>
					</span>
					{#if f.season?.length}<span class="chip {f.season.includes(month) ? 'green' : 'warn'}" title={f.season.map((m) => MONTHS[m - 1]).join(', ')}>{f.season.includes(month) ? 'de saison' : 'hors saison'}</span>{/if}
					<span class="tiny muted">{f.uses} rec.</span>
				</a>
				{#if f.needsReview}<button class="btn small" onclick={() => sameAs({ kind: 'food', id: f.id, name: f.name })}>C’est…</button>{/if}
			</li>
		{/each}
	</ul>
{/if}

<SameAsSheet bind:open={sameOpen} target={sameTarget} foods={pickFoods} ondone={() => invalidateAll()} />

<style>
	input[type='search'] {
		margin: 0.6rem 0;
	}
	.filters {
		margin-bottom: 0.7rem;
	}
	.list {
		padding: 0.1rem 0.8rem;
	}
	.item {
		flex: 1;
		min-width: 0;
		color: var(--text);
		gap: 0.6rem;
	}
	.ic {
		font-size: 1.2rem;
	}
	.sub {
		display: block;
	}
</style>
