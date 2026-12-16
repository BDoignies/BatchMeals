import { endpoint, id } from '#lib/server/http';
import { getCiqual, guessFromCiqual } from '#lib/server/foods';

export const GET = endpoint(({ params }) => {
	const c = getCiqual(id(params, 'code'));
	if (!c) throw new Error('Aliment Ciqual introuvable');
	return { ...c, guess: guessFromCiqual(c.code) };
});
