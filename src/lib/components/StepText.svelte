<script lang="ts">
	// A cooking step with the quantity of each ingredient it introduces ("Émincer les oignons [300 g]").
	import type { StepPart } from '#lib/cooking';

	let { parts }: { parts: StepPart[] } = $props();
</script>

<span>{#each parts as p}{p.text}{#if p.qty}<span class="qty" title={p.title}>{p.qty}</span>{/if}{/each}</span>

<style>
	.qty {
		display: inline-block;
		margin: 0 0.15em 0 0.3em;
		padding: 0 0.4em;
		border-radius: 6px;
		background: var(--primary-soft);
		color: var(--primary);
		font-weight: 700;
		font-size: 0.9em;
		white-space: nowrap;
		text-decoration: none;
	}
</style>
