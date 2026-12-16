// Text, number and date helpers (French locale).

const STOPWORDS = new Set([
	'de', 'd', 'du', 'des', 'la', 'le', 'les', 'l', 'a', 'au', 'aux', 'en', 'et', 'ou', 'un', 'une', 'pour', 'avec', 'sur'
]);

export function stripAccents(s: string): string {
	return s.normalize('NFD').replace(/[̀-ͯ]/g, '');
}

export function normalize(s: string): string {
	return stripAccents(s.toLowerCase())
		.replace(/œ/g, 'oe')
		.replace(/æ/g, 'ae')
		.replace(/[’'`´]/g, ' ')
		.replace(/[^a-z0-9%]+/g, ' ')
		.trim();
}

/** Crude singular form, applied symmetrically on both sides of a comparison. */
export function singular(word: string): string {
	if (word.length > 3 && word.endsWith('aux')) return word.slice(0, -1);
	if (word.length > 3 && (word.endsWith('s') || word.endsWith('x'))) return word.slice(0, -1);
	return word;
}

/** Normalised, singularised tokens without stopwords. */
export function tokens(s: string): string[] {
	return normalize(s)
		.split(' ')
		.filter((t) => t && !STOPWORDS.has(t))
		.map(singular);
}

export function capitalize(s: string): string {
	return s ? s.charAt(0).toUpperCase() + s.slice(1) : s;
}

const KEEP_WORDS = new Set(['de', 'd', 'du', 'des', 'à', 'au', 'aux', 'en']);

/** Pluralise a French noun phrase: "carotte moyenne" -> "carottes moyennes", "gousse d'ail" -> "gousses d'ail". */
export function pluralize(phrase: string, n: number): string {
	if (n <= 1 || n === 0) return phrase;
	const words = phrase.split(' ');
	const out: string[] = [];
	let stop = false;
	for (const w of words) {
		if (stop || KEEP_WORDS.has(w.toLowerCase()) || w.includes("'")) {
			stop = true;
			out.push(w);
			continue;
		}
		if (/[sxz]$/i.test(w)) out.push(w);
		else if (/(eau|au|eu)$/i.test(w)) out.push(w + 'x');
		else if (/al$/i.test(w)) out.push(w.slice(0, -2) + 'aux');
		else out.push(w + 's');
	}
	return out.join(' ');
}

const FRACTIONS: [number, string][] = [
	[0.25, '¼'],
	[0.5, '½'],
	[0.75, '¾'],
	[1 / 3, '⅓'],
	[2 / 3, '⅔']
];

/** French number formatting. With `fractions`, 1.5 -> "1 ½". */
export function formatNumber(n: number, opts: { fractions?: boolean; decimals?: number } = {}): string {
	if (!Number.isFinite(n)) return '';
	if (opts.fractions) {
		const whole = Math.floor(n + 1e-9);
		const frac = n - whole;
		if (frac < 0.05) return String(whole);
		if (frac > 0.95) return String(whole + 1);
		for (const [v, sym] of FRACTIONS) {
			if (Math.abs(frac - v) < 0.04) return whole ? `${whole} ${sym}` : sym;
		}
	}
	const d = opts.decimals ?? (Math.abs(n) >= 10 ? 0 : 1);
	const r = Math.round(n * 10 ** d) / 10 ** d;
	return r.toLocaleString('fr-FR', { maximumFractionDigits: d });
}

export function formatMinutes(min: number | null | undefined): string {
	if (!min) return '0 min';
	const m = Math.round(min);
	if (m < 60) return `${m} min`;
	const h = Math.floor(m / 60);
	const rest = m % 60;
	return rest ? `${h} h ${String(rest).padStart(2, '0')}` : `${h} h`;
}

/** Parse "1 h 30", "1h30", "45 min", "PT1H30M", "90" into minutes. */
export function parseDuration(s: string | null | undefined): number {
	if (!s) return 0;
	const str = String(s).trim();
	const iso = /^P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/i.exec(str);
	if (iso) return (+(iso[1] ?? 0)) * 1440 + (+(iso[2] ?? 0)) * 60 + +(iso[3] ?? 0);
	let total = 0;
	let matched = false;
	const h = /(\d+(?:[.,]\d+)?)\s*(?:h|heures?)\s*(\d+)?/i.exec(str);
	if (h) {
		total += parseFloat(h[1].replace(',', '.')) * 60 + (h[2] ? +h[2] : 0);
		matched = true;
	}
	const m = /(\d+)\s*(?:min|mn|minutes?)/i.exec(str);
	if (m && !(h && h[2])) {
		total += +m[1];
		matched = true;
	}
	if (!matched && /^\d+$/.test(str)) total = +str;
	return Math.round(total);
}

// --- Dates (local, ISO "YYYY-MM-DD") ---

export function toISODate(d: Date): string {
	const y = d.getFullYear();
	const m = String(d.getMonth() + 1).padStart(2, '0');
	const day = String(d.getDate()).padStart(2, '0');
	return `${y}-${m}-${day}`;
}

export function today(): string {
	return toISODate(new Date());
}

export function parseISODate(s: string): Date {
	const [y, m, d] = s.split('-').map(Number);
	return new Date(y, m - 1, d, 12);
}

export function addDays(iso: string, n: number): string {
	const d = parseISODate(iso);
	d.setDate(d.getDate() + n);
	return toISODate(d);
}

export function daysBetween(a: string, b: string): number {
	return Math.round((parseISODate(b).getTime() - parseISODate(a).getTime()) / 86400000);
}

export function monthOf(iso: string): number {
	return parseISODate(iso).getMonth() + 1;
}

const WEEKDAYS = ['dim.', 'lun.', 'mar.', 'mer.', 'jeu.', 'ven.', 'sam.'];
const WEEKDAYS_LONG = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
export const MONTHS_SHORT_FR = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
const MONTHS_SHORT = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];

export function formatDate(iso: string, style: 'short' | 'long' = 'short'): string {
	const d = parseISODate(iso);
	if (style === 'long') return `${WEEKDAYS_LONG[d.getDay()]} ${d.getDate()} ${MONTHS_SHORT[d.getMonth()]}`;
	return `${WEEKDAYS[d.getDay()]} ${d.getDate()} ${MONTHS_SHORT[d.getMonth()]}`;
}

export function relativeDay(iso: string): string {
	const diff = daysBetween(today(), iso);
	if (diff === 0) return "Aujourd'hui";
	if (diff === 1) return 'Demain';
	if (diff === -1) return 'Hier';
	return formatDate(iso, 'long');
}

/** Small seeded PRNG (mulberry32). */
export function rng(seed: number): () => number {
	let a = seed >>> 0;
	return () => {
		a = (a + 0x6d2b79f5) >>> 0;
		let t = a;
		t = Math.imul(t ^ (t >>> 15), t | 1);
		t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}
