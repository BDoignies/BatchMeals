// Photo files, kept in DATA_DIR/photos. The database stores their path relative to DATA_DIR
// ("photos/r12-1a2b3c4d.jpg"); the app serves them at "/" + that path.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR } from './db';

export const PHOTO_DIR = 'photos';
export const MAX_PHOTO_BYTES = 10 * 1024 * 1024;
const FILE_NAME = /^[a-z]\d+-[0-9a-f]{8,32}\.(jpg|png|webp)$/;
export const PHOTO_TYPES: Record<string, string> = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };

/** Image type from the file's first bytes (the declared type is not trusted). */
export function sniffImage(b: Uint8Array): 'jpg' | 'png' | 'webp' | null {
	if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpg';
	if (b.length > 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'png';
	if (b.length > 12 && String.fromCharCode(...b.subarray(0, 4)) === 'RIFF' && String.fromCharCode(...b.subarray(8, 12)) === 'WEBP') return 'webp';
	return null;
}

/** Write an image under a new random name (so browsers can cache it forever); returns its relative path. */
export function writePhotoFile(prefix: string, bytes: Uint8Array): string {
	if (!bytes.length) throw new Error('Image vide');
	if (bytes.length > MAX_PHOTO_BYTES) throw new Error('Image trop lourde (10 Mo maximum)');
	const ext = sniffImage(bytes);
	if (!ext) throw new Error('Format d’image non pris en charge (JPEG, PNG ou WebP)');
	const dir = path.join(DATA_DIR, PHOTO_DIR);
	fs.mkdirSync(dir, { recursive: true });
	const name = `${prefix}-${crypto.randomBytes(6).toString('hex')}.${ext}`;
	const tmp = path.join(dir, `.${name}.tmp`);
	fs.writeFileSync(tmp, bytes);
	fs.renameSync(tmp, path.join(dir, name));
	return `${PHOTO_DIR}/${name}`;
}

/** Absolute path of a stored photo from its file name, or null if the name is not one of ours. */
export function photoPath(fileName: string): string | null {
	if (!FILE_NAME.test(fileName)) return null;
	return path.join(DATA_DIR, PHOTO_DIR, fileName);
}

export function removePhotoFile(rel: string) {
	const file = photoPath(path.basename(rel));
	if (file) fs.rmSync(file, { force: true });
}
