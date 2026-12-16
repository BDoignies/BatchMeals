<script lang="ts">
	import { NUTRIENTS } from '#lib/constants';
	import type { NutritionResult } from '#lib/analysis';
	import { formatNumber } from '#lib/text';

	let { n, title = 'Valeurs nutritionnelles' }: { n: NutritionResult; title?: string } = $props();
	let showAll = $state(false);

	const main = ['energy_kcal', 'protein', 'carbs', 'fat', 'fiber', 'salt'];
	const fmt = (v: number | null | undefined, unit: string) => {
		if (v === null || v === undefined) return '–';
		const d = unit === 'kcal' ? 0 : v >= 100 ? 0 : v >= 10 ? 1 : v >= 1 ? 1 : 2;
		return `${formatNumber(v, { decimals: d })} ${unit}`;
	};
	const groups = $derived(
		[...new Set(NUTRIENTS.map((x) => x.group))].map((g) => ({ g, items: NUTRIENTS.filter((x) => x.group === g) }))
	);
	// share of energy from each macro, informative only
	const split = $derived.by(() => {
		const p = (n.perPortion.protein ?? 0) * 4;
		const c = (n.perPortion.carbs ?? 0) * 4;
		const f = (n.perPortion.fat ?? 0) * 9;
		const t = p + c + f;
		return t ? { p: (p / t) * 100, c: (c / t) * 100, f: (f / t) * 100 } : null;
	});
</script>

<div class="card nut">
	<div class="row between">
		<h2>{title}</h2>
		<span class="muted tiny">par portion · {formatNumber(n.portionGrams, { decimals: 0 })} g</span>
	</div>
	<div class="tiles">
		{#each main as key}
			{@const meta = NUTRIENTS.find((x) => x.key === key)!}
			<div class="tile" class:energy={key === 'energy_kcal'}>
				<div class="v">{fmt(n.perPortion[key], meta.unit)}</div>
				<div class="l">{meta.label}</div>
			</div>
		{/each}
	</div>
	{#if split}
		<div class="split" title="Répartition de l'énergie">
			<span style="width:{split.p}%" class="p"></span><span style="width:{split.c}%" class="c"></span><span style="width:{split.f}%" class="f"></span>
		</div>
		<div class="legend tiny muted">
			<span><i class="p"></i>Protéines {Math.round(split.p)} %</span>
			<span><i class="c"></i>Glucides {Math.round(split.c)} %</span>
			<span><i class="f"></i>Lipides {Math.round(split.f)} %</span>
		</div>
	{/if}
	{#if n.coverage < 0.97 || n.missing.length}
		<p class="tiny muted warn">
			Calculé sur {Math.round(n.coverage * 100)} % du poids des ingrédients{n.missing.length ? ` · sans données : ${n.missing.join(', ')}` : ''}.
		</p>
	{/if}
	<button class="btn small ghost" onclick={() => (showAll = !showAll)}>{showAll ? 'Masquer le détail' : 'Vitamines, minéraux et détail'}</button>
	{#if showAll}
		{#each groups as { g, items }}
			<h3 class="grp">{g}</h3>
			<table class="simple">
				<tbody>
					{#each items as it}
						<tr><td>{it.label}</td><td class="num">{fmt(n.perPortion[it.key], it.unit)}</td></tr>
					{/each}
				</tbody>
			</table>
		{/each}
		<p class="tiny muted">Source : table Ciqual (ANSES), valeurs pour les ingrédients crus.</p>
	{/if}
</div>

<style>
	.nut h2 {
		margin: 0;
	}
	.tiles {
		display: grid;
		grid-template-columns: repeat(3, 1fr);
		gap: 0.45rem;
		margin: 0.7rem 0;
	}
	.tile {
		background: var(--surface-2);
		border-radius: 10px;
		padding: 0.5rem 0.55rem;
	}
	.tile.energy {
		background: var(--primary-soft);
	}
	.v {
		font-weight: 700;
		font-size: 1.02rem;
		font-variant-numeric: tabular-nums;
	}
	.l {
		font-size: 0.74rem;
		color: var(--muted);
	}
	.split {
		display: flex;
		height: 8px;
		border-radius: 4px;
		overflow: hidden;
		background: var(--surface-2);
	}
	.p {
		background: #4f8fd1;
	}
	.c {
		background: #e2a43a;
	}
	.f {
		background: #c8662b;
	}
	.legend {
		display: flex;
		gap: 0.8rem;
		margin: 0.35rem 0 0.4rem;
	}
	.legend i {
		display: inline-block;
		width: 8px;
		height: 8px;
		border-radius: 2px;
		margin-right: 4px;
	}
	.grp {
		margin: 0.9rem 0 0.2rem;
		font-size: 0.9rem;
		color: var(--muted);
	}
	.warn {
		margin: 0.2rem 0;
	}
</style>
