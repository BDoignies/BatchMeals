import { error } from '@sveltejs/kit';
import { editorLists } from '#lib/server/editor';
import { getRecipe } from '#lib/server/recipes';

export function load({ params }) {
	const recipe = getRecipe(Number(params.id));
	if (!recipe) error(404, 'Recette introuvable');
	return { recipe, ...editorLists() };
}
