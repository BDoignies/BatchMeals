import type { Category, Diet, RecipeKind, Settings, SoldBy, Unit } from './types';

export const NUTRIENTS: { key: string; label: string; unit: string; main?: boolean; group: string }[] = [
	{ key: 'energy_kcal', label: 'Énergie', unit: 'kcal', main: true, group: 'Énergie' },
	{ key: 'protein', label: 'Protéines', unit: 'g', main: true, group: 'Macronutriments' },
	{ key: 'carbs', label: 'Glucides', unit: 'g', main: true, group: 'Macronutriments' },
	{ key: 'sugars', label: 'dont sucres', unit: 'g', main: true, group: 'Macronutriments' },
	{ key: 'starch', label: 'dont amidon', unit: 'g', group: 'Macronutriments' },
	{ key: 'fat', label: 'Lipides', unit: 'g', main: true, group: 'Macronutriments' },
	{ key: 'sat_fat', label: 'dont AG saturés', unit: 'g', main: true, group: 'Macronutriments' },
	{ key: 'mono_fat', label: 'dont AG mono-insaturés', unit: 'g', group: 'Macronutriments' },
	{ key: 'poly_fat', label: 'dont AG polyinsaturés', unit: 'g', group: 'Macronutriments' },
	{ key: 'fiber', label: 'Fibres', unit: 'g', main: true, group: 'Macronutriments' },
	{ key: 'salt', label: 'Sel', unit: 'g', main: true, group: 'Macronutriments' },
	{ key: 'omega3_ala', label: 'Oméga-3 (ALA)', unit: 'g', group: 'Acides gras' },
	{ key: 'omega3_epa', label: 'Oméga-3 (EPA)', unit: 'g', group: 'Acides gras' },
	{ key: 'omega3_dha', label: 'Oméga-3 (DHA)', unit: 'g', group: 'Acides gras' },
	{ key: 'cholesterol', label: 'Cholestérol', unit: 'mg', group: 'Acides gras' },
	{ key: 'vit_c', label: 'Vitamine C', unit: 'mg', group: 'Vitamines' },
	{ key: 'retinol', label: 'Vitamine A (rétinol)', unit: 'µg', group: 'Vitamines' },
	{ key: 'beta_carotene', label: 'Bêta-carotène', unit: 'µg', group: 'Vitamines' },
	{ key: 'vit_d', label: 'Vitamine D', unit: 'µg', group: 'Vitamines' },
	{ key: 'vit_e', label: 'Vitamine E', unit: 'mg', group: 'Vitamines' },
	{ key: 'vit_k1', label: 'Vitamine K1', unit: 'µg', group: 'Vitamines' },
	{ key: 'vit_b1', label: 'Vitamine B1', unit: 'mg', group: 'Vitamines' },
	{ key: 'vit_b2', label: 'Vitamine B2', unit: 'mg', group: 'Vitamines' },
	{ key: 'vit_b3', label: 'Vitamine B3', unit: 'mg', group: 'Vitamines' },
	{ key: 'vit_b5', label: 'Vitamine B5', unit: 'mg', group: 'Vitamines' },
	{ key: 'vit_b6', label: 'Vitamine B6', unit: 'mg', group: 'Vitamines' },
	{ key: 'vit_b9', label: 'Vitamine B9 (folates)', unit: 'µg', group: 'Vitamines' },
	{ key: 'vit_b12', label: 'Vitamine B12', unit: 'µg', group: 'Vitamines' },
	{ key: 'calcium', label: 'Calcium', unit: 'mg', group: 'Minéraux' },
	{ key: 'iron', label: 'Fer', unit: 'mg', group: 'Minéraux' },
	{ key: 'magnesium', label: 'Magnésium', unit: 'mg', group: 'Minéraux' },
	{ key: 'potassium', label: 'Potassium', unit: 'mg', group: 'Minéraux' },
	{ key: 'phosphorus', label: 'Phosphore', unit: 'mg', group: 'Minéraux' },
	{ key: 'zinc', label: 'Zinc', unit: 'mg', group: 'Minéraux' },
	{ key: 'sodium', label: 'Sodium', unit: 'mg', group: 'Minéraux' },
	{ key: 'copper', label: 'Cuivre', unit: 'mg', group: 'Minéraux' },
	{ key: 'manganese', label: 'Manganèse', unit: 'mg', group: 'Minéraux' },
	{ key: 'selenium', label: 'Sélénium', unit: 'µg', group: 'Minéraux' },
	{ key: 'iodine', label: 'Iode', unit: 'µg', group: 'Minéraux' }
];

export const UNITS: { value: Unit; label: string; short: string }[] = [
	{ value: 'g', label: 'grammes', short: 'g' },
	{ value: 'kg', label: 'kilogrammes', short: 'kg' },
	{ value: 'ml', label: 'millilitres', short: 'ml' },
	{ value: 'cl', label: 'centilitres', short: 'cl' },
	{ value: 'l', label: 'litres', short: 'l' },
	{ value: 'pc', label: 'pièce(s)', short: 'pc' },
	{ value: 'cs', label: 'c. à soupe', short: 'c. à s.' },
	{ value: 'cc', label: 'c. à café', short: 'c. à c.' },
	{ value: 'pincee', label: 'pincée(s)', short: 'pincée' },
	{ value: 'pkg', label: 'boîte / paquet', short: 'paquet' },
	{ value: 'portion', label: 'portion(s)', short: 'portion' }
];

export const CATEGORIES: { value: Category; label: string; icon: string }[] = [
	{ value: 'legumes', label: 'Légumes', icon: '🥕' },
	{ value: 'fruits', label: 'Fruits', icon: '🍎' },
	{ value: 'herbes', label: 'Herbes fraîches', icon: '🌿' },
	{ value: 'feculents', label: 'Féculents & céréales', icon: '🍚' },
	{ value: 'legumineuses', label: 'Légumineuses', icon: '🫘' },
	{ value: 'viandes', label: 'Viandes & charcuterie', icon: '🍗' },
	{ value: 'poissons', label: 'Poissons', icon: '🐟' },
	{ value: 'oeufs', label: 'Œufs', icon: '🥚' },
	{ value: 'laitiers', label: 'Produits laitiers', icon: '🧀' },
	{ value: 'proteines-vegetales', label: 'Protéines végétales', icon: '🌱' },
	{ value: 'matieres-grasses', label: 'Huiles & matières grasses', icon: '🫒' },
	{ value: 'condiments', label: 'Sauces & condiments', icon: '🫙' },
	{ value: 'epices', label: 'Épices & aromates secs', icon: '🧂' },
	{ value: 'epicerie', label: 'Épicerie', icon: '🥫' },
	{ value: 'surgeles', label: 'Surgelés', icon: '🧊' },
	{ value: 'boissons', label: 'Boissons', icon: '🥤' },
	{ value: 'autres', label: 'Autres', icon: '📦' }
];

export const DIETS: { value: Diet; label: string; short: string }[] = [
	{ value: 'vegan', label: 'Végétalien', short: 'Vegan' },
	{ value: 'vegetarian', label: 'Végétarien', short: 'Végé' },
	{ value: 'fish', label: 'Poisson / fruits de mer', short: 'Poisson' },
	{ value: 'meat', label: 'Viande', short: 'Viande' }
];

export const DIET_RANK: Record<Diet, number> = { vegan: 0, vegetarian: 1, fish: 2, meat: 3 };

export const RECIPE_KINDS: { value: RecipeKind; label: string }[] = [
	{ value: 'plat', label: 'Plat' },
	{ value: 'accompagnement', label: 'Accompagnement' },
	{ value: 'composant', label: 'Composant / base' },
	{ value: 'entree', label: 'Entrée' },
	{ value: 'dessert', label: 'Dessert' },
	{ value: 'petit-dejeuner', label: 'Petit-déjeuner' }
];

export const SOLD_BY: { value: SoldBy; label: string }[] = [
	{ value: 'weight', label: 'Au poids (vrac)' },
	{ value: 'piece', label: 'À la pièce' },
	{ value: 'package', label: 'En paquet / boîte' }
];

export const EQUIPMENT = [
	'four',
	'plaques',
	'micro-ondes',
	'mixeur',
	'robot',
	'cocotte-minute',
	'cuiseur à riz',
	'airfryer',
	'wok',
	'barbecue',
	'mandoline',
	'râpe',
	'moule à tarte',
	'plat à gratin'
];

export const MONTHS = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
export const MONTHS_LONG = [
	'janvier',
	'février',
	'mars',
	'avril',
	'mai',
	'juin',
	'juillet',
	'août',
	'septembre',
	'octobre',
	'novembre',
	'décembre'
];

export const SLOTS: { value: 'lunch' | 'dinner'; label: string }[] = [
	{ value: 'lunch', label: 'Midi' },
	{ value: 'dinner', label: 'Soir' }
];

export const DEFAULT_SETTINGS: Settings = {
	people: 2,
	slots: { lunch: true, dinner: true },
	freezer: false,
	useInventory: true,
	avoidOffSeason: true,
	equipment: ['four', 'plaques', 'micro-ondes', 'mixeur', 'râpe', 'moule à tarte', 'plat à gratin'],
	diet: 'any',
	batchLevel: 1,
	maxActiveMinutes: 60,
	weights: { waste: 1, season: 1, nutrition: 1, easiness: 1, variety: 1 },
	dislikedFoods: [],
	shoppingMode: 'multiple',
	maxItems: null
};
