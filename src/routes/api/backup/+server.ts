import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR, getDb } from '#lib/server/db';
import { endpoint } from '#lib/server/http';

/** Consistent copy of the whole database (plan, stock, shopping list included), safe while the app runs. */
export const GET = endpoint(async () => {
	const tmp = path.join(DATA_DIR, `backup-${process.pid}-${Date.now()}.db`);
	try {
		await getDb().backup(tmp);
		const bytes = fs.readFileSync(tmp);
		const stamp = new Date().toISOString().slice(0, 10);
		return new Response(bytes, {
			headers: {
				'Content-Type': 'application/vnd.sqlite3',
				'Content-Disposition': `attachment; filename="meals-${stamp}.db"`,
				'Cache-Control': 'no-store'
			}
		});
	} finally {
		fs.rmSync(tmp, { force: true });
	}
});
