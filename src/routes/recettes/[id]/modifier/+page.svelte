<script lang="ts">
	import RecipeEditor from '#lib/components/RecipeEditor.svelte';

	let { data } = $props();
	const { id, favorite, createdAt, updatedAt, ...initial } = data.recipe;
</script>

<svelte:head><title>Modifier · {data.recipe.name}</title></svelte:head>
<a href="/recettes/{data.recipe.id}" class="muted small">← {data.recipe.name}</a>
<h1>Modifier la recette</h1>
<RecipeEditor {initial} recipeId={id} foods={data.foods} recipes={data.recipes} />
