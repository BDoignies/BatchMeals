<script lang="ts">
	import { invalidateAll } from '$app/navigation';
	import { EQUIPMENT } from '#lib/constants';
	import { api, act } from '#lib/client';
	import ItemPicker from '#lib/components/ItemPicker.svelte';

	let { data } = $props();
	let s = $state(structuredClone(data.settings));
	let custom = $state('');

	async function save() {
		const ok = await act(() => api('PUT', '/api/settings', $state.snapshot(s)), 'Réglages enregistrés');
		if (ok !== undefined) invalidateAll();
	}
	const foodName = (id: number) => data.foods.find((f) => f.id === id)?.name ?? '?';
	function addDisliked(id: number) {
		if (!s.dislikedFoods.includes(id)) s.dislikedFoods = [...s.dislikedFoods, id];
	}
	function toggleEquip(e: string) {
		s.equipment = s.equipment.includes(e) ? s.equipment.filter((x) => x !== e) : [...s.equipment, e];
	}
	async function logoutAll() {
		if (!confirm('Déconnecter tous les appareils (y compris celui-ci) ?')) return;
		await api('POST', '/api/logout?all=1');
		window.location.href = '/login';
	}
	const weightLabels: [keyof typeof s.weights, string, string][] = [
		['waste', 'Anti-gaspi', 'finir les paquets entamés et le stock qui périme'],
		['season', 'Saison', 'éviter les fruits et légumes hors saison'],
		['nutrition', 'Nutrition', 'protéines, fibres, légumes, peu de gras saturés et de sel'],
		['easiness', 'Facilité', 'peu de temps actif, préparations en batch'],
		['variety', 'Variété', 'éviter de répéter recettes et protéines']
	];
</script>

<svelte:head><title>Réglages · Repas</title></svelte:head>

<div class="row between"><h1>Réglages</h1><button class="btn primary" onclick={save}>Enregistrer</button></div>

<div class="stack">
	<div class="card stack">
		<h2>Foyer</h2>
		<div class="field"><label for="pp">Nombre de personnes par repas (par défaut)</label><input id="pp" type="number" min="1" bind:value={s.people} /></div>
		<div>
			<span class="lbl">Repas à planifier</span>
			<label class="check"><input type="checkbox" bind:checked={s.slots.lunch} /> Midi</label>
			<label class="check"><input type="checkbox" bind:checked={s.slots.dinner} /> Soir</label>
		</div>
		<label class="check"><input type="checkbox" bind:checked={s.freezer} /> J’ai un congélateur <span class="hint muted small">(permet de garder les batchs plus longtemps)</span></label>
		<label class="check"><input type="checkbox" bind:checked={s.useInventory} /> Tenir compte du stock</label>
		<div class="field">
			<label for="dt">Régime pour les propositions</label>
			<select id="dt" bind:value={s.diet}>
				<option value="any">Tout</option>
				<option value="pescetarian">Pescétarien</option>
				<option value="vegetarian">Végétarien</option>
				<option value="vegan">Végétalien</option>
			</select>
		</div>
	</div>

	<div class="card stack">
		<h2>Ingrédients que je n’aime pas</h2>
		<p class="small muted">Les propositions automatiques les évitent : elles prennent une autre option quand la recette en propose une, retirent un ingrédient facultatif, ou écartent la recette sinon. Les recettes s’ouvrent aussi sur une variante sans eux.</p>
		<div class="chips">
			{#each s.dislikedFoods as id}
				<button class="chip on" onclick={() => (s.dislikedFoods = s.dislikedFoods.filter((x) => x !== id))} title="Retirer">👎 {foodName(id)} ✕</button>
			{:else}
				<span class="small muted">Aucun pour l’instant.</span>
			{/each}
		</div>
		<ItemPicker items={data.foods} placeholder="Ajouter un ingrédient…" allowCreate={false} onpick={(it) => addDisliked(it.id)} />
	</div>

	<div class="card stack">
		<h2>Équipement disponible</h2>
		<p class="small muted">Les propositions automatiques ignorent les recettes qui demandent un équipement absent.</p>
		<div class="chips">
			{#each [...new Set([...EQUIPMENT, ...s.equipment])] as e}
				<button class="chip" class:on={s.equipment.includes(e)} onclick={() => toggleEquip(e)}>{e}</button>
			{/each}
		</div>
		<div class="row">
			<input type="text" bind:value={custom} placeholder="Autre" />
			<button class="btn small" onclick={() => { if (custom.trim()) { s.equipment = [...s.equipment, custom.trim().toLowerCase()]; custom = ''; } }}>Ajouter</button>
		</div>
	</div>

	<div class="card stack">
		<h2>Propositions automatiques</h2>
		<div class="field">
			<span class="lbl">Batch cooking par défaut</span>
			<div class="segmented">
				{#each ['Aucun', 'Un peu', 'Beaucoup', 'Max'] as l, i}
					<button class:on={s.batchLevel === i} onclick={() => (s.batchLevel = i as 0 | 1 | 2 | 3)}>{l}</button>
				{/each}
			</div>
		</div>
		<label class="check"><input type="checkbox" bind:checked={s.avoidOffSeason} /> Éviter les légumes hors saison</label>
		<div class="field">
			<span class="lbl">Courses</span>
			<div class="segmented">
				<button class:on={s.shoppingMode === 'multiple'} onclick={() => (s.shoppingMode = 'multiple')}>Quand il faut</button>
				<button class:on={s.shoppingMode === 'once'} onclick={() => (s.shoppingMode = 'once')}>En une seule fois</button>
			</div>
			<p class="tiny muted">
				{#if s.shoppingMode === 'once'}
					Tout est acheté le même jour : les plats aux produits fragiles sont placés en premier, et l’app prévient si quelque chose ne sera plus frais le jour où il est cuisiné.
				{:else}
					Le moins de passages possible, en achetant les produits frais assez près du jour où ils sont cuisinés (selon leur durée de conservation).
				{/if}
			</p>
		</div>
		<div class="field">
			<label for="mi">Ingrédients différents à acheter, au maximum <span class="hint">par planning généré, épices et huiles non comptées ; vide = pas de limite</span></label>
			<input id="mi" type="number" min="1" step="1" placeholder="pas de limite" value={s.maxItems ?? ''} oninput={(e) => { const n = parseInt(e.currentTarget.value, 10); s.maxItems = n > 0 ? n : null; }} />
		</div>
		<div class="field"><label for="ma">Temps actif maximum par préparation (min)</label><input id="ma" type="number" min="10" bind:value={s.maxActiveMinutes} /></div>
		<span class="lbl">Importance des critères</span>
		{#each weightLabels as [k, l, d]}
			<div class="wrow">
				<div><b>{l}</b><div class="tiny muted">{d}</div></div>
				<input type="range" min="0" max="3" step="0.25" bind:value={s.weights[k]} />
				<span class="tiny">{s.weights[k]}</span>
			</div>
		{/each}
	</div>

	<div class="card stack">
		<h2>Sécurité</h2>
		<p class="small muted">Le mot de passe se change via la variable APP_PASSWORD (fichier .env / docker-compose) puis un redémarrage. {data.sessions} session(s) ouverte(s).</p>
		<button class="btn danger" onclick={logoutAll}>Déconnecter tous les appareils</button>
	</div>

	<p class="tiny muted">Données nutritionnelles : table Ciqual {data.ciqualVersion ?? ''} — ANSES, Licence Ouverte / Etalab.</p>
</div>

<style>
	.lbl {
		font-weight: 600;
		font-size: 0.88rem;
	}
	.wrow {
		display: grid;
		grid-template-columns: 1fr 7rem 2rem;
		gap: 0.6rem;
		align-items: center;
	}
	h2 {
		margin: 0;
	}
</style>
