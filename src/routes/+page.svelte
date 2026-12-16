<script lang="ts">
	import RecipeCard from '#lib/components/RecipeCard.svelte';
	import Icon from '#lib/components/Icon.svelte';
	import { MONTHS_LONG, SLOTS } from '#lib/constants';
	import { addDays, daysBetween, relativeDay, today } from '#lib/text';

	let { data } = $props();
	const days = [today(), addDays(today(), 1), addDays(today(), 2)];
	const hour = new Date().getHours();
	const hello = hour < 5 ? 'Bonne nuit' : hour < 18 ? 'Bonjour' : 'Bonsoir';
</script>

<svelte:head><title>Repas</title></svelte:head>

<div class="row between">
	<h1>{hello} 👋</h1>
	<a class="icon-btn" href="/reglages" aria-label="Réglages"><Icon name="gear" /></a>
</div>

<section>
	<div class="section-title"><h2>Au menu</h2><a href="/planning" class="small">Planning →</a></div>
	{#if data.meals.length}
		<div class="stack tight">
			{#each days as d}
				{@const ms = data.meals.filter((m) => m.date === d)}
				{#if ms.length}
					<div class="card tight">
						<div class="tiny muted day">{relativeDay(d)}</div>
						{#each ms as m}
							<div class="meal row">
								<span class="slot">{SLOTS.find((s) => s.value === m.slot)?.label}</span>
								{#if m.recipeId}
									<a href="/recettes/{m.recipeId}" class="grow">{m.recipeName}</a>
								{:else}
									<span class="grow">{m.note}</span>
								{/if}
								{#if m.batch && !m.batch.cooked && m.batch.cookDate === d}<span class="chip orange">à cuisiner</span>{/if}
								{#if m.batch && m.batch.cookDate !== d}<span class="chip">restes</span>{/if}
							</div>
						{/each}
					</div>
				{/if}
			{/each}
		</div>
	{:else}
		<div class="card empty-plan">
			<p>Rien de prévu pour les prochains jours.</p>
			<a class="btn primary" href="/planning/generer"><Icon name="sparkle" size={18} /> Générer un planning</a>
		</div>
	{/if}
</section>

{#if data.expiring.length}
	<section>
		<div class="section-title"><h2>À consommer vite</h2><a href="/stock" class="small">Stock →</a></div>
		<div class="card tight">
			<div class="chips">
				{#each data.expiring as e}
					{@const d = daysBetween(today(), e.expiresOn)}
					<span class="chip {d <= 0 ? 'red' : 'warn'}">{e.name} · {d < 0 ? 'périmé' : d === 0 ? "aujourd'hui" : `${d} j`}</span>
				{/each}
			</div>
			<a href="/stock" class="small">Que cuisiner avec ? →</a>
		</div>
	</section>
{/if}

<section>
	<div class="section-title"><h2>De saison en {MONTHS_LONG[data.month - 1]}</h2></div>
	{#if data.inSeason.length}
		<p class="small muted">{data.inSeason.join(', ')}</p>
	{/if}
	<div class="grid">
		{#each data.seasonal as r}<RecipeCard {r} compact />{/each}
	</div>
</section>

<section class="quick">
	<a class="card tight" href="/recettes/nouvelle">✏️ <span>Nouvelle recette</span></a>
	<a class="card tight" href="/import">📥 <span>Importer</span></a>
	<a class="card tight" href="/stock">📦 <span>Mon stock</span></a>
	<a class="card tight" href="/courses">🛒 <span>Courses</span></a>
</section>

{#if data.toReview}
	<p class="small"><a href="/ingredients?filtre=verifier">⚠ {data.toReview} ingrédient{data.toReview > 1 ? 's' : ''} à vérifier (créés à l’import)</a></p>
{/if}

<style>
	.day {
		text-transform: uppercase;
		font-weight: 700;
		letter-spacing: 0.04em;
		margin-bottom: 0.2rem;
	}
	.meal {
		padding: 0.25rem 0;
	}
	.slot {
		width: 2.8rem;
		font-size: 0.78rem;
		color: var(--muted);
		font-weight: 600;
	}
	.empty-plan {
		text-align: center;
	}
	.grid {
		display: grid;
		gap: 0.5rem;
	}
	@media (min-width: 700px) {
		.grid {
			grid-template-columns: 1fr 1fr;
		}
	}
	.quick {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: 0.5rem;
		margin: 1.4rem 0 1rem;
	}
	.quick a {
		color: var(--text);
		font-weight: 600;
		display: flex;
		gap: 0.5rem;
		align-items: center;
	}
</style>
