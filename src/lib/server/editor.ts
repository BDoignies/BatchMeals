import { getContext } from './cache';

/** Light lists for the recipe editor's pickers. */
export function editorLists() {
	const ctx = getContext();
	return {
		foods: [...ctx.foods.values()].map((f) => ({
			id: f.id,
			name: f.name,
			aliases: f.aliases,
			pieceName: f.pieceName,
			pieceWeight: f.pieceWeight,
			density: f.density,
			packageQty: f.packageQty,
			packageUnit: f.packageUnit
		})),
		recipes: [...ctx.recipes.values()].map((r) => ({ id: r.id, name: r.name }))
	};
}
