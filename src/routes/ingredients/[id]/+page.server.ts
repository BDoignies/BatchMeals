import { error } from '@sveltejs/kit';
import { getFood } from '#lib/server/foods';
import { getContext } from '#lib/server/cache';
import { allRecipes, recipesUsingFood } from '#lib/server/recipes';
import { getSettings } from '#lib/server/settings';

export function load({ params }) {
	const food = getFood(Number(params.id));
	if (!food) error(404, 'Ingrédient introuvable');
	return {
		food,
		usedIn: recipesUsingFood(food.id).map((r) => ({ id: r.id, name: r.name })),
		recipes: allRecipes()
			.map((r) => ({ id: r.id, name: r.name, kind: r.kind }))
			.sort((a, b) => (a.kind === 'composant' ? 0 : 1) - (b.kind === 'composant' ? 0 : 1) || a.name.localeCompare(b.name)),
		foods: [...getContext().foods.values()]
			.map((f) => ({ type: 'food' as const, id: f.id, name: f.name, aliases: f.aliases }))
			.sort((a, b) => a.name.localeCompare(b.name)),
		disliked: getSettings().dislikedFoods.includes(food.id)
	};
}
