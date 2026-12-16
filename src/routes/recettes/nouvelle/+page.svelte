<script lang="ts">
	import RecipeEditor from '#lib/components/RecipeEditor.svelte';
	import { emptyRecipe } from '#lib/textformat';

	let { data } = $props();
	const initial = { ...emptyRecipe(), ingredients: [{ label: null, optional: false, options: [{ foodId: null, recipeId: null, name: '', quantity: null, unit: 'g' as const, note: null }] }] };
</script>

<svelte:head><title>Nouvelle recette · Repas</title></svelte:head>
<a href="/recettes" class="muted small">← Recettes</a>
<h1>Nouvelle recette</h1>
<RecipeEditor {initial} foods={data.foods} recipes={data.recipes} />
