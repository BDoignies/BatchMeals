import fs from 'node:fs';
import { error } from '@sveltejs/kit';
import { PHOTO_TYPES, photoPath } from '#lib/server/photos';

/** Recipe photos (behind the login like every page). Names change with each new photo: cached for good. */
export function GET({ params }) {
	const file = photoPath(params.file);
	if (!file || !fs.existsSync(file)) error(404, 'Photo introuvable');
	const ext = params.file.split('.').pop()!;
	return new Response(fs.readFileSync(file), {
		headers: { 'Content-Type': PHOTO_TYPES[ext], 'Cache-Control': 'private, max-age=31536000, immutable' }
	});
}
