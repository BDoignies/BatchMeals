<script lang="ts">
	import { goto, invalidateAll } from '$app/navigation';
	import { addDays, formatDate, formatMinutes, formatNumber, relativeDay, today, normalize } from '#lib/text';
	import { SLOTS } from '#lib/constants';
	import { api, act } from '#lib/client';
	import { toast } from '#lib/toast.svelte';
	import Sheet from '#lib/components/Sheet.svelte';
	import Icon from '#lib/components/Icon.svelte';
	import type { Slot } from '#lib/types';
	import { formatMass } from '#lib/units';

	let { data } = $props();
	type MealV = (typeof data.meals)[number];

	const days = $derived(Array.from({ length: 7 }, (_, i) => addDays(data.from, i)));
	const slotLabel = (s: string) => SLOTS.find((x) => x.value === s)?.label ?? s;
	const enabledSlots = $derived(SLOTS.filter((s) => data.settings.slots[s.value]).map((s) => s.value));
	const slotsShown = $derived(enabledSlots.length ? enabledSlots : (['lunch', 'dinner'] as Slot[]));
	function mealsAt(date: string, slot: Slot) {
		return data.meals.filter((m) => m.date === date && m.slot === slot);
	}
	const sessionDates = $derived(new Set(data.sessions.map((x) => x.date)));
	const week = $derived.by(() => {
		const planned = data.meals.filter((m) => m.batch);
		const cookDays = new Set(planned.filter((m) => m.batch!.cookDate >= data.from && m.batch!.cookDate <= data.to).map((m) => m.batch!.cookDate));
		const withKcal = planned.filter((m) => m.kcal !== null);
		const batchIds = new Set(planned.map((m) => m.batch!.id));
		let active = 0;
		const seen = new Set<number>();
		for (const m of planned)
			if (!seen.has(m.batch!.id) && m.batch!.cookDate >= data.from && m.batch!.cookDate <= data.to) {
				seen.add(m.batch!.id);
				active += m.batch!.activeMinutes;
			}
		return {
			meals: data.meals.length,
			free: days.length * slotsShown.length - data.meals.length,
			recipes: batchIds.size,
			cookDays: cookDays.size,
			active,
			kcal: withKcal.length ? withKcal.reduce((s, m) => s + (m.kcal ?? 0), 0) / withKcal.length : null,
			offSeason: planned.some((m) => m.offSeason.length)
		};
	});
	function dayTotals(date: string) {
		const ms = data.meals.filter((m) => m.date === date && m.kcal !== null);
		if (!ms.length) return null;
		return { kcal: ms.reduce((s, m) => s + (m.kcal ?? 0), 0), protein: ms.reduce((s, m) => s + (m.protein ?? 0), 0), n: ms.length };
	}

	// ----- selected meal -----
	let sel = $state<MealV | null>(null);
	let selOpen = $state(false);
	let moveDate = $state('');
	let moveSlot = $state<Slot>('dinner');
	let people = $state(2);
	function openMeal(m: MealV) {
		sel = m;
		moveDate = m.date;
		moveSlot = m.slot;
		people = m.people;
		selOpen = true;
	}
	async function saveMeal() {
		if (!sel) return;
		await act(() => api('PATCH', `/api/plan/meal/${sel!.id}`, { date: moveDate, slot: moveSlot, people }));
		selOpen = false;
		invalidateAll();
	}
	async function deleteMeal() {
		if (!sel) return;
		await act(() => api('DELETE', `/api/plan/meal/${sel!.id}`), 'Repas retiré');
		selOpen = false;
		invalidateAll();
	}
	async function setCooked(batchId: number, cooked: boolean, deduct: boolean) {
		await act(() => api('PATCH', `/api/plan/batch/${batchId}`, { cooked, deduct }), cooked ? 'Marqué comme cuisiné' : 'Marqué à cuisiner');
		selOpen = false;
		invalidateAll();
	}
	async function addFromBatch() {
		if (!sel?.batch) return;
		const next = nextFree(sel.date, sel.slot);
		await act(() => api('PATCH', `/api/plan/batch/${sel!.batch!.id}`, { addMeal: { ...next, people: sel!.people } }), `Ajouté le ${formatDate(next.date)}`);
		selOpen = false;
		invalidateAll();
	}
	function nextFree(date: string, slot: Slot): { date: string; slot: Slot } {
		let d = date;
		let s: Slot = slot;
		for (let i = 0; i < 30; i++) {
			const idx = slotsShown.indexOf(s);
			if (idx < slotsShown.length - 1 && idx >= 0) s = slotsShown[idx + 1];
			else {
				d = addDays(d, 1);
				s = slotsShown[0];
			}
			if (!data.meals.some((m) => m.date === d && m.slot === s)) return { date: d, slot: s };
		}
		return { date: addDays(date, 1), slot };
	}

	// ----- add meal -----
	let addOpen = $state(false);
	let addDate = $state(today());
	let addSlot = $state<Slot>('dinner');
	let addPeople = $state(2);
	let addMeals = $state(1);
	let search = $state('');
	let note = $state('');
	function openAdd(date: string, slot: Slot) {
		addDate = date;
		addSlot = slot;
		addPeople = data.settings.people;
		addMeals = 1;
		search = '';
		note = '';
		addOpen = true;
	}
	const found = $derived(
		data.recipes
			.filter((r) => !search || normalize(r.name).includes(normalize(search)))
			.sort((a, b) => (a.kind === 'plat' ? 0 : 1) - (b.kind === 'plat' ? 0 : 1) || a.name.localeCompare(b.name))
			.slice(0, 40)
	);
	function slotsFrom(date: string, slot: Slot, n: number) {
		const out = [{ date, slot, people: addPeople }];
		let cur = { date, slot };
		while (out.length < n) {
			cur = nextFree(cur.date, cur.slot);
			out.push({ ...cur, people: addPeople });
		}
		return out;
	}
	async function addRecipe(id: number) {
		const res = await act(() => api<{ merged: boolean }>('POST', '/api/plan/batch', { recipeId: id, meals: slotsFrom(addDate, addSlot, addMeals) }));
		if (res) toast(res.merged ? 'Ajouté au batch déjà prévu (cuisiné une seule fois)' : 'Ajouté');
		addOpen = false;
		invalidateAll();
	}
	async function addNote() {
		await act(() => api('POST', '/api/plan/note', { date: addDate, slot: addSlot, note: note || 'Repas libre', people: addPeople }));
		addOpen = false;
		invalidateAll();
	}
	async function addLeftover(l: (typeof data.leftovers)[number]) {
		await act(() =>
			api('POST', '/api/plan/accept', {
				batches: [{ recipeId: l.recipeId, variant: [], meals: [{ date: addDate, slot: addSlot, people: Math.min(addPeople, l.portions) }], fromLeftovers: true }]
			}), 'Restes planifiés'
		);
		addOpen = false;
		invalidateAll();
	}

	// cooked with stock deduction preview
	let cookOpen = $state(false);
	let cookBatch = $state<(typeof data.pending)[number] | null>(null);
	function askCooked(id: number) {
		cookBatch = data.pending.find((p) => p.id === id) ?? null;
		if (!cookBatch || !data.settings.useInventory || !cookBatch.deduction.length) return setCooked(id, true, false);
		cookOpen = true;
	}
</script>

<svelte:head><title>Planning · Repas</title></svelte:head>

<div class="row between">
	<h1>Planning</h1>
	<a class="btn primary small" href="/planning/generer"><Icon name="sparkle" size={18} /> Générer</a>
</div>

{#if data.sessions.length}
	<div class="section-title"><h2>Sessions de cuisine</h2><span class="tiny muted">à venir</span></div>
	<div class="sessions">
		{#each data.sessions as se}
			<a class="session card" class:late={se.date < today()} href="/planning/session/{se.date}">
				<div class="row between">
					<b class="sdate">{relativeDay(se.date)}</b>
					{#if se.isBatch}<span class="chip blue tiny">batch</span>{/if}
				</div>
				<ul>
					{#each se.batches as b}
						<li>{b.recipeName}{#if b.meals.length > 1} <span class="muted">× {b.meals.length} repas</span>{/if}</li>
					{/each}
					{#if se.subRecipes.length}<li class="muted small">+ {se.subRecipes.join(', ')} (maison)</li>{/if}
				</ul>
				<div class="tiny muted">{formatMinutes(se.activeMinutes)} actif · ≈ {formatMinutes(se.totalMinutes)} en tout</div>
				<span class="go">🍳 Cuisiner</span>
			</a>
		{/each}
	</div>
{/if}

<div class="weeknav row between">
	<a class="btn small" href="?du={addDays(data.from, -7)}" data-sveltekit-noscroll>←</a>
	<button class="btn small ghost" onclick={() => goto('/planning')}>Semaine du {formatDate(data.from)}</button>
	<a class="btn small" href="?du={addDays(data.from, 7)}" data-sveltekit-noscroll>→</a>
</div>

{#if week.meals}
	<p class="weeksum small muted">
		{week.meals} repas prévus{week.free > 0 ? ` (${week.free} libres)` : ''} · {week.recipes} recette{week.recipes > 1 ? 's' : ''}
		· {week.cookDays} jour{week.cookDays > 1 ? 's' : ''} de cuisine · {formatMinutes(week.active)} actives
		{#if week.kcal !== null}· ≈ {formatNumber(week.kcal, { decimals: 0 })} kcal/portion{/if}
		{#if week.offSeason}· <span class="warn-text">hors saison</span>{/if}
	</p>
{/if}

<div class="days">
	{#each days as d}
		{@const tot = dayTotals(d)}
		<section class="day card" class:today={d === today()} class:past={d < today()}>
			<header class="row between">
				<h2>{relativeDay(d)}{#if sessionDates.has(d)} <a class="chip orange tiny" href="/planning/session/{d}">🍳 session</a>{/if}</h2>
				{#if tot}<span class="tiny muted">≈ {formatNumber(tot.kcal, { decimals: 0 })} kcal · {formatNumber(tot.protein, { decimals: 0 })} g prot. /pers.</span>{/if}
			</header>
			{#each slotsShown as s}
				{@const ms = mealsAt(d, s)}
				<div class="slot">
					<span class="slot-label">{slotLabel(s)}</span>
					<div class="slot-body">
						{#each ms as m (m.id)}
							<button class="meal" class:cooked={m.batch?.cooked} onclick={() => openMeal(m)}>
								<span class="mname">{m.recipeName ?? m.note ?? 'Repas'}</span>
								<span class="mmeta">
									{#if m.variantLabel}<span>{m.variantLabel}</span>{/if}
									{#if m.batch && m.batch.mealsCount > 1}<span class="chip blue">batch {m.batch.mealsCount} repas</span>{/if}
									{#if m.batch && m.batch.cookDate === m.date && !m.batch.cooked && m.batch.mealsCount > 1}<span class="chip orange">à cuisiner</span>{/if}
									{#if m.batch && m.batch.cookDate !== m.date}<span class="chip">restes du {formatDate(m.batch.cookDate)}</span>{/if}
									{#if m.offSeason.length}<span class="chip warn" title={m.offSeason.join(', ')}>hors saison</span>{/if}
									{#if m.people !== data.settings.people}<span class="chip">{m.people} pers.</span>{/if}
								</span>
							</button>
						{/each}
						{#if !ms.length}
							<button class="add" onclick={() => openAdd(d, s)}>+</button>
						{/if}
					</div>
				</div>
			{/each}
		</section>
	{/each}
</div>


<Sheet bind:open={selOpen} title={sel?.recipeName ?? sel?.note ?? 'Repas'}>
	{#if sel}
		<div class="stack">
			{#if sel.batch}
				<div class="small">
					{#if sel.variantLabel}<div>Variante : <b>{sel.variantLabel}</b></div>{/if}
					<div>Préparation : {formatDate(sel.batch.cookDate)} · {formatNumber(sel.batch.portions)} portions pour {sel.batch.mealsCount} repas · {formatMinutes(sel.batch.activeMinutes)} actif</div>
					{#if sel.kcal}<div class="muted">≈ {formatNumber(sel.kcal, { decimals: 0 })} kcal et {formatNumber(sel.protein ?? 0, { decimals: 0 })} g de protéines par portion</div>{/if}
					{#if sel.offSeason.length}<div class="alert">Hors saison : {sel.offSeason.join(', ')}</div>{/if}
				</div>
				<div class="row wrap">
					<a class="btn small" href="/recettes/{sel.recipeId}">Voir la recette</a>
					{#if !sel.batch.cooked}<a class="btn small" href="/planning/session/{sel.batch.cookDate}">🍳 Session du {formatDate(sel.batch.cookDate)}</a>{/if}
					{#if sel.batch.cooked}
						<button class="btn small" onclick={() => setCooked(sel!.batch!.id, false, false)}>Marquer « à cuisiner »</button>
					{:else}
						<button class="btn small" onclick={() => { selOpen = false; askCooked(sel!.batch!.id); }}>✓ Cuisiné</button>
					{/if}
					<button class="btn small" onclick={addFromBatch}>+ Un repas de plus avec ce batch</button>
				</div>
			{/if}
			<div class="grid-3">
				<div class="field"><label for="md">Date</label><input id="md" type="date" bind:value={moveDate} /></div>
				<div class="field"><label for="ms">Moment</label><select id="ms" bind:value={moveSlot}>{#each SLOTS as s}<option value={s.value}>{s.label}</option>{/each}</select></div>
				<div class="field"><label for="mp">Personnes</label><input id="mp" type="number" min="1" bind:value={people} /></div>
			</div>
		</div>
	{/if}
	{#snippet footer()}
		<button class="btn danger" onclick={deleteMeal}>Retirer</button>
		<button class="btn primary" onclick={saveMeal}>Enregistrer</button>
	{/snippet}
</Sheet>

<Sheet bind:open={addOpen} title="{formatDate(addDate)} · {slotLabel(addSlot)}">
	<div class="stack">
		<div class="grid-2">
			<div class="field"><label for="ap">Personnes</label><input id="ap" type="number" min="1" bind:value={addPeople} /></div>
			<div class="field"><label for="am">Repas (batch)</label><input id="am" type="number" min="1" max="10" bind:value={addMeals} /></div>
		</div>
		{#if data.leftovers.length}
			<div>
				<h3>Restes en stock</h3>
				<div class="chips">
					{#each data.leftovers as l}
						<button class="chip orange" onclick={() => addLeftover(l)}>{l.name} ({formatNumber(l.portions)} p.)</button>
					{/each}
				</div>
			</div>
		{/if}
		<input type="search" placeholder="Chercher une recette…" bind:value={search} />
		<ul class="list pick">
			{#each found as r}
				<li><button onclick={() => addRecipe(r.id)}><span>{r.name}</span><span class="muted tiny">{formatMinutes(r.activeMinutes)}{r.kind !== 'plat' ? ' · ' + r.kind : ''}</span></button></li>
			{/each}
		</ul>
		<div class="row">
			<input type="text" placeholder="Ou un repas libre (restaurant, chez des amis…)" bind:value={note} />
			<button class="btn" onclick={addNote}>Ajouter</button>
		</div>
	</div>
</Sheet>

<Sheet bind:open={cookOpen} title="Cuisiné : {cookBatch?.recipeName ?? ''}">
	{#if cookBatch}
		<p class="small">Retirer du stock les ingrédients utilisés ?</p>
		<table class="simple">
			<tbody>
				{#each cookBatch.deduction as d}
					<tr><td>{d.name}</td><td class="num">{formatMass(d.fromStock)}</td></tr>
				{/each}
			</tbody>
		</table>
	{/if}
	{#snippet footer()}
		<button class="btn" onclick={() => { cookOpen = false; setCooked(cookBatch!.id, true, false); }}>Ne pas toucher au stock</button>
		<button class="btn primary" onclick={() => { cookOpen = false; setCooked(cookBatch!.id, true, true); }}>Retirer du stock</button>
	{/snippet}
</Sheet>

<style>
	.weeknav {
		margin: 0.5rem 0 0.4rem;
	}
	.weeksum {
		margin: 0 0 0.7rem;
	}
	.warn-text {
		color: var(--warn);
	}
	.sessions {
		display: flex;
		gap: 0.6rem;
		overflow-x: auto;
		scroll-snap-type: x mandatory;
		padding-bottom: 0.4rem;
		margin-bottom: 0.4rem;
	}
	.session {
		flex: 0 0 min(78%, 260px);
		scroll-snap-align: start;
		display: flex;
		flex-direction: column;
		gap: 0.3rem;
		color: var(--text);
		text-decoration: none;
		border-left: 4px solid var(--accent);
	}
	.session.late {
		border-left-color: var(--danger);
	}
	.session .sdate {
		text-transform: capitalize;
	}
	.session ul {
		margin: 0;
		padding-left: 1.1rem;
		font-size: 0.9rem;
	}
	.session .go {
		margin-top: auto;
		font-weight: 700;
		color: var(--primary);
		font-size: 0.88rem;
	}
	.days {
		display: grid;
		gap: 0.6rem;
	}
	@media (min-width: 1100px) {
		.days {
			grid-template-columns: 1fr 1fr;
		}
	}
	.day {
		padding: 0.7rem 0.8rem;
	}
	.day.today {
		border-color: var(--primary);
		box-shadow: 0 0 0 1px var(--primary);
	}
	.day.past {
		opacity: 0.7;
	}
	.day h2 {
		font-size: 1rem;
		margin: 0;
		text-transform: capitalize;
	}
	.slot {
		display: grid;
		grid-template-columns: 3.2rem 1fr;
		gap: 0.4rem;
		align-items: start;
		margin-top: 0.45rem;
	}
	.slot-label {
		font-size: 0.75rem;
		font-weight: 700;
		color: var(--muted);
		text-transform: uppercase;
		padding-top: 0.55rem;
	}
	.slot-body {
		display: flex;
		flex-direction: column;
		gap: 0.3rem;
	}
	.meal {
		all: unset;
		box-sizing: border-box;
		display: flex;
		flex-direction: column;
		gap: 0.15rem;
		padding: 0.5rem 0.65rem;
		border-radius: 10px;
		background: var(--primary-soft);
		cursor: pointer;
	}
	.meal.cooked {
		background: var(--surface-2);
	}
	.mname {
		font-weight: 600;
	}
	.mmeta {
		display: flex;
		flex-wrap: wrap;
		gap: 0.3rem;
		font-size: 0.78rem;
		color: var(--muted);
	}
	.add {
		all: unset;
		box-sizing: border-box;
		text-align: center;
		padding: 0.45rem;
		border: 1.5px dashed var(--border);
		border-radius: 10px;
		color: var(--muted);
		cursor: pointer;
		font-size: 1.1rem;
	}
	.pick {
		max-height: 40vh;
		overflow-y: auto;
	}
	.pick button {
		all: unset;
		box-sizing: border-box;
		display: flex;
		justify-content: space-between;
		width: 100%;
		cursor: pointer;
		padding: 0.15rem 0;
	}
</style>
