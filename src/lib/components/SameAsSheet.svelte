<script lang="ts">
	// "C'est en fait…": merge a food into another one, or make a raw recipe name another name of a food.
	import Sheet from './Sheet.svelte';
	import ItemPicker from './ItemPicker.svelte';
	import { api, act } from '#lib/client';
	import { toast } from '#lib/toast.svelte';
	import type { PickItem } from '#lib/types';

	export type SameAsTarget = { kind: 'food'; id: number; name: string } | { kind: 'name'; name: string; count: number };

	let {
		open = $bindable(false),
		target,
		foods,
		ondone
	}: {
		open?: boolean;
		target: SameAsTarget | null;
		/** Foods to choose from. */
		foods: PickItem[];
		/** Called with the chosen food once done. */
		ondone?: (into: PickItem) => void;
	} = $props();

	let chosen = $state<PickItem | null>(null);
	let busy = $state(false);
	$effect(() => {
		if (open) chosen = null;
	});
	const choices = $derived(target?.kind === 'food' ? foods.filter((f) => f.id !== target.id) : foods);

	async function confirm() {
		if (!target || !chosen) return;
		busy = true;
		try {
			if (target.kind === 'food') {
				const res = await act(() => api<{ recipes: number; linked: number }>('POST', `/api/foods/${target.id}/merge`, { into: chosen!.id }));
				if (!res) return;
				toast(`« ${target.name} » fusionné dans « ${chosen.name} »${res.recipes ? ` (${res.recipes} recette${res.recipes > 1 ? 's' : ''})` : ''}`);
			} else {
				const res = await act(() => api<{ linked: number }>('POST', `/api/foods/${chosen!.id}/alias`, { name: target.name }));
				if (!res) return;
				toast(`« ${target.name} » est maintenant un autre nom de « ${chosen.name} » (${res.linked} ligne${res.linked > 1 ? 's' : ''} reliée${res.linked > 1 ? 's' : ''})`);
			}
			open = false;
			ondone?.(chosen);
		} finally {
			busy = false;
		}
	}
</script>

<Sheet bind:open tall title="C’est en fait…">
	{#if target}
		<div class="stack">
			<p class="small">
				« <b>{target.name}</b> » est le même ingrédient que :
			</p>
			<ItemPicker items={choices} placeholder="Rechercher l’ingrédient…" allowCreate={false} inline autofocus onpick={(it) => (chosen = it)} />
			{#if chosen}
				<p class="small">
					{#if target.kind === 'food'}
						Les recettes, le stock et la liste de courses utiliseront « <b>{chosen.name}</b> » ; « {target.name} » devient un autre nom de « {chosen.name} » (les prochains imports le reconnaîtront), puis il est supprimé. Les quantités sont gardées : la densité, le poids à la pièce et la nutrition de « {chosen.name} » s’appliquent.
					{:else}
						« {target.name} » devient un autre nom de « <b>{chosen.name}</b> » : les {target.count} ligne{target.count > 1 ? 's' : ''} de recette qui l’utilisent sont reliées, et les prochains imports le reconnaîtront.
					{/if}
				</p>
			{/if}
		</div>
	{/if}
	{#snippet footer()}
		<button class="btn" onclick={() => (open = false)}>Annuler</button>
		<button class="btn primary" disabled={!chosen || busy} onclick={confirm}>{target?.kind === 'food' ? 'Fusionner' : 'Relier'}</button>
	{/snippet}
</Sheet>
