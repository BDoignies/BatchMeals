import { useMemoryDb } from '../src/lib/server/db';
import { seedIfNeeded } from '../src/lib/server/seed';
import { invalidate } from '../src/lib/server/cache';

export function freshDb() {
	useMemoryDb();
	invalidate();
	seedIfNeeded(true);
	invalidate();
}
