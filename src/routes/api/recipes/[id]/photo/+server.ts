import { endpoint, id } from '#lib/server/http';
import { MAX_PHOTO_BYTES } from '#lib/server/photos';
import { removeRecipePhoto, setRecipePhoto } from '#lib/server/recipes';

/** Body: the image itself (JPEG, PNG or WebP). */
export const POST = endpoint(async ({ request, params }) => {
	if (Number(request.headers.get('content-length') ?? 0) > MAX_PHOTO_BYTES) throw new Error('Image trop lourde (10 Mo maximum)');
	const bytes = new Uint8Array(await request.arrayBuffer());
	return { photo: setRecipePhoto(id(params), bytes) };
});

export const DELETE = endpoint(({ params }) => removeRecipePhoto(id(params)));
