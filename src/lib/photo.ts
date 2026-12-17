// Browser side of recipe photos: shrink before upload (phone photos weigh several MB).

/** The picture as a JPEG at most `max` pixels wide or high (EXIF rotation applied). */
export async function shrinkImage(file: Blob, max = 1600, quality = 0.85): Promise<Blob> {
	let bmp: ImageBitmap;
	try {
		bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
	} catch {
		// format the browser can't draw (e.g. HEIC outside Safari): send as is, the server checks it
		return file;
	}
	const scale = Math.min(1, max / Math.max(bmp.width, bmp.height));
	const canvas = document.createElement('canvas');
	canvas.width = Math.round(bmp.width * scale);
	canvas.height = Math.round(bmp.height * scale);
	canvas.getContext('2d')!.drawImage(bmp, 0, 0, canvas.width, canvas.height);
	bmp.close();
	return new Promise((resolve) => canvas.toBlob((b) => resolve(b ?? file), 'image/jpeg', quality));
}

/** Upload a recipe photo; returns its path, or throws with the server's message. */
export async function uploadRecipePhoto(recipeId: number, file: Blob): Promise<string> {
	const body = await shrinkImage(file);
	const res = await fetch(`/api/recipes/${recipeId}/photo`, {
		method: 'POST',
		headers: { 'Content-Type': body.type || 'application/octet-stream', Accept: 'application/json' },
		body
	});
	const data = await res.json().catch(() => ({}));
	if (res.status === 401) window.location.href = '/login?next=' + encodeURIComponent(location.pathname);
	if (!res.ok) throw new Error(data?.message ?? `Erreur ${res.status}`);
	return data.photo;
}
