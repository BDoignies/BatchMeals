import { endpoint } from '#lib/server/http';
import { importCsv, importJson, importText, importUrl } from '#lib/server/importer';

/** Parse without saving: the client shows a preview and can edit before saving. */
export const POST = endpoint(async ({ request }) => {
	const { kind, content } = (await request.json()) as { kind: 'text' | 'json' | 'csv' | 'url'; content: string };
	if (!content?.trim()) throw new Error('Contenu vide');
	if (content.length > 5_000_000) throw new Error('Fichier trop volumineux');
	switch (kind) {
		case 'text':
			return { recipes: importText(content), foods: [] };
		case 'json':
			return importJson(content);
		case 'csv':
			return { recipes: importCsv(content), foods: [] };
		case 'url': {
			const urls = content.split(/\s+/).filter((u) => /^https?:\/\//i.test(u)).slice(0, 30);
			if (!urls.length) throw new Error('Aucun lien valide');
			const recipes = [];
			const errors: string[] = [];
			for (const u of urls) {
				try {
					recipes.push(await importUrl(u));
				} catch (e) {
					errors.push(`${u} : ${(e as Error).message}`);
				}
			}
			return { recipes, foods: [], errors };
		}
		default:
			throw new Error('Type d’import inconnu');
	}
});
