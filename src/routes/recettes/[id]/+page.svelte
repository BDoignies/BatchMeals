<script lang="ts">
	import { goto, invalidateAll } from '$app/navigation';
	import { makeContext, normalizeVariant, recipeNutrition, flatten, seasonOfFlat, recipeDiet, easinessScore, EASINESS_LABELS, preferredVariant, dislikedIn, optionLabel, subRecipesWithChoices, withSubChoices } from '#lib/analysis';
	import { cookPlan } from '#lib/cooking';
	import CookView from '#lib/components/CookView.svelte';
	import { DIETS, RECIPE_KINDS, SLOTS } from '#lib/constants';
	import { describeQuantity } from '#lib/units';
	import { purchaseFor } from '#lib/purchase';
	import { addDays, formatDate, formatMinutes, formatNumber, today, MONTHS_SHORT_FR } from '#lib/text';
	import { api, act } from '#lib/client';
	import { toast } from '#lib/toast.svelte';
	import { uploadRecipePhoto } from '#lib/photo';
	import NutritionPanel from '#lib/components/NutritionPanel.svelte';
	import Sheet from '#lib/components/Sheet.svelte';
	import type { IngredientOption, Slot, SubChoices } from '#lib/types';

	let { data } = $props();
	// alternatives picked inside sub-recipes (e.g. tofu in the bowl's "Poulet croustillant"), for this page only
	let subChoices = $state<SubChoices>({});
	const ctx = $derived(withSubChoices(makeContext(data.foods, data.recipes, data.disliked), subChoices));
	const r = $derived(data.recipe);

	let servings = $state(data.people);
	// default variant, avoiding ingredients you don't like when an alternative exists
	let variant = $state(preferredVariant(data.recipe, data.disliked, makeContext(data.foods, data.recipes, data.disliked)));
	$effect(() => {
		// reset when navigating to another recipe
		data.recipe.id;
		variant = preferredVariant(data.recipe, data.disliked, makeContext(data.foods, data.recipes, data.disliked));
		subChoices = {};
	});

	const v = $derived(normalizeVariant(r, variant));
	const scale = $derived(servings / r.servings);
	const nutrition = $derived(recipeNutrition(r, v, servings, ctx));
	const flat = $derived(flatten(r, v, servings, ctx));
	const month = new Date().getMonth() + 1;
	const season = $derived(seasonOfFlat(flat, month, ctx));
	const diet = $derived(recipeDiet(r, v, ctx));
	const totalActive = $derived(r.activeMinutes + flat.subActiveMinutes);
	const easiness = $derived(easinessScore(totalActive));
	const disliked = $derived(dislikedIn(r, v, data.disliked, ctx));
	const dislikedSet = $derived(new Set(data.disliked));
	const sections = $derived(cookPlan([{ recipe: r, variant: v, portions: servings }], ctx));
	const subSections = $derived(sections.filter((x) => x.isSub));
	// sub-recipes used directly whose ingredients have alternatives, shown under their line
	const subAlternatives = $derived(subRecipesWithChoices(r, v, ctx));
	const subChanged = $derived(Object.keys(subChoices).length > 0);
	function chooseInSub(sub: { recipe: { id: number }; variant: number[] }, line: number, k: number) {
		subChoices = { ...subChoices, [sub.recipe.id]: sub.variant.map((x, j) => (j === line ? k : x)) };
	}

	let wakeLock: WakeLockSentinel | null = null;
	let cooking = $state(false);
	async function toggleCooking() {
		cooking = !cooking;
		try {
			if (cooking && 'wakeLock' in navigator) wakeLock = await navigator.wakeLock.request('screen');
			else {
				await wakeLock?.release();
				wakeLock = null;
			}
		} catch {
			/* not supported */
		}
	}

	function optionName(o: IngredientOption): string {
		if (o.recipeId) return ctx.recipes.get(o.recipeId)?.name ?? '(recette supprimée)';
		if (o.foodId) return ctx.foods.get(o.foodId)?.name ?? '?';
		return o.name ?? '?';
	}
	function optionQty(o: IngredientOption) {
		const q = o.quantity === null ? null : o.quantity * scale;
		const food = o.foodId ? ctx.foods.get(o.foodId) : null;
		return describeQuantity(q, o.unit, food);
	}
	const offMonths = (id: number | null | undefined) => {
		const f = id ? ctx.foods.get(id) : null;
		return f?.season?.length && !f.season.includes(month) ? f.season : null;
	};

	// ----- add to plan -----
	let planOpen = $state(false);
	let planDate = $state(today());
	let planSlot = $state<Slot>('dinner');
	let planMeals = $state(1);
	let planPeople = $state(data.people);
	const keeps = $derived(Math.max(r.fridgeDays ?? 1, data.freezer && r.freezerDays ? r.freezerDays : 0));
	const planSlots = $derived.by(() => {
		const out: { date: string; slot: Slot }[] = [];
		let d = planDate;
		let s: Slot = planSlot;
		const enabled = (['lunch', 'dinner'] as Slot[]).filter((x) => data.slots[x]);
		const order = enabled.length ? enabled : (['lunch', 'dinner'] as Slot[]);
		while (out.length < planMeals) {
			out.push({ date: d, slot: s });
			const i = order.indexOf(s);
			if (i < 0 || i === order.length - 1) {
				d = addDays(d, 1);
				s = order[0];
			} else s = order[i + 1];
		}
		return out;
	});
	async function addToPlan() {
		const res = await act(() =>
			api<{ merged: boolean }>('POST', '/api/plan/batch', { recipeId: r.id, variant: v, meals: planSlots.map((m) => ({ ...m, people: planPeople })) })
		);
		if (res) {
			planOpen = false;
			toast(res.merged ? 'Ajouté au batch déjà prévu (cuisiné une seule fois)' : 'Ajouté au planning');
			invalidateAll();
		}
	}

	// ----- shopping -----
	async function addToShopping() {
		let n = 0;
		for (const [foodId, grams] of flat.grams) {
			const f = ctx.foods.get(foodId);
			if (!f || (f.shelfDays === null && ['epices', 'matieres-grasses', 'condiments'].includes(f.category))) continue;
			const p = purchaseFor(f, grams);
			await api('POST', '/api/shopping', { foodId, label: f.name, quantity: p.unit === 'g' ? Math.round(p.count) : p.count, unit: p.unit });
			n++;
		}
		toast(`${n} article${n > 1 ? 's' : ''} ajouté${n > 1 ? 's' : ''} aux courses (hors épices et huiles)`);
	}

	async function toggleFav() {
		await act(() => api('POST', `/api/recipes/${r.id}/favorite`, { favorite: !r.favorite }));
		invalidateAll();
	}
	async function duplicate() {
		const { id: _id, favorite: _f, photo: _p, createdAt: _c, updatedAt: _u, ...rest } = r;
		const res = await act(() => api<{ id: number }>('POST', '/api/recipes', { ...rest, name: r.name + ' (copie)' }));
		if (res) goto(`/recettes/${res.id}/modifier`);
	}
	async function remove() {
		if (!confirm(`Supprimer « ${r.name} » ?`)) return;
		const res = await act(() => api('DELETE', `/api/recipes/${r.id}`));
		if (res) goto('/recettes');
	}
	let uploading = $state(false);
	async function pickPhoto(e: Event) {
		const input = e.currentTarget as HTMLInputElement;
		const file = input.files?.[0];
		input.value = '';
		if (!file) return;
		uploading = true;
		try {
			const ok = await act(() => uploadRecipePhoto(r.id, file), 'Photo enregistrée');
			if (ok) invalidateAll();
		} finally {
			uploading = false;
		}
	}
	async function removePhoto() {
		if (!confirm('Retirer la photo ?')) return;
		if ((await act(() => api('DELETE', `/api/recipes/${r.id}/photo`))) !== undefined) invalidateAll();
	}
	const dietLabel = (d: string) => DIETS.find((x) => x.value === d)?.label ?? d;
	const monthsText = (m: number[]) => m.map((x) => MONTHS_SHORT_FR[x - 1]).join(', ');
</script>

<svelte:head><title>{r.name} · Repas</title></svelte:head>

<a href="/recettes" class="back muted small">← Recettes</a>
{#if r.photo}
	<figure class="photo">
		<img src="/{r.photo}" alt={r.name} />
		<div class="photo-actions">
			<label class="btn small">{uploading ? 'Envoi…' : '📷 Changer'}<input type="file" accept="image/*" hidden disabled={uploading} onchange={pickPhoto} /></label>
			<button class="btn small" onclick={removePhoto}>Retirer</button>
		</div>
	</figure>
{/if}
<div class="head">
	<h1>{r.name}</h1>
	<button class="icon-btn fav" class:on={r.favorite} onclick={toggleFav} aria-label="Favori">{r.favorite ? '★' : '☆'}</button>
</div>
{#if r.description}<p class="muted">{r.description}</p>{/if}

<div class="chips">
	<span class="chip">{RECIPE_KINDS.find((k) => k.value === r.kind)?.label}</span>
	<span class="chip {diet === 'meat' ? 'orange' : diet === 'fish' ? 'blue' : 'green'}">{dietLabel(diet)}</span>
	{#if data.summary.minDiet !== data.summary.diet}<span class="chip green" title="Calculé d’après les ingrédients : choisissez les alternatives ci-dessous (y compris dans les recettes de base utilisées).">possible en {dietLabel(data.summary.minDiet).toLowerCase()}</span>{/if}
	{#if season.seasonal.length && !season.offSeason.length}<span class="chip green">🌱 de saison</span>{/if}
	{#each r.equipment as e}<span class="chip">{e}</span>{/each}
	{#each r.tags as t}<a class="chip blue" href="/recettes?kind=all&tag={encodeURIComponent(t)}">#{t}</a>{/each}
</div>

<div class="facts card flat">
	<div><b>{formatMinutes(totalActive)}</b><span>actif{flat.subActiveMinutes ? ` (dont ${formatMinutes(flat.subActiveMinutes)} de bases)` : ''}</span></div>
	<div><b>{formatMinutes(r.passiveMinutes)}</b><span>passif</span></div>
	<div><b class="stars">{'●'.repeat(easiness)}{'○'.repeat(5 - easiness)}</b><span>{EASINESS_LABELS[easiness]}</span></div>
	<div><b>{r.fridgeDays ?? '–'} j</b><span>au frigo{r.freezerDays ? ` · ❄ ${r.freezerDays} j` : ''}</span></div>
</div>

{#if season.offSeason.length}
	<div class="alert">⚠ Hors saison en ce moment : <b>{season.offSeason.join(', ')}</b></div>
{/if}
{#if disliked.length}
	<div class="alert">👎 Contient {disliked.join(', ')}, que vous n’aimez pas.</div>
{/if}

<div class="actions">
	<button class="btn primary" onclick={() => (planOpen = true)}>📅 Planifier</button>
	<button class="btn" onclick={addToShopping}>🛒 Aux courses</button>
	<a class="btn" href="/recettes/{r.id}/modifier">✏️ Modifier</a>
	{#if !r.photo}
		<label class="btn">{uploading ? 'Envoi…' : '📷 Photo'}<input type="file" accept="image/*" hidden disabled={uploading} onchange={pickPhoto} /></label>
	{/if}
</div>

<div class="cols">
	<section>
		<div class="section-title">
			<h2>Ingrédients</h2>
			<div class="servings">
				<button class="icon-btn" onclick={() => (servings = Math.max(1, servings - 1))} aria-label="Moins">−</button>
				<span><b>{servings}</b> portion{servings > 1 ? 's' : ''}</span>
				<button class="icon-btn" onclick={() => (servings = servings + 1)} aria-label="Plus">+</button>
			</div>
		</div>
		<ul class="list ings card">
			{#each r.ingredients as line, i}
				<li class:off={v[i] < 0}>
					{#if line.options.length > 1 || line.label}
						<div class="choice-label">{line.label ?? 'Au choix'}{line.optional ? ' · facultatif' : ''}</div>
					{/if}
					{#if line.options.length > 1}
						<div class="opts">
							{#if line.optional}
								<button class="chip" class:on={v[i] < 0} onclick={() => (variant = v.map((x, j) => (j === i ? -1 : x)))}>Sans</button>
							{/if}
							{#each line.options as o, k}
								<button class="chip" class:on={v[i] === k} class:disliked={!!o.foodId && dislikedSet.has(o.foodId)} onclick={() => (variant = v.map((x, j) => (j === i ? k : x)))}>{optionLabel(line, k, ctx)}</button>
							{/each}
						</div>
					{/if}
					{#if v[i] >= 0 || line.options.length === 1}
						{@const o = line.options[Math.max(0, v[i])]}
						{@const q = optionQty(o)}
						<div class="ing">
							{#if line.optional && line.options.length === 1}
								<input type="checkbox" checked={v[i] >= 0} onchange={(e) => (variant = v.map((x, j) => (j === i ? (e.currentTarget.checked ? 0 : -1) : x)))} aria-label="Inclure" />
							{/if}
							<span class="qty">{q.main || '—'}</span>
							<span class="name">
								{#if o.recipeId}<a href="/recettes/{o.recipeId}">{optionName(o)}</a>{:else}{optionName(o)}{/if}
								{#if o.note}<span class="muted">, {o.note}</span>{/if}
								{#if o.foodId && dislikedSet.has(o.foodId)}<span class="chip warn">👎</span>{/if}
								{#if line.optional && line.options.length === 1}<span class="chip tiny">facultatif</span>{/if}
								{#if !o.foodId && !o.recipeId}<span class="chip red" title="Non relié à un ingrédient : pas de nutrition">?</span>{/if}
								{#if offMonths(o.foodId)}<span class="chip warn" title="Saison : {monthsText(offMonths(o.foodId)!)}">hors saison</span>{/if}
								{#if q.hint}<span class="hint">{q.hint}</span>{/if}
								{#if !q.main}<span class="hint">à convenance</span>{/if}
							</span>
						</div>
						{#each subAlternatives.filter((x) => x.line === i) as sub (sub.recipe.id)}
							{#each sub.recipe.ingredients as sl, li}
								{#if sl.options.length > 1}
									<div class="sub-choice">
										<div class="choice-label">Dans {sub.recipe.name} · {sl.label ?? 'au choix'}{sl.optional ? ' · facultatif' : ''}</div>
										<div class="opts">
											{#if sl.optional}
												<button class="chip" class:on={sub.variant[li] < 0} onclick={() => chooseInSub(sub, li, -1)}>Sans</button>
											{/if}
											{#each sl.options as so, k}
												<button class="chip" class:on={sub.variant[li] === k} class:disliked={!!so.foodId && dislikedSet.has(so.foodId)} onclick={() => chooseInSub(sub, li, k)}>{optionLabel(sl, k, ctx)}</button>
											{/each}
										</div>
									</div>
								{/if}
							{/each}
						{/each}
					{/if}
				</li>
			{/each}
		</ul>

		<NutritionPanel n={nutrition} />
	</section>

	<section>
		<div class="section-title">
			<h2>Préparation</h2>
			<button class="btn small" class:primary={cooking} onclick={toggleCooking} title="Garde l'écran allumé">{cooking ? '🔆 Mode cuisine' : '🔅 Mode cuisine'}</button>
		</div>
		{#if subSections.length}
			<p class="small muted">Cette recette utilise {subSections.length > 1 ? 'd’autres recettes, à préparer' : 'une autre recette, à préparer'} d’abord : leurs ingrédients sont comptés dans les courses et la nutrition.</p>
		{/if}
		<CookView {sections} big={cooking} ingredients="subs" />
		{#if r.sourceUrl}<p class="small">Source : <a href={r.sourceUrl} target="_blank" rel="noopener noreferrer">{new URL(r.sourceUrl).hostname}</a></p>{/if}
		{#if data.usedIn.length}
			<p class="small muted">Utilisée dans : {#each data.usedIn as u, i}<a href="/recettes/{u.id}">{u.name}</a>{i < data.usedIn.length - 1 ? ', ' : ''}{/each}</p>
		{/if}
		{#if data.planned.length}
			<p class="small muted">Prévue : {data.planned.map((m) => formatDate(m[0].date)).join(', ')}</p>
		{/if}

		<div class="more row wrap">
			<button class="btn small" onclick={duplicate}>Dupliquer</button>
			<a class="btn small" href="/api/export?format=text&id={r.id}">Exporter (texte)</a>
			<button class="btn small danger" onclick={remove}>Supprimer</button>
		</div>
	</section>
</div>

<Sheet bind:open={planOpen} title="Planifier « {r.name} »">
	<div class="stack">
		<div class="grid-2">
			<div class="field"><label for="pd">Premier repas</label><input id="pd" type="date" bind:value={planDate} /></div>
			<div class="field">
				<label for="ps">Moment</label>
				<select id="ps" bind:value={planSlot}>{#each SLOTS as s}<option value={s.value}>{s.label}</option>{/each}</select>
			</div>
		</div>
		<div class="grid-2">
			<div class="field"><label for="pp">Personnes</label><input id="pp" type="number" min="1" bind:value={planPeople} /></div>
			<div class="field">
				<label for="pm">Nombre de repas <span class="hint">(batch)</span></label>
				<input id="pm" type="number" min="1" max="14" bind:value={planMeals} />
			</div>
		</div>
		<p class="small muted">
			Cuisiné une fois le {formatDate(planDate)} pour <b>{planMeals * planPeople} portions</b>, mangé :
			{planSlots.map((s) => `${formatDate(s.date)} ${s.slot === 'lunch' ? 'midi' : 'soir'}`).join(' · ')}
		</p>
		{#if subChanged}
			<p class="small alert">Le planning retient les choix de la recette elle-même, pas ceux faits dans {subAlternatives.map((x) => x.recipe.name).join(', ')} : ils seront préparés avec leur version habituelle.</p>
		{/if}
		{#if planSlots.length && planSlots[planSlots.length - 1].date > addDays(planDate, keeps)}
			<div class="alert">Le dernier repas dépasse la conservation ({keeps} j{data.freezer && r.freezerDays ? ', congélateur compris' : ''}).</div>
		{/if}
		<button class="btn primary block" onclick={addToPlan}>Ajouter au planning</button>
	</div>
</Sheet>

<style>
	.back {
		display: inline-block;
		margin-bottom: 0.4rem;
	}
	.photo {
		position: relative;
		margin: 0.4rem 0 0.6rem;
	}
	.photo img {
		display: block;
		width: 100%;
		max-height: 360px;
		object-fit: cover;
		border-radius: var(--radius-sm);
		background: var(--surface-2);
	}
	.photo-actions {
		position: absolute;
		right: 0.5rem;
		bottom: 0.5rem;
		display: flex;
		gap: 0.35rem;
	}
	.photo-actions .btn {
		background: rgb(255 255 255 / 85%);
		color: #222;
	}
	.head {
		display: flex;
		justify-content: space-between;
		align-items: flex-start;
		gap: 0.5rem;
	}
	.fav {
		font-size: 1.5rem;
		color: var(--muted);
	}
	.fav.on {
		color: var(--accent);
	}
	.facts {
		display: grid;
		grid-template-columns: repeat(4, 1fr);
		gap: 0.3rem;
		margin: 0.8rem 0;
		padding: 0.7rem 0.5rem;
		text-align: center;
	}
	.facts div {
		display: flex;
		flex-direction: column;
	}
	.facts b {
		font-size: 1rem;
	}
	.facts span {
		font-size: 0.72rem;
		color: var(--muted);
	}
	.actions {
		display: grid;
		grid-template-columns: repeat(3, 1fr);
		gap: 0.5rem;
		margin: 0.8rem 0 0.2rem;
	}
	.actions .btn {
		padding: 0.5rem;
		font-size: 0.88rem;
	}
	.servings {
		display: flex;
		align-items: center;
		background: var(--surface);
		border: 1px solid var(--border);
		border-radius: 999px;
	}
	.servings span {
		font-size: 0.9rem;
		min-width: 6.5em;
		text-align: center;
	}
	.ings {
		padding: 0.2rem 0.9rem;
		margin-bottom: 1rem;
	}
	.ings li.off .ing {
		opacity: 0.5;
	}
	.choice-label {
		font-size: 0.74rem;
		font-weight: 700;
		text-transform: uppercase;
		letter-spacing: 0.04em;
		color: var(--muted);
		margin-bottom: 0.25rem;
	}
	.sub-choice {
		margin: 0.35rem 0 0 1.2rem;
		padding-left: 0.6rem;
		border-left: 2px solid var(--border);
	}
	.sub-choice .opts {
		margin-bottom: 0.2rem;
	}
	.opts {
		display: flex;
		flex-wrap: wrap;
		gap: 0.3rem;
		margin-bottom: 0.4rem;
	}
	.ing {
		display: flex;
		gap: 0.6rem;
		align-items: baseline;
	}
	.qty {
		flex: none;
		width: 6.6rem;
		font-weight: 700;
		font-variant-numeric: tabular-nums;
	}
	.name {
		flex: 1;
	}
	.hint {
		display: block;
		font-size: 0.8rem;
		color: var(--muted);
	}
	.name .chip {
		margin-left: 0.3rem;
		font-size: 0.68rem;
	}
	.chip.disliked {
		text-decoration: line-through;
	}
	.more {
		margin-top: 1.5rem;
	}
	@media (min-width: 900px) {
		.cols {
			display: grid;
			grid-template-columns: 1.1fr 1fr;
			gap: 1.5rem;
			align-items: start;
		}
		.actions {
			display: flex;
		}
	}
</style>
