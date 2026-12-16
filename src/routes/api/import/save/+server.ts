import { endpoint } from '#lib/server/http';
import { saveRecipes } from '#lib/server/importer';
import type { RecipeDraft } from '#lib/textformat';

export const POST = endpoint(async ({ request }) => {
	const { recipes, createFoods, foods } = await request.json();
	if (!Array.isArray(recipes) || !recipes.length) throw new Error('Aucune recette à enregistrer');
	// accept both drafts and the { recipe, warnings } entries returned by /api/import/parse
	const drafts = recipes.map((r: { recipe?: RecipeDraft } & Partial<RecipeDraft>) => (r.recipe ?? r) as RecipeDraft);
	for (const d of drafts) {
		if (!d || typeof d.name !== 'string' || !d.name.trim()) throw new Error('Recette sans nom');
		if (!Array.isArray(d.ingredients)) d.ingredients = [];
		if (!Array.isArray(d.steps)) d.steps = [];
	}
	return saveRecipes(drafts, createFoods !== false, Array.isArray(foods) ? foods : []);
});
