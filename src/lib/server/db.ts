// SQLite connection, schema migrations and first-run data loading.
import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

export const DATA_DIR = path.resolve(process.env.DATA_DIR ?? 'data');
export const RESOURCES_DIR = path.resolve(process.env.RESOURCES_DIR ?? 'resources');

const MIGRATIONS: string[] = [
	`
	CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT);
	CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
	CREATE TABLE sessions (
		id TEXT PRIMARY KEY,
		created_at INTEGER NOT NULL,
		expires_at INTEGER NOT NULL,
		user_agent TEXT
	);
	CREATE TABLE ciqual (
		code INTEGER PRIMARY KEY,
		name TEXT NOT NULL,
		grp TEXT, ssgrp TEXT, sssgrp TEXT,
		nutrients TEXT NOT NULL
	);
	CREATE TABLE foods (
		id INTEGER PRIMARY KEY,
		name TEXT NOT NULL UNIQUE COLLATE NOCASE,
		aliases TEXT NOT NULL DEFAULT '[]',
		ciqual_code INTEGER,
		category TEXT NOT NULL DEFAULT 'autres',
		diet TEXT NOT NULL DEFAULT 'vegan',
		piece_name TEXT,
		piece_weight REAL,
		density REAL,
		sold_by TEXT NOT NULL DEFAULT 'weight',
		package_qty REAL,
		package_unit TEXT,
		shelf_days INTEGER,
		season TEXT,
		nutrition TEXT,
		needs_review INTEGER NOT NULL DEFAULT 0,
		created_at TEXT NOT NULL DEFAULT (datetime('now'))
	);
	CREATE TABLE recipes (
		id INTEGER PRIMARY KEY,
		name TEXT NOT NULL,
		description TEXT NOT NULL DEFAULT '',
		kind TEXT NOT NULL DEFAULT 'plat',
		servings REAL NOT NULL DEFAULT 4,
		active_minutes INTEGER NOT NULL DEFAULT 0,
		passive_minutes INTEGER NOT NULL DEFAULT 0,
		equipment TEXT NOT NULL DEFAULT '[]',
		tags TEXT NOT NULL DEFAULT '[]',
		ingredients TEXT NOT NULL DEFAULT '[]',
		steps TEXT NOT NULL DEFAULT '[]',
		notes TEXT NOT NULL DEFAULT '',
		source_url TEXT,
		fridge_days INTEGER,
		freezer_days INTEGER,
		favorite INTEGER NOT NULL DEFAULT 0,
		created_at TEXT NOT NULL DEFAULT (datetime('now')),
		updated_at TEXT NOT NULL DEFAULT (datetime('now'))
	);
	CREATE TABLE inventory (
		id INTEGER PRIMARY KEY,
		food_id INTEGER REFERENCES foods(id) ON DELETE CASCADE,
		recipe_id INTEGER REFERENCES recipes(id) ON DELETE CASCADE,
		quantity REAL NOT NULL,
		unit TEXT NOT NULL,
		expires_on TEXT,
		note TEXT,
		added_on TEXT NOT NULL
	);
	CREATE TABLE batches (
		id INTEGER PRIMARY KEY,
		recipe_id INTEGER NOT NULL REFERENCES recipes(id) ON DELETE CASCADE,
		variant TEXT NOT NULL DEFAULT '[]',
		portions REAL NOT NULL,
		cook_date TEXT NOT NULL,
		cooked INTEGER NOT NULL DEFAULT 0,
		note TEXT,
		created_at TEXT NOT NULL DEFAULT (datetime('now'))
	);
	CREATE TABLE meals (
		id INTEGER PRIMARY KEY,
		date TEXT NOT NULL,
		slot TEXT NOT NULL,
		batch_id INTEGER REFERENCES batches(id) ON DELETE CASCADE,
		people REAL NOT NULL,
		note TEXT
	);
	CREATE INDEX meals_date ON meals(date);
	CREATE TABLE shopping (
		id INTEGER PRIMARY KEY,
		food_id INTEGER REFERENCES foods(id) ON DELETE SET NULL,
		label TEXT NOT NULL,
		quantity REAL,
		unit TEXT,
		checked INTEGER NOT NULL DEFAULT 0,
		manual INTEGER NOT NULL DEFAULT 0,
		position INTEGER NOT NULL DEFAULT 0
	);
	`,
	// v2: an ingredient can be made at home from a recipe
	`ALTER TABLE foods ADD COLUMN recipe_id INTEGER REFERENCES recipes(id) ON DELETE SET NULL;`,
	// v3: generated shopping items are spread over shopping trips so fresh food is bought close to cooking
	`ALTER TABLE shopping ADD COLUMN buy_on TEXT;`,
	// v4: shopping items remember the dishes they are for; recipes can have a photo (path inside DATA_DIR)
	`ALTER TABLE shopping ADD COLUMN sources TEXT;
	 ALTER TABLE recipes ADD COLUMN photo TEXT;`
];

let db: Database.Database | null = null;

export function getDb(): Database.Database {
	if (db) return db;
	fs.mkdirSync(DATA_DIR, { recursive: true });
	const file = process.env.DATABASE_FILE ?? path.join(DATA_DIR, 'meals.db');
	db = new Database(file);
	db.pragma('journal_mode = WAL');
	db.pragma('foreign_keys = ON');
	db.pragma('busy_timeout = 5000');
	migrate(db);
	loadCiqual(db);
	return db;
}

/** For tests: use an in-memory database. */
export function useMemoryDb(): Database.Database {
	db = new Database(':memory:');
	db.pragma('foreign_keys = ON');
	migrate(db);
	loadCiqual(db);
	return db;
}

function migrate(d: Database.Database) {
	d.exec('CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT)');
	const row = d.prepare("SELECT value FROM meta WHERE key = 'schema_version'").get() as { value: string } | undefined;
	let version = row ? Number(row.value) : 0;
	if (version === 0) d.exec('DROP TABLE meta');
	while (version < MIGRATIONS.length) {
		d.transaction(() => {
			d.exec(MIGRATIONS[version]);
			version++;
			d.prepare("INSERT OR REPLACE INTO meta (key, value) VALUES ('schema_version', ?)").run(String(version));
		})();
	}
}

export function getMeta(key: string): string | null {
	const row = getDb().prepare('SELECT value FROM meta WHERE key = ?').get(key) as { value: string } | undefined;
	return row?.value ?? null;
}

export function setMeta(key: string, value: string) {
	getDb().prepare('INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)').run(key, value);
}

interface CiqualFile {
	version: string;
	nutrients: { key: string }[];
	foods: [number, string, string, string, string, (number | null)[]][];
}

/** Load (or reload, when the bundled file changed) the Ciqual table. */
function loadCiqual(d: Database.Database) {
	const file = path.join(RESOURCES_DIR, 'ciqual.json.gz');
	if (!fs.existsSync(file)) {
		console.warn(`[meals] ${file} introuvable : pas de données nutritionnelles Ciqual.`);
		return;
	}
	const stat = fs.statSync(file);
	const stamp = `${stat.size}`;
	const current = d.prepare("SELECT value FROM meta WHERE key = 'ciqual_stamp'").get() as { value: string } | undefined;
	if (current?.value === stamp) return;
	const data = JSON.parse(zlib.gunzipSync(fs.readFileSync(file)).toString('utf8')) as CiqualFile;
	const keys = data.nutrients.map((n) => n.key);
	d.transaction(() => {
		d.exec('DELETE FROM ciqual');
		const ins = d.prepare('INSERT INTO ciqual (code, name, grp, ssgrp, sssgrp, nutrients) VALUES (?, ?, ?, ?, ?, ?)');
		for (const [code, name, grp, ssgrp, sssgrp, values] of data.foods) {
			const obj: Record<string, number | null> = {};
			keys.forEach((k, i) => (obj[k] = values[i]));
			ins.run(code, name, grp, ssgrp, sssgrp, JSON.stringify(obj));
		}
		d.prepare("INSERT OR REPLACE INTO meta (key, value) VALUES ('ciqual_stamp', ?)").run(stamp);
		d.prepare("INSERT OR REPLACE INTO meta (key, value) VALUES ('ciqual_version', ?)").run(data.version);
	})();
	console.log(`[meals] Table Ciqual ${data.version} chargée (${data.foods.length} aliments).`);
}
