<script lang="ts">
	import type { RecipeSummary } from '#lib/analysis';
	import { DIETS } from '#lib/constants';
	import { formatMinutes, formatNumber } from '#lib/text';

	let {
		r,
		href = `/recettes/${r.id}`,
		compact = false
	}: { r: RecipeSummary & { disliked?: string[]; dislikedAvoidable?: boolean }; href?: string; compact?: boolean } = $props();
	const dietLabel = (d: string) => DIETS.find((x) => x.value === d)?.short ?? d;
</script>

<a class="card rc" class:with-photo={!!r.photo} {href}>
	{#if r.photo}<img class="thumb" src="/{r.photo}" alt="" loading="lazy" />{/if}
	<div class="top">
		<h3>{r.name}</h3>
		{#if r.favorite}<span class="fav" title="Favori">★</span>{/if}
	</div>
	<div class="meta">
		<span title="Temps actif (préparation, sans le temps de four/mijotage)">⏱ {formatMinutes(r.totalActiveMinutes)} actif</span>
		{#if r.passiveMinutes}<span class="muted" title="Temps passif">+ {formatMinutes(r.passiveMinutes)}</span>{/if}
		<span>· {r.ingredientCount} ingr.</span>
		{#if r.kcal}<span>· {formatNumber(r.kcal, { decimals: 0 })} kcal</span>{/if}
	</div>
	{#if !compact}
		<div class="chips">
			<span class="chip" title="Facilité (temps actif)"><span class="stars">{'●'.repeat(r.easiness)}{'○'.repeat(5 - r.easiness)}</span></span>
			<span class="chip {r.diet === 'meat' ? 'orange' : r.diet === 'fish' ? 'blue' : 'green'}">{dietLabel(r.diet)}</span>
			{#if r.minDiet !== r.diet}<span class="chip green">ou {dietLabel(r.minDiet).toLowerCase()}</span>{/if}
			{#if r.dynamicTags.includes('de saison')}<span class="chip green">🌱 de saison</span>{/if}
			{#if r.offSeason.length}<span class="chip warn" title={r.offSeason.join(', ')}>hors saison : {r.offSeason.slice(0, 2).join(', ')}{r.offSeason.length > 2 ? '…' : ''}</span>{/if}
			{#if r.freezerDays}<span class="chip blue">❄ congelable</span>{/if}
			{#if r.disliked?.length}<span class="chip {r.dislikedAvoidable ? '' : 'warn'}" title="Ingrédients que vous n’aimez pas">👎 {r.dislikedAvoidable ? 'sans ' : ''}{r.disliked.join(', ')}{r.dislikedAvoidable ? ' possible' : ''}</span>{/if}
			{#if r.kind !== 'plat'}<span class="chip">{r.kind}</span>{/if}
		</div>
	{/if}
</a>

<style>
	.rc {
		display: flex;
		flex-direction: column;
		gap: 0.35rem;
		color: var(--text);
		padding: 0.85rem 0.95rem;
	}
	.rc.with-photo {
		display: grid;
		grid-template-columns: 4.6rem 1fr;
		column-gap: 0.8rem;
		align-content: start;
	}
	.rc.with-photo > :not(.thumb) {
		grid-column: 2;
	}
	.thumb {
		grid-column: 1;
		grid-row: 1 / span 3;
		width: 4.6rem;
		height: 4.6rem;
		object-fit: cover;
		border-radius: var(--radius-sm);
		background: var(--surface-2);
	}
	.rc:active {
		background: var(--surface-2);
	}
	.top {
		display: flex;
		justify-content: space-between;
		gap: 0.5rem;
	}
	h3 {
		margin: 0;
		font-size: 1.02rem;
	}
	.fav {
		color: var(--accent);
	}
	.meta {
		display: flex;
		flex-wrap: wrap;
		gap: 0.3rem;
		font-size: 0.85rem;
		color: var(--muted);
	}
	.meta span:first-child {
		color: var(--text);
		font-weight: 600;
	}
	.stars {
		font-size: 0.6rem;
		letter-spacing: 1px;
	}
</style>
