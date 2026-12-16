<script lang="ts">
	import { CATEGORIES, DIETS, MONTHS, SOLD_BY, UNITS } from '#lib/constants';
	import type { Food } from '#lib/types';
	import { api } from '#lib/client';
	import { formatNumber } from '#lib/text';

	type FoodInput = Omit<Food, 'id'>;
	let {
		food = $bindable(),
		ciqualName = null
	}: { food: FoodInput; ciqualName?: string | null } = $props();

	let ciqQuery = $state('');
	let ciqResults = $state<{ code: number; name: string; kcal: number | null }[]>([]);
	let linkedName = $state<string | null>(ciqualName);
	let searching = $state(false);
	let showManual = $state(!!food.nutrition);
	let aliasesText = $state(food.aliases.join(', '));
	$effect(() => {
		food.aliases = aliasesText
			.split(',')
			.map((s) => s.trim())
			.filter(Boolean);
	});

	let timer: ReturnType<typeof setTimeout>;
	function search() {
		clearTimeout(timer);
		timer = setTimeout(async () => {
			if (ciqQuery.trim().length < 2) {
				ciqResults = [];
				return;
			}
			searching = true;
			try {
				ciqResults = await api('GET', `/api/ciqual?q=${encodeURIComponent(ciqQuery)}`);
			} finally {
				searching = false;
			}
		}, 250);
	}
	async function link(code: number, name: string) {
		food.ciqualCode = code;
		linkedName = name;
		ciqResults = [];
		ciqQuery = '';
		const info = await api<{ guess: { category: Food['category']; diet: Food['diet'] } }>('GET', `/api/ciqual/${code}`);
		if (food.category === 'autres') food.category = info.guess.category;
		if (food.diet === 'vegan' && info.guess.diet !== 'vegan') food.diet = info.guess.diet;
	}
	function toggleMonth(m: number) {
		const s = new Set(food.season ?? []);
		if (s.has(m)) s.delete(m);
		else s.add(m);
		food.season = s.size ? [...s].sort((a, b) => a - b) : null;
	}
	const MANUAL = [
		['energy_kcal', 'Énergie (kcal)'],
		['protein', 'Protéines (g)'],
		['carbs', 'Glucides (g)'],
		['sugars', 'dont sucres (g)'],
		['fat', 'Lipides (g)'],
		['sat_fat', 'dont saturés (g)'],
		['fiber', 'Fibres (g)'],
		['salt', 'Sel (g)']
	];
	function setManual(key: string, v: string) {
		const n = { ...(food.nutrition ?? {}) };
		n[key] = v === '' ? null : Number(v.replace(',', '.'));
		food.nutrition = n;
	}
</script>

<div class="stack">
	<div class="field">
		<label for="fn">Nom</label>
		<input id="fn" type="text" bind:value={food.name} required />
	</div>
	<div class="field">
		<label for="fa">Autres noms <span class="hint">séparés par des virgules (pour reconnaître les recettes importées)</span></label>
		<input id="fa" type="text" bind:value={aliasesText} placeholder="ex. carottes, carotte nouvelle" />
	</div>

	<div class="card flat tight">
		<label for="cq">Données nutritionnelles (Ciqual)</label>
		{#if food.ciqualCode}
			<div class="row between linked">
				<span>✅ {linkedName ?? `Code ${food.ciqualCode}`}</span>
				<button type="button" class="btn small ghost" onclick={() => ((food.ciqualCode = null), (linkedName = null))}>Délier</button>
			</div>
		{:else}
			<p class="small muted">Pas encore relié : cherchez l’aliment le plus proche (cru de préférence).</p>
		{/if}
		<input id="cq" type="search" placeholder="Rechercher dans Ciqual…" bind:value={ciqQuery} oninput={search} />
		{#if ciqResults.length}
			<ul class="results">
				{#each ciqResults as c}
					<li><button type="button" onclick={() => link(c.code, c.name)}>{c.name} <span class="muted tiny">{c.kcal !== null ? formatNumber(c.kcal, { decimals: 0 }) + ' kcal' : ''}</span></button></li>
				{/each}
			</ul>
		{/if}
		<button type="button" class="btn small ghost" onclick={() => (showManual = !showManual)}>{showManual ? 'Masquer' : 'Saisir'} des valeurs manuelles (pour 100 g)</button>
		{#if showManual}
			<p class="tiny muted">Les valeurs saisies remplacent celles de Ciqual.</p>
			<div class="grid-2">
				{#each MANUAL as [key, label]}
					<div class="field">
						<label for="m-{key}" class="tiny">{label}</label>
						<input id="m-{key}" type="number" step="any" value={food.nutrition?.[key] ?? ''} oninput={(e) => setManual(key, e.currentTarget.value)} />
					</div>
				{/each}
			</div>
		{/if}
	</div>

	<div class="grid-2">
		<div class="field">
			<label for="fc">Rayon</label>
			<select id="fc" bind:value={food.category}>
				{#each CATEGORIES as c}<option value={c.value}>{c.icon} {c.label}</option>{/each}
			</select>
		</div>
		<div class="field">
			<label for="fd">Régime</label>
			<select id="fd" bind:value={food.diet}>
				{#each DIETS as d}<option value={d.value}>{d.label}</option>{/each}
			</select>
		</div>
	</div>

	<div class="grid-2">
		<div class="field">
			<label for="pn">Une pièce = <span class="hint">nom</span></label>
			<input id="pn" type="text" bind:value={food.pieceName} placeholder="ex. carotte moyenne, gousse" />
		</div>
		<div class="field">
			<label for="pw">Poids d’une pièce (g)</label>
			<input id="pw" type="number" step="any" min="0" bind:value={food.pieceWeight} />
		</div>
	</div>

	<div class="grid-2">
		<div class="field">
			<label for="sb">S’achète</label>
			<select id="sb" bind:value={food.soldBy}>
				{#each SOLD_BY as s}<option value={s.value}>{s.label}</option>{/each}
			</select>
		</div>
		<div class="field">
			<label for="sd">Se garde (jours) <span class="hint">vide = longtemps</span></label>
			<input id="sd" type="number" min="0" bind:value={food.shelfDays} placeholder="placard" />
		</div>
	</div>

	{#if food.soldBy === 'package'}
		<div class="grid-2">
			<div class="field">
				<label for="pq">Taille du paquet</label>
				<input id="pq" type="number" step="any" min="0" bind:value={food.packageQty} />
			</div>
			<div class="field">
				<label for="pu">Unité</label>
				<select id="pu" bind:value={food.packageUnit}>
					{#each UNITS.filter((u) => ['g', 'kg', 'ml', 'cl', 'l', 'pc'].includes(u.value)) as u}<option value={u.value}>{u.label}</option>{/each}
				</select>
			</div>
		</div>
	{/if}

	<div class="field">
		<label for="de">Densité (g/ml) <span class="hint">pour convertir les volumes (huile 0,92 ; farine 0,55). Vide = 1</span></label>
		<input id="de" type="number" step="any" min="0" bind:value={food.density} />
	</div>

	<div class="field">
		<span class="lbl">Saison en France <span class="hint">laisser vide si non saisonnier</span></span>
		<div class="months">
			{#each MONTHS as m, i}
				<button type="button" class="chip" class:on={food.season?.includes(i + 1)} onclick={() => toggleMonth(i + 1)}>{m}</button>
			{/each}
		</div>
	</div>

	<label class="check"><input type="checkbox" bind:checked={food.needsReview} /> À vérifier</label>
</div>

<style>
	.linked {
		margin-bottom: 0.4rem;
		font-size: 0.92rem;
	}
	.results {
		list-style: none;
		padding: 0;
		margin: 0.4rem 0;
		max-height: 240px;
		overflow-y: auto;
		border: 1px solid var(--border);
		border-radius: 8px;
	}
	.results button {
		all: unset;
		box-sizing: border-box;
		width: 100%;
		padding: 0.5rem 0.6rem;
		cursor: pointer;
		font-size: 0.9rem;
		border-bottom: 1px solid var(--border);
	}
	.results button:hover {
		background: var(--surface-2);
	}
	.months {
		display: grid;
		grid-template-columns: repeat(6, 1fr);
		gap: 0.3rem;
	}
	.months .chip {
		justify-content: center;
		padding: 0.4rem 0;
	}
	.lbl {
		font-weight: 600;
		font-size: 0.88rem;
	}
</style>
