<script lang="ts">
	import { page } from '$app/state';
	import { replaceState } from '$app/navigation';
	import RecipeCard from '#lib/components/RecipeCard.svelte';
	import Icon from '#lib/components/Icon.svelte';
	import { normalize } from '#lib/text';
	import { DIET_RANK } from '#lib/constants';

	let { data } = $props();

	const params = page.url.searchParams;
	let q = $state(params.get('q') ?? '');
	let kind = $state<'plat' | 'all' | 'composant' | 'autres'>((params.get('kind') as never) ?? 'plat');
	let diet = $state<'any' | 'vegetarian' | 'vegan'>((params.get('diet') as never) ?? 'any');
	let seasonal = $state(params.get('saison') === '1');
	let quick = $state(params.get('rapide') === '1');
	let favs = $state(params.get('favoris') === '1');
	let equipOk = $state(params.get('equip') === '1');
	let tag = $state(params.get('tag') ?? '');
	let showDisliked = $state(params.get('naime') === '1');
	let sort = $state(params.get('tri') ?? 'name');

	const filtered = $derived.by(() => {
		const nq = normalize(q);
		const eq = new Set(data.equipment);
		let list = data.recipes.filter((r) => {
			if (kind === 'plat' && r.kind !== 'plat') return false;
			if (kind === 'composant' && r.kind !== 'composant') return false;
			if (kind === 'autres' && (r.kind === 'plat' || r.kind === 'composant')) return false;
			if (diet !== 'any' && DIET_RANK[r.minDiet] > DIET_RANK[diet]) return false;
			if (seasonal && r.offSeason.length) return false;
			if (quick && r.totalActiveMinutes > 20) return false;
			if (favs && !r.favorite) return false;
			if (equipOk && r.equipment.some((e) => !eq.has(e))) return false;
			if (tag && !r.tags.includes(tag)) return false;
			if (!showDisliked && r.disliked.length && !r.dislikedAvoidable) return false;
			if (nq && !normalize(r.name + ' ' + r.tags.join(' ')).includes(nq)) return false;
			return true;
		});
		const by: Record<string, (a: (typeof list)[0], b: (typeof list)[0]) => number> = {
			name: (a, b) => a.name.localeCompare(b.name),
			time: (a, b) => a.totalActiveMinutes - b.totalActiveMinutes,
			easy: (a, b) => b.easiness - a.easiness || a.totalActiveMinutes - b.totalActiveMinutes,
			kcal: (a, b) => (a.kcal ?? 9999) - (b.kcal ?? 9999),
			protein: (a, b) => (b.protein ?? 0) - (a.protein ?? 0),
			ingredients: (a, b) => a.ingredientCount - b.ingredientCount,
			recent: (a, b) => b.createdAt.localeCompare(a.createdAt)
		};
		return [...list].sort(by[sort] ?? by.name);
	});

	$effect(() => {
		const p = new URLSearchParams();
		if (q) p.set('q', q);
		if (kind !== 'plat') p.set('kind', kind);
		if (diet !== 'any') p.set('diet', diet);
		if (seasonal) p.set('saison', '1');
		if (quick) p.set('rapide', '1');
		if (favs) p.set('favoris', '1');
		if (equipOk) p.set('equip', '1');
		if (tag) p.set('tag', tag);
		if (showDisliked) p.set('naime', '1');
		if (sort !== 'name') p.set('tri', sort);
		const s = p.toString();
		if (s !== page.url.searchParams.toString()) replaceState(`?${s}`, {});
	});
</script>

<svelte:head><title>Recettes · Repas</title></svelte:head>

<div class="row between">
	<h1>Recettes</h1>
	<div class="row">
		<a class="btn small" href="/import">Importer</a>
		<a class="btn primary small" href="/recettes/nouvelle"><Icon name="plus" size={18} /> Nouvelle</a>
	</div>
</div>

<div class="search">
	<Icon name="search" size={18} />
	<input type="search" placeholder="Rechercher une recette, un tag…" bind:value={q} />
</div>

<div class="filters">
	<div class="segmented">
		<button class:on={kind === 'plat'} onclick={() => (kind = 'plat')}>Plats</button>
		<button class:on={kind === 'autres'} onclick={() => (kind = 'autres')}>Autres</button>
		<button class:on={kind === 'composant'} onclick={() => (kind = 'composant')}>Bases</button>
		<button class:on={kind === 'all'} onclick={() => (kind = 'all')}>Tout</button>
	</div>
	<div class="chips scroll">
		<button class="chip" class:on={seasonal} onclick={() => (seasonal = !seasonal)}>🌱 De saison</button>
		<button class="chip" class:on={quick} onclick={() => (quick = !quick)}>⏱ ≤ 20 min</button>
		<button class="chip" class:on={diet === 'vegetarian'} onclick={() => (diet = diet === 'vegetarian' ? 'any' : 'vegetarian')}>Végé possible</button>
		<button class="chip" class:on={diet === 'vegan'} onclick={() => (diet = diet === 'vegan' ? 'any' : 'vegan')}>Vegan possible</button>
		<button class="chip" class:on={favs} onclick={() => (favs = !favs)}>★ Favoris</button>
		<button class="chip" class:on={equipOk} onclick={() => (equipOk = !equipOk)} title="Seulement les recettes faisables avec mon équipement">🍳 Mon équipement</button>
		{#if data.hasDisliked}<button class="chip" class:on={showDisliked} onclick={() => (showDisliked = !showDisliked)} title="Afficher aussi les recettes avec un ingrédient que vous n’aimez pas">👎 Afficher tout</button>{/if}
	</div>
	<div class="row">
		<select bind:value={tag} aria-label="Tag">
			<option value="">Tous les tags</option>
			{#each data.tags as t}<option value={t}>{t}</option>{/each}
		</select>
		<select bind:value={sort} aria-label="Tri">
			<option value="name">Nom</option>
			<option value="time">Temps actif</option>
			<option value="easy">Facilité</option>
			<option value="ingredients">Nb d’ingrédients</option>
			<option value="kcal">Calories</option>
			<option value="protein">Protéines</option>
			<option value="recent">Plus récentes</option>
		</select>
	</div>
</div>

<p class="muted small">{filtered.length} recette{filtered.length > 1 ? 's' : ''}</p>

{#if filtered.length}
	<div class="grid">
		{#each filtered as r (r.id)}
			<RecipeCard {r} />
		{/each}
	</div>
{:else}
	<div class="empty"><span class="big">🍽️</span>Aucune recette ne correspond.</div>
{/if}

<style>
	.search {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		background: var(--surface);
		border: 1px solid var(--border);
		border-radius: 999px;
		padding: 0 0.9rem;
		margin: 0.6rem 0;
		color: var(--muted);
	}
	.search input {
		border: none;
		background: transparent;
		padding-left: 0;
	}
	.search input:focus {
		outline: none;
	}
	.filters {
		display: flex;
		flex-direction: column;
		gap: 0.55rem;
		margin-bottom: 0.4rem;
	}
	.chips.scroll {
		flex-wrap: nowrap;
		overflow-x: auto;
		scrollbar-width: none;
		margin: 0 -1rem;
		padding: 0 1rem;
	}
	.filters select {
		flex: 1;
		min-height: 38px;
		padding: 0.3rem 0.6rem;
		font-size: 0.9rem;
	}
	.grid {
		display: grid;
		gap: 0.6rem;
	}
	@media (min-width: 700px) {
		.grid {
			grid-template-columns: 1fr 1fr;
		}
	}
</style>
