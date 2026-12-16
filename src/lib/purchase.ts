// How much of a food must be bought for a given need, and how much will be left over.
import type { Food, Unit } from './types';
import { packageGrams } from './units';

export interface Purchase {
	/** Grams actually bought (rounded to pieces/packages). */
	buyGrams: number;
	/** Count in `unit` (grams, pieces or packages). */
	count: number;
	unit: Unit;
	/** Grams left once the recipe needs are covered. */
	leftoverGrams: number;
}

type FoodLike = Pick<Food, 'soldBy' | 'pieceWeight' | 'packageQty' | 'packageUnit' | 'density' | 'pieceName' | 'name'>;

export function purchaseFor(food: FoodLike, neededGrams: number): Purchase {
	if (neededGrams <= 0) return { buyGrams: 0, count: 0, unit: 'g', leftoverGrams: 0 };
	if (food.soldBy === 'piece' && food.pieceWeight) {
		const n = Math.max(1, Math.ceil(neededGrams / food.pieceWeight - 0.08));
		const buy = n * food.pieceWeight;
		return { buyGrams: buy, count: n, unit: 'pc', leftoverGrams: Math.max(0, buy - neededGrams) };
	}
	if (food.soldBy === 'package') {
		const pg = packageGrams(food);
		if (pg) {
			const n = Math.max(1, Math.ceil(neededGrams / pg - 0.03));
			const buy = n * pg;
			return { buyGrams: buy, count: n, unit: 'pkg', leftoverGrams: Math.max(0, buy - neededGrams) };
		}
	}
	return { buyGrams: neededGrams, count: neededGrams, unit: 'g', leftoverGrams: 0 };
}

/**
 * Share (0-1) of a leftover that ends up wasted, from how long the food keeps.
 * Pantry items (no shelf life, or > 30 days) are never wasted.
 */
export function wasteFactor(food: Pick<Food, 'shelfDays'>): number {
	const d = food.shelfDays;
	if (d === null || d === undefined || d >= 30) return 0;
	if (d <= 3) return 1;
	return (30 - d) / 27;
}

const FRESH_CATEGORIES = new Set(['legumes', 'fruits', 'herbes', 'viandes', 'poissons', 'oeufs', 'laitiers', 'proteines-vegetales']);
// fresh-aisle names that keep for weeks while sealed (their shelf life counts once opened)
const KEEPS_SEALED = /conserve|bocal|surgel|\bsec\b|s[ée]ch[ée]|uht|boisson|^lait\b|lait de coco|parmesan|emmental|comt[ée]|gruy[èe]re/i;

/**
 * Days before cooking a food can be bought and still be good: its shelf life for fresh food, null for what
 * keeps until opened (pantry, cans, hard cheese, UHT milk) where `shelfDays` is the time once opened.
 */
export function buyWithinDays(food: Pick<Food, 'shelfDays' | 'category' | 'name'>): number | null {
	const d = food.shelfDays;
	if (d === null || d === undefined || d > 60) return null;
	if (!FRESH_CATEGORIES.has(food.category) || KEEPS_SEALED.test(food.name)) return null;
	return d;
}
