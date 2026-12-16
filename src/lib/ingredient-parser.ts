// Parses French free-form ingredient lines ("2 c. à soupe d'huile d'olive", "1/2 oignon émincé")
// and matches names against the food catalogue.
import type { Food, IngredientOption, Recipe, Unit } from './types';
import { normalize, stripAccents, tokens } from './text';

export interface ParsedQuantity {
	quantity: number | null;
	unit: Unit;
	/** Remaining text (the ingredient name, possibly with a note). */
	rest: string;
}

const UNICODE_FRACTIONS: Record<string, number> = { '½': 0.5, '¼': 0.25, '¾': 0.75, '⅓': 1 / 3, '⅔': 2 / 3, '⅛': 0.125 };

const WORD_NUMBERS: Record<string, number> = {
	un: 1, une: 1, deux: 2, trois: 3, quatre: 4, cinq: 5, six: 6, sept: 7, huit: 8, neuf: 9, dix: 10, douze: 12,
	demi: 0.5, 'une demi': 0.5, 'un demi': 0.5, 'un quart': 0.25, 'un quart de': 0.25
};

/** [pattern (on accent-free lowercase text), unit, factor] — longest first. */
const UNIT_PATTERNS: [RegExp, Unit, number][] = [
	[/^(?:(?:cuill?(?:eree?s?|eres?)|cuil|c)[\s.]*a[\s.]*(?:soupe|s)\.?|cas|cs|c\.s\.|tbsp|tablespoons?)(?=[\s,]|$)/, 'cs', 1],
	[/^(?:(?:cuill?(?:eree?s?|eres?)|cuil|c)[\s.]*a[\s.]*(?:cafe|the|c)\.?|cac|cc|c\.c\.|tsp|teaspoons?)(?=[\s,]|$)/, 'cc', 1],
	[/^(?:cuillerees?|cuilleres?)(?=\s|$)/, 'cs', 1],
	[/^(?:portions?|parts?)(?=\s|$)/, 'portion', 1],
	[/^(kilogrammes?|kilos?|kg)(?=\s|$|\.)/, 'kg', 1],
	[/^(grammes?|gr|g)(?=\s|$|\.)/, 'g', 1],
	[/^(millilitres?|ml)(?=\s|$|\.)/, 'ml', 1],
	[/^(centilitres?|cl)(?=\s|$|\.)/, 'cl', 1],
	[/^(decilitres?|dl)(?=\s|$|\.)/, 'ml', 100],
	[/^(litres?|l)(?=\s|$|\.)/, 'l', 1],
	[/^(pincees?|pinch(es)?)(?=\s|$)/, 'pincee', 1],
	[/^(traits?)(?=\s|$)/, 'cc', 1],
	[/^(verres?)(?=\s|$)/, 'ml', 200],
	[/^(tasses?|cups?|mugs?)(?=\s|$)/, 'ml', 250],
	[/^(bols?)(?=\s|$)/, 'ml', 350],
	[/^(poignees?)(?=\s|$)/, 'g', 30],
	[/^(noix)(?=\s+de\s+beurre)/, 'g', 15],
	[/^(noisettes?)(?=\s+de\s+beurre)/, 'g', 5],
	[/^(filets?)(?=\s+(d|de)\s*'?\s*(huile|vinaigre|citron|sauce))/, 'cs', 1],
	[/^(boites?|conserves?|sachets?|paquets?|briques?|pots?|barquettes?|bocal|bocaux|packs?|rouleaux?|bottes?|bouquets?)(?=\s|$)/, 'pkg', 1],
	[/^(pieces?|unites?|gousses?|tranches?|feuilles?|brins?|branches?|tiges?|tetes?|morceaux?)(?=\s|$)/, 'pc', 1]
];

function parseNumberToken(s: string): number | null {
	s = s.trim();
	let m = /^(\d+)\s+(\d+)\/(\d+)$/.exec(s);
	if (m) return +m[1] + +m[2] / +m[3];
	m = /^(\d+)\/(\d+)$/.exec(s);
	if (m) return +m[1] / +m[2];
	m = /^(\d+)?\s*([½¼¾⅓⅔⅛])$/.exec(s);
	if (m) return (m[1] ? +m[1] : 0) + UNICODE_FRACTIONS[m[2]];
	const n = Number(s.replace(',', '.'));
	return Number.isFinite(n) ? n : null;
}

const NUM = String.raw`(?:\d+\s+\d+/\d+|\d+/\d+|\d+(?:[.,]\d+)?\s*[½¼¾⅓⅔⅛]?|[½¼¾⅓⅔⅛])`;
const QTY_RE = new RegExp(String.raw`^(${NUM})(?:\s*(?:-|–|à|a|ou)\s*(${NUM}))?\s*`);

/** Extract the leading quantity and unit of an ingredient line. */
export function parseQuantity(line: string): ParsedQuantity {
	let text = line.trim().replace(/^[-•*·]\s*/, '');
	let quantity: number | null = null;

	const m = QTY_RE.exec(text);
	if (m) {
		const a = parseNumberToken(m[1]);
		const b = m[2] ? parseNumberToken(m[2]) : null;
		quantity = a !== null && b !== null ? (a + b) / 2 : a;
		text = text.slice(m[0].length);
	} else {
		const low = stripAccents(text.toLowerCase());
		for (const w of Object.keys(WORD_NUMBERS).sort((x, y) => y.length - x.length)) {
			if (low.startsWith(w + ' ')) {
				quantity = WORD_NUMBERS[w];
				text = text.slice(w.length + 1);
				break;
			}
		}
	}

	let unit: Unit = 'pc';
	if (quantity !== null) {
		const low = stripAccents(text.toLowerCase()).replace(/[’`]/g, "'");
		for (const [re, u, factor] of UNIT_PATTERNS) {
			const um = re.exec(low);
			if (um) {
				unit = u;
				quantity *= factor;
				text = text.slice(um[0].length);
				break;
			}
		}
		// "1/2 oignon" style keeps unit "pc"
	} else {
		unit = 'g';
	}
	text = text
		.trim()
		.replace(/^\.\s*/, '')
		.replace(/^(de |d'|d’|du |des |of )/i, '')
		.trim();
	return { quantity, unit, rest: text };
}

/** Split "oignon (émincé)" or "oignon, émincé finement" into name and note. */
export function splitNote(text: string): { name: string; note: string | null } {
	const notes: string[] = [];
	let name = text.replace(/\(([^)]*)\)/g, (_, n: string) => {
		notes.push(n.trim());
		return ' ';
	});
	const comma = name.indexOf(',');
	if (comma > 0) {
		notes.push(name.slice(comma + 1).trim());
		name = name.slice(0, comma);
	}
	name = name.replace(/\s+/g, ' ').trim();
	const note = notes.filter(Boolean).join(', ');
	return { name, note: note || null };
}

type FoodRef = Pick<Food, 'id' | 'name' | 'aliases'>;

/** Find the most specific food whose name (or alias) tokens are all present in the ingredient text. */
export function matchFood(text: string, foods: FoodRef[]): FoodRef | null {
	const it = tokens(text);
	if (!it.length) return null;
	const set = new Set(it);
	const normText = normalize(text);
	let best: FoodRef | null = null;
	let bestScore = 0;
	for (const f of foods) {
		for (const candidate of [f.name, ...(f.aliases ?? [])]) {
			const ft = tokens(candidate);
			if (!ft.length) continue;
			let score: number;
			if (normalize(candidate) === normText) score = 1000;
			else if (ft.every((t) => set.has(t))) {
				// prefer matches covering more of the text, and early in the text
				const first = it.indexOf(ft[0]);
				score = ft.length * 10 - first * 0.5 - Math.max(0, it.length - ft.length) * 0.1;
			} else continue;
			if (score > bestScore) {
				bestScore = score;
				best = f;
			}
		}
	}
	return best;
}

export function matchRecipe(text: string, recipes: Pick<Recipe, 'id' | 'name'>[]): Pick<Recipe, 'id' | 'name'> | null {
	const n = normalize(text);
	return recipes.find((r) => normalize(r.name) === n) ?? null;
}

export interface ParseContext {
	foods: FoodRef[];
	recipes: Pick<Recipe, 'id' | 'name'>[];
}

/** Parse a single option ("200 g poulet", "1 portion @Riz basmati"). */
export function parseOption(text: string, ctx: ParseContext): IngredientOption {
	const { quantity, unit, rest } = parseQuantity(text);
	const { name, note } = splitNote(rest);
	if (name.startsWith('@')) {
		const recipeName = name.slice(1).trim();
		const r = matchRecipe(recipeName, ctx.recipes);
		return {
			recipeId: r?.id ?? null,
			name: r ? null : '@' + recipeName,
			quantity,
			unit: unit === 'pc' ? 'portion' : unit,
			note
		};
	}
	const food = matchFood(name, ctx.foods);
	let extraNote = note;
	if (food) {
		// Keep words that are not part of the food's name as a note ("carottes râpées" -> "râpées")
		const ft = new Set(tokens(food.name).concat(...(food.aliases ?? []).map((a) => tokens(a))));
		const words = name.split(/\s+/).filter((w) => {
			const t = tokens(w);
			return t.length > 0 && !t.every((x) => ft.has(x));
		});
		const leftover = words.join(' ').trim();
		if (leftover && normalize(leftover) !== normalize(food.name)) {
			extraNote = [leftover, note].filter(Boolean).join(', ');
		}
	}
	return {
		foodId: food?.id ?? null,
		name: food ? null : name,
		quantity,
		unit,
		note: extraNote || null
	};
}
