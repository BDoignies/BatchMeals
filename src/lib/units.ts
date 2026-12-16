// Unit conversion and "relatable" quantity formatting.
import type { Food, Unit } from './types';
import { formatNumber, pluralize } from './text';

type FoodLike = Pick<Food, 'density' | 'pieceWeight' | 'pieceName' | 'packageQty' | 'packageUnit' | 'name'> | null | undefined;

const ML: Partial<Record<Unit, number>> = { ml: 1, cl: 10, l: 1000, cs: 15, cc: 5 };

export function isVolume(unit: Unit): boolean {
	return unit in ML;
}

/** Grams in one package of the food, if known. */
export function packageGrams(food: FoodLike): number | null {
	if (!food?.packageQty || !food.packageUnit || food.packageUnit === 'pkg') return null;
	return toGrams(food.packageQty, food.packageUnit, food);
}

/** Convert a quantity to grams. Returns null when it cannot be known (missing piece weight…). */
export function toGrams(quantity: number | null, unit: Unit, food: FoodLike): number | null {
	if (quantity === null || quantity === undefined || !Number.isFinite(quantity)) return null;
	switch (unit) {
		case 'g':
			return quantity;
		case 'kg':
			return quantity * 1000;
		case 'ml':
		case 'cl':
		case 'l':
		case 'cs':
		case 'cc':
			return quantity * ML[unit]! * (food?.density ?? 1);
		case 'pincee':
			return quantity * 0.5;
		case 'pc':
			return food?.pieceWeight ? quantity * food.pieceWeight : null;
		case 'pkg': {
			const g = packageGrams(food);
			return g === null ? null : quantity * g;
		}
		default:
			return null;
	}
}

/** Convert grams back into the given unit (used to update inventory lines). */
export function fromGrams(grams: number, unit: Unit, food: FoodLike): number | null {
	const one = toGrams(1, unit, food);
	if (!one) return null;
	return grams / one;
}

export function unitLabel(unit: Unit, quantity: number | null, food?: FoodLike): string {
	const n = quantity ?? 1;
	switch (unit) {
		case 'pc':
			return food?.pieceName ? pluralize(food.pieceName, n) : n > 1 ? 'pièces' : 'pièce';
		case 'cs':
			return 'c. à soupe';
		case 'cc':
			return 'c. à café';
		case 'pincee':
			return n > 1 ? 'pincées' : 'pincée';
		case 'pkg':
			return packageName(food, n);
		case 'portion':
			return n > 1 ? 'portions' : 'portion';
		default:
			return unit;
	}
}

function packageName(food: FoodLike, n: number): string {
	if (!food?.packageUnit) return n > 1 ? 'paquets' : 'paquet';
	if (food.packageUnit === 'ml' || food.packageUnit === 'cl' || food.packageUnit === 'l')
		return n > 1 ? 'boîtes/briques' : 'boîte/brique';
	return n > 1 ? 'paquets' : 'paquet';
}

/** Round grams in a human way. */
export function roundGrams(g: number): number {
	if (g >= 1000) return Math.round(g / 50) * 50;
	if (g >= 100) return Math.round(g / 10) * 10;
	if (g >= 20) return Math.round(g / 5) * 5;
	if (g >= 2) return Math.round(g);
	return Math.round(g * 10) / 10;
}

export function formatMass(g: number): string {
	const r = roundGrams(g);
	if (r >= 1000) return `${formatNumber(r / 1000, { decimals: 2 })} kg`;
	return `${formatNumber(r, { decimals: r < 2 ? 1 : 0 })} g`;
}

export interface QuantityText {
	/** Main quantity, e.g. "200 g", "2 gousses", "1 c. à soupe". Empty when "to taste". */
	main: string;
	/** Relatable hint, e.g. "≈ 2 carottes moyennes" or "≈ 240 g". */
	hint: string | null;
}

/** Format a quantity with a relatable hint, in metric units. */
export function describeQuantity(quantity: number | null, unit: Unit, food: FoodLike): QuantityText {
	if (quantity === null || quantity === undefined) return { main: '', hint: null };
	const grams = toGrams(quantity, unit, food);
	let main: string;
	let hint: string | null = null;

	switch (unit) {
		case 'g':
		case 'kg': {
			main = formatMass(grams!);
			if (food?.pieceWeight && grams) {
				const pieces = grams / food.pieceWeight;
				if (pieces >= 0.2 && pieces <= 40) {
					const p = pieces < 3 ? Math.round(pieces * 4) / 4 : Math.round(pieces * 2) / 2;
					if (p > 0)
						hint = `≈ ${formatNumber(p, { fractions: true })} ${pluralize(food.pieceName || 'pièce', p)}`;
				}
			}
			break;
		}
		case 'ml':
		case 'cl':
		case 'l': {
			const ml = quantity * ML[unit]!;
			main = formatVolumeSimple(ml);
			if (ml < 60) {
				const cs = ml / 15;
				hint = cs >= 0.9 ? `≈ ${formatNumber(Math.round(cs * 2) / 2, { fractions: true })} c. à soupe` : `≈ ${formatNumber(Math.round(ml / 5 * 2) / 2, { fractions: true })} c. à café`;
			} else if (ml >= 150 && ml <= 600) {
				hint = `≈ ${formatNumber(Math.round((ml / 250) * 4) / 4, { fractions: true })} ${ml / 250 > 1.1 ? 'tasses' : 'tasse'}`;
			}
			break;
		}
		case 'cs':
		case 'cc':
		case 'pincee':
			main = `${formatNumber(quantity, { fractions: true })} ${unitLabel(unit, quantity, food)}`;
			if (grams && grams >= 3) hint = `≈ ${formatMass(grams)}`;
			break;
		case 'pc':
			main = `${formatNumber(quantity, { fractions: true })}${food?.pieceName ? ' ' + pluralize(food.pieceName, quantity) : ''}`;
			if (grams) hint = `≈ ${formatMass(grams)}`;
			break;
		case 'pkg': {
			main = `${formatNumber(quantity, { fractions: true })} ${unitLabel(unit, quantity, food)}`;
			if (food?.packageQty && food.packageUnit)
				hint = `de ${formatNumber(food.packageQty)} ${food.packageUnit === 'pc' ? 'pièces' : food.packageUnit}`;
			break;
		}
		case 'portion':
			main = `${formatNumber(quantity, { fractions: true })} ${unitLabel(unit, quantity)}`;
			break;
		default:
			main = `${formatNumber(quantity)} ${unit}`;
	}
	return { main, hint };
}

export function formatVolumeSimple(ml: number): string {
	if (ml >= 1000) return `${formatNumber(ml / 1000, { decimals: 2 })} l`;
	if (ml >= 50) return `${formatNumber(Math.round(ml / 5) * 5, { decimals: 0 })} ml`;
	return `${formatNumber(Math.round(ml * 2) / 2, { decimals: 1 })} ml`;
}

/** Short one-line text for lists, e.g. "200 g (≈ 2 carottes moyennes)". */
export function quantityText(quantity: number | null, unit: Unit, food: FoodLike): string {
	const q = describeQuantity(quantity, unit, food);
	if (!q.main) return 'à convenance';
	return q.hint ? `${q.main} (${q.hint})` : q.main;
}
