<script lang="ts">
	import { goto } from '$app/navigation';
	import { EQUIPMENT, RECIPE_KINDS, UNITS } from '#lib/constants';
	import type { IngredientLine, IngredientOption, PickItem, Unit } from '#lib/types';
	import { parseIngredientLine, parseRecipeText, recipeToText, type RecipeDraft } from '#lib/textformat';
	import { api, act } from '#lib/client';
	import ItemPicker from './ItemPicker.svelte';
	import FoodForm from './FoodForm.svelte';
	import Sheet from './Sheet.svelte';
	import { toast } from '#lib/toast.svelte';

	interface FoodLite {
		id: number;
		name: string;
		aliases: string[];
		pieceName: string | null;
		pieceWeight: number | null;
		density: number | null;
		packageQty: number | null;
		packageUnit: Unit | null;
	}

	let {
		initial,
		recipeId = null,
		foods: initialFoods,
		recipes
	}: { initial: RecipeDraft; recipeId?: number | null; foods: FoodLite[]; recipes: { id: number; name: string }[] } = $props();

	let r = $state<RecipeDraft>(structuredClone($state.snapshot(initial)) as RecipeDraft);
	let foods = $state(initialFoods);
	let mode = $state<'form' | 'text'>('form');
	let text = $state('');
	let saving = $state(false);
	let stepsText = $state(r.steps.join('\n'));
	let tagsText = $state(r.tags.join(', '));
	let freezable = $state(r.freezerDays !== null);
	let customEquip = $state('');

	const items = $derived<PickItem[]>([
		...foods.map((f) => ({ type: 'food' as const, id: f.id, name: f.name, aliases: f.aliases })),
		...recipes.filter((x) => x.id !== recipeId).map((x) => ({ type: 'recipe' as const, id: x.id, name: x.name }))
	]);
	const parseCtx = $derived({ foods: foods.map((f) => ({ id: f.id, name: f.name, aliases: f.aliases })), recipes });

	function optName(o: IngredientOption) {
		if (o.recipeId) return recipes.find((x) => x.id === o.recipeId)?.name ?? '';
		if (o.foodId) return foods.find((f) => f.id === o.foodId)?.name ?? '';
		return o.name ?? '';
	}
	function newOption(): IngredientOption {
		return { foodId: null, recipeId: null, name: '', quantity: null, unit: 'g', note: null };
	}
	function addLine() {
		r.ingredients.push({ label: null, optional: false, options: [newOption()] });
	}
	function removeLine(i: number) {
		r.ingredients.splice(i, 1);
	}
	function move(i: number, d: number) {
		const j = i + d;
		if (j < 0 || j >= r.ingredients.length) return;
		const [l] = r.ingredients.splice(i, 1);
		r.ingredients.splice(j, 0, l);
	}
	function pick(o: IngredientOption, it: PickItem) {
		if (it.type === 'recipe') {
			o.recipeId = it.id;
			o.foodId = null;
			o.name = null;
			if (o.unit !== 'g') o.unit = 'portion';
			if (o.quantity === null) o.quantity = 1;
		} else {
			o.foodId = it.id;
			o.recipeId = null;
			o.name = null;
			if (o.unit === 'portion') o.unit = 'g';
		}
	}
	function unitsFor(o: IngredientOption) {
		if (o.recipeId) return UNITS.filter((u) => ['portion', 'g'].includes(u.value));
		return UNITS.filter((u) => u.value !== 'portion');
	}

	// quick entry: paste lines in the text syntax
	let quick = $state('');
	let quickOpen = $state(false);
	function addQuick() {
		const lines = quick
			.split('\n')
			.map((l) => parseIngredientLine(l, parseCtx))
			.filter((x): x is IngredientLine => !!x);
		r.ingredients.push(...lines);
		quick = '';
		quickOpen = false;
		toast(`${lines.length} ligne${lines.length > 1 ? 's' : ''} ajoutée${lines.length > 1 ? 's' : ''}`);
	}

	// create a food from an unknown name
	let foodSheet = $state(false);
	let newFood = $state<Record<string, unknown> | null>(null);
	function startCreateFood(name: string) {
		newFood = {
			name: name.charAt(0).toUpperCase() + name.slice(1),
			aliases: [],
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
		};
		foodSheet = true;
	}
	async function saveNewFood() {
		if (!newFood) return;
		const rawName = String(newFood.name);
		const res = await act(() => api<{ id: number }>('POST', '/api/foods', newFood));
		if (!res) return;
		const created: FoodLite = { id: res.id, name: rawName, aliases: (newFood.aliases as string[]) ?? [], pieceName: (newFood.pieceName as string) ?? null, pieceWeight: (newFood.pieceWeight as number) ?? null, density: null, packageQty: null, packageUnit: null };
		foods = [...foods, created].sort((a, b) => a.name.localeCompare(b.name));
		// link every option of this recipe that used this raw name
		for (const l of r.ingredients) for (const o of l.options) if (!o.foodId && !o.recipeId && o.name && o.name.toLowerCase() === rawName.toLowerCase()) {
			o.foodId = res.id;
			o.name = null;
		}
		foodSheet = false;
		toast('Ingrédient créé');
	}

	function toText() {
		syncFields();
		text = recipeToText(
			$state.snapshot(r) as RecipeDraft,
			(id) => foods.find((f) => f.id === id) as never,
			(id) => recipes.find((x) => x.id === id)
		);
		mode = 'text';
	}
	function fromText() {
		const parsed = parseRecipeText(text, parseCtx);
		if (!parsed.length) {
			toast('Aucune recette trouvée (la première ligne doit être « # Nom »)', 'error');
			return false;
		}
		const p = parsed[0].recipe;
		// keep "@Name" references to existing recipes
		r = p;
		stepsText = r.steps.join('\n');
		tagsText = r.tags.join(', ');
		freezable = r.freezerDays !== null;
		mode = 'form';
		if (parsed[0].warnings.length) toast(parsed[0].warnings.slice(0, 3).join(' · '), 'error');
		return true;
	}

	function syncFields() {
		r.steps = stepsText
			.split('\n')
			.map((s) => s.replace(/^\s*(\d+[.)]|[-•*])\s*/, '').trim())
			.filter(Boolean);
		r.tags = tagsText
			.split(',')
			.map((s) => s.trim().toLowerCase())
			.filter(Boolean);
		if (!freezable) r.freezerDays = null;
		else if (r.freezerDays === null) r.freezerDays = 90;
	}

	function toggleEquip(e: string) {
		r.equipment = r.equipment.includes(e) ? r.equipment.filter((x) => x !== e) : [...r.equipment, e];
	}

	async function save() {
		if (mode === 'text' && !fromText()) return;
		syncFields();
		if (!r.name.trim()) {
			toast('Donnez un nom à la recette', 'error');
			return;
		}
		saving = true;
		try {
			const body = $state.snapshot(r);
			if (recipeId) {
				const ok = await act(() => api('PUT', `/api/recipes/${recipeId}`, body));
				if (ok !== undefined) goto(`/recettes/${recipeId}`, { invalidateAll: true });
			} else {
				const res = await act(() => api<{ id: number }>('POST', '/api/recipes', body));
				if (res) goto(`/recettes/${res.id}`);
			}
		} finally {
			saving = false;
		}
	}
	const unknownCount = $derived(r.ingredients.reduce((n, l) => n + l.options.filter((o) => !o.foodId && !o.recipeId && o.name).length, 0));
</script>

<div class="toolbar row between">
	<div class="segmented">
		<button class:on={mode === 'form'} onclick={() => mode === 'text' && fromText()}>Formulaire</button>
		<button class:on={mode === 'text'} onclick={() => mode === 'form' && toText()}>Texte</button>
	</div>
	<button class="btn primary" onclick={save} disabled={saving}>{saving ? 'Enregistrement…' : 'Enregistrer'}</button>
</div>

{#if mode === 'text'}
	<p class="small muted">Format texte : voir l’aide sur la page <a href="/import">Importer</a>. Les lignes « Label: a | b » sont des choix, « ? » rend une ligne facultative, « @Recette » utilise une autre recette.</p>
	<textarea class="mono" bind:value={text} rows="24"></textarea>
{:else}
	<div class="stack">
		<div class="card stack">
			<div class="field"><label for="rn">Nom</label><input id="rn" type="text" bind:value={r.name} placeholder="ex. Curry de légumes" /></div>
			<div class="field"><label for="rd">Description</label><input id="rd" type="text" bind:value={r.description} /></div>
			<div class="grid-2">
				<div class="field">
					<label for="rk">Type</label>
					<select id="rk" bind:value={r.kind}>{#each RECIPE_KINDS as k}<option value={k.value}>{k.label}</option>{/each}</select>
				</div>
				<div class="field"><label for="rs">Portions</label><input id="rs" type="number" min="1" step="0.5" bind:value={r.servings} /></div>
			</div>
			<div class="grid-2">
				<div class="field">
					<label for="ra">Temps actif (min) <span class="hint">vous êtes aux fourneaux</span></label>
					<input id="ra" type="number" min="0" bind:value={r.activeMinutes} />
				</div>
				<div class="field">
					<label for="rp">Temps passif (min) <span class="hint">four, mijotage, repos</span></label>
					<input id="rp" type="number" min="0" bind:value={r.passiveMinutes} />
				</div>
			</div>
			<div class="grid-2">
				<div class="field"><label for="rf">Se garde au frigo (jours)</label><input id="rf" type="number" min="0" bind:value={r.fridgeDays} /></div>
				<div class="field">
					<label class="check" for="rz"><input id="rz" type="checkbox" bind:checked={freezable} /> Se congèle</label>
					{#if freezable}<input type="number" min="1" bind:value={r.freezerDays} aria-label="Jours au congélateur" placeholder="jours" />{/if}
				</div>
			</div>
		</div>

		<div class="card">
			<div class="row between"><h2>Ingrédients</h2><button class="btn small" onclick={() => (quickOpen = true)}>Saisie rapide</button></div>
			{#if unknownCount}<p class="alert small">{unknownCount} ingrédient{unknownCount > 1 ? 's' : ''} non reconnu{unknownCount > 1 ? 's' : ''} (en rouge) : choisissez dans la liste ou créez-le pour avoir la nutrition.</p>{/if}
			<div class="lines">
				{#each r.ingredients as line, i}
					<div class="line" class:choice={line.options.length > 1}>
						<div class="line-head row">
							{#if line.options.length > 1 || line.label}
								<input class="label-in" type="text" bind:value={line.label} placeholder="Choix (ex. Protéine)" />
							{:else}
								<span class="grow"></span>
							{/if}
							<label class="check small"><input type="checkbox" bind:checked={line.optional} /> facultatif</label>
							<button class="icon-btn" onclick={() => move(i, -1)} aria-label="Monter">↑</button>
							<button class="icon-btn" onclick={() => move(i, 1)} aria-label="Descendre">↓</button>
							<button class="icon-btn" onclick={() => removeLine(i)} aria-label="Supprimer">✕</button>
						</div>
						{#each line.options as o, k}
							<div class="opt" class:unknown={!o.foodId && !o.recipeId && o.name}>
								{#if k > 0}<span class="or">ou</span>{/if}
								<input class="qty" type="number" step="any" min="0" placeholder="qté" bind:value={o.quantity} />
								<select class="unit" bind:value={o.unit}>{#each unitsFor(o) as u}<option value={u.value}>{u.short}</option>{/each}</select>
								<div class="item">
									<ItemPicker {items} value={optName(o)} onpick={(it) => pick(o, it)} oncreate={(name) => ((o.name = name), (o.foodId = null), (o.recipeId = null))} />
								</div>
								<input class="note" type="text" placeholder="note" bind:value={o.note} />
								{#if !o.foodId && !o.recipeId && o.name}
									<button class="btn small" onclick={() => startCreateFood(o.name!)}>Créer</button>
								{/if}
								{#if line.options.length > 1}
									<button class="icon-btn" onclick={() => line.options.splice(k, 1)} aria-label="Retirer l’option">−</button>
								{/if}
							</div>
						{/each}
						<button class="btn small ghost" onclick={() => line.options.push(newOption())}>+ alternative (au choix)</button>
					</div>
				{/each}
			</div>
			<button class="btn block" onclick={addLine}>+ Ajouter un ingrédient</button>
			<p class="tiny muted">Quantité vide = « à convenance » (sel, poivre…). Une autre recette peut servir d’ingrédient (ex. une sauce, une base).</p>
		</div>

		<div class="card stack">
			<div class="field">
				<label for="st">Étapes <span class="hint">une par ligne</span></label>
				<textarea id="st" bind:value={stepsText} rows="8"></textarea>
				<span class="hint">
					Les durées écrites dans le texte (« enfourner 25 min », « laisser mijoter 30 min ») servent au déroulé minuté des sessions. Pour préciser une étape, ajoutez à la fin
					<code>[5 min]</code> (mains occupées), <code>[four 25 min]</code>, <code>[feu 20 min]</code> ou <code>[passif 1 h]</code> (sans surveillance) ; ce repère n’est pas affiché.
				</span>
			</div>
			<div class="field">
				<span class="lbl">Équipement nécessaire</span>
				<div class="chips">
					{#each [...new Set([...EQUIPMENT, ...r.equipment])] as e}
						<button type="button" class="chip" class:on={r.equipment.includes(e)} onclick={() => toggleEquip(e)}>{e}</button>
					{/each}
				</div>
				<div class="row">
					<input type="text" bind:value={customEquip} placeholder="Autre équipement" />
					<button class="btn small" onclick={() => { if (customEquip.trim()) { r.equipment = [...r.equipment, customEquip.trim().toLowerCase()]; customEquip = ''; } }}>Ajouter</button>
				</div>
			</div>
			<div class="field"><label for="tg">Tags <span class="hint">séparés par des virgules</span></label><input id="tg" type="text" bind:value={tagsText} placeholder="ex. italien, rapide" /></div>
			<div class="field"><label for="no">Notes</label><textarea id="no" bind:value={r.notes} rows="3"></textarea></div>
			<div class="field"><label for="src">Source (lien)</label><input id="src" type="url" bind:value={r.sourceUrl} /></div>
		</div>
	</div>
{/if}

<div class="bottom"><button class="btn primary block" onclick={save} disabled={saving}>Enregistrer</button></div>

<Sheet bind:open={quickOpen} title="Saisie rapide">
	<p class="small muted">Une ligne par ingrédient, ex. « 200 g carottes », « Protéine: 300 g poulet | 300 g tofu », « ? persil », « 1 portion @Riz basmati ».</p>
	<textarea bind:value={quick} rows="10" placeholder={'2 oignons\n3 c. à soupe huile d’olive\n400 g tomates pelées'}></textarea>
	{#snippet footer()}
		<button class="btn" onclick={() => (quickOpen = false)}>Annuler</button>
		<button class="btn primary" onclick={addQuick}>Ajouter</button>
	{/snippet}
</Sheet>

<Sheet bind:open={foodSheet} title="Nouvel ingrédient">
	{#if newFood}
		<FoodForm bind:food={newFood as never} />
	{/if}
	{#snippet footer()}
		<button class="btn" onclick={() => (foodSheet = false)}>Annuler</button>
		<button class="btn primary" onclick={saveNewFood}>Créer</button>
	{/snippet}
</Sheet>

<style>
	.toolbar {
		margin: 0.5rem 0 1rem;
		position: sticky;
		top: 0;
		z-index: 20;
		background: var(--bg);
		padding: 0.4rem 0;
	}
	.mono {
		font-family: ui-monospace, 'SF Mono', Menlo, Consolas, monospace;
		font-size: 14px;
	}
	.lines {
		display: flex;
		flex-direction: column;
		gap: 0.6rem;
		margin: 0.7rem 0;
	}
	.line {
		border: 1px solid var(--border);
		border-radius: var(--radius-sm);
		padding: 0.4rem 0.5rem 0.3rem;
	}
	.line.choice {
		border-color: color-mix(in srgb, var(--primary) 40%, var(--border));
		background: color-mix(in srgb, var(--primary-soft) 40%, transparent);
	}
	.line-head {
		gap: 0.2rem;
	}
	.line-head .check {
		font-size: 0.8rem;
		margin-right: auto;
	}
	.label-in {
		max-width: 14rem;
		min-height: 34px;
		padding: 0.25rem 0.5rem;
		font-size: 0.9rem;
		margin-right: 0.4rem;
	}
	.opt {
		display: grid;
		grid-template-columns: 4.6rem 5.4rem 1fr;
		gap: 0.35rem;
		align-items: center;
		margin: 0.35rem 0;
	}
	.opt .item {
		min-width: 0;
	}
	.opt .note {
		grid-column: 1 / 3;
	}
	.opt.unknown :global(.picker input) {
		border-color: var(--danger);
	}
	.or {
		grid-column: 1 / -1;
		font-size: 0.72rem;
		font-weight: 700;
		color: var(--primary);
		text-transform: uppercase;
	}
	.opt input,
	.opt select {
		min-height: 38px;
		padding: 0.3rem 0.45rem;
	}
	.lbl {
		font-weight: 600;
		font-size: 0.88rem;
	}
	.bottom {
		margin: 1.2rem 0;
	}
	@media (min-width: 700px) {
		.opt {
			grid-template-columns: 5rem 6rem 1fr 10rem auto auto;
		}
		.opt .note {
			grid-column: auto;
		}
	}
</style>
