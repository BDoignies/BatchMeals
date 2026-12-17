// Domain types shared by the server and the browser.

/** Normalised units stored in recipes and the inventory. */
export type Unit = 'g' | 'kg' | 'ml' | 'cl' | 'l' | 'pc' | 'cs' | 'cc' | 'pincee' | 'pkg' | 'portion';

export type Diet = 'vegan' | 'vegetarian' | 'fish' | 'meat';

export type Category =
	| 'legumes'
	| 'fruits'
	| 'herbes'
	| 'feculents'
	| 'legumineuses'
	| 'viandes'
	| 'poissons'
	| 'oeufs'
	| 'laitiers'
	| 'proteines-vegetales'
	| 'epicerie'
	| 'epices'
	| 'condiments'
	| 'matieres-grasses'
	| 'surgeles'
	| 'boissons'
	| 'autres';

/** How a food is bought: loose by weight (no rounding), by the piece, or in packages. */
export type SoldBy = 'weight' | 'piece' | 'package';

export type RecipeKind = 'plat' | 'accompagnement' | 'composant' | 'entree' | 'dessert' | 'petit-dejeuner';

export type Slot = 'lunch' | 'dinner';

/** Nutrient values per 100 g, keyed by nutrient key (see NUTRIENTS). */
export type Nutrients = Record<string, number | null>;

export interface Food {
	id: number;
	name: string;
	aliases: string[];
	ciqualCode: number | null;
	category: Category;
	diet: Diet;
	/** Name of one piece, e.g. "carotte moyenne", "gousse", "tranche". */
	pieceName: string | null;
	/** Weight of one piece in grams. */
	pieceWeight: number | null;
	/** Density in g/ml (1 when unknown). */
	density: number | null;
	soldBy: SoldBy;
	packageQty: number | null;
	packageUnit: Unit | null;
	/** Days it keeps once bought/opened. null = keeps for long (pantry). */
	shelfDays: number | null;
	/** Months (1-12) when it is in season in France. null = not seasonal. */
	season: number[] | null;
	/** Manual nutrition per 100 g, used when there is no Ciqual link (or to override it). */
	nutrition: Nutrients | null;
	needsReview: boolean;
	/** Recipe to make this ingredient at home (e.g. "Tonkatsu" the food ↔ "Tonkatsu" the recipe). */
	homemadeRecipeId: number | null;
}

/** A food with its effective nutrients, as needed for calculations. */
export interface FoodData extends Food {
	nutrients: Nutrients | null;
	ciqualName?: string | null;
}

export interface IngredientOption {
	foodId?: number | null;
	recipeId?: number | null;
	/** Raw name when the ingredient could not be linked to a food or recipe. */
	name?: string | null;
	/** null = "to taste" (salt, pepper…). */
	quantity: number | null;
	unit: Unit;
	note?: string | null;
}

export interface IngredientLine {
	/** Label of a "choose one" line, e.g. "Protéine". */
	label?: string | null;
	optional?: boolean;
	/** One option = normal ingredient. Several = choose one (first is the default). */
	options: IngredientOption[];
}

export interface Recipe {
	id: number;
	name: string;
	description: string;
	kind: RecipeKind;
	servings: number;
	activeMinutes: number;
	passiveMinutes: number;
	equipment: string[];
	tags: string[];
	ingredients: IngredientLine[];
	steps: string[];
	notes: string;
	sourceUrl: string | null;
	fridgeDays: number | null;
	/** null = cannot be frozen. */
	freezerDays: number | null;
	favorite: boolean;
	/** Photo, as a path inside the data folder ("photos/r12-1a2b3c4d.jpg"); served at "/" + photo. */
	photo?: string | null;
	createdAt?: string;
	updatedAt?: string;
}

/** Choice per ingredient line: index of the chosen option, or -1 to skip an optional line. */
export type Variant = number[];
/** Variant chosen for sub-recipes of a dish, by sub-recipe id (e.g. tofu in the "Poulet croustillant" of a bowl). */
export type SubChoices = Record<number, Variant>;

export interface InventoryItem {
	id: number;
	foodId: number | null;
	recipeId: number | null;
	quantity: number;
	unit: Unit;
	expiresOn: string | null;
	note: string | null;
	addedOn: string;
}

export interface Batch {
	id: number;
	recipeId: number;
	variant: Variant;
	portions: number;
	cookDate: string;
	cooked: boolean;
	note: string | null;
}

export interface Meal {
	id: number;
	date: string;
	slot: Slot;
	batchId: number | null;
	people: number;
	note: string | null;
}

export interface ShoppingItem {
	id: number;
	foodId: number | null;
	label: string;
	quantity: number | null;
	unit: Unit | null;
	checked: boolean;
	manual: boolean;
	category: Category;
	/** Shopping trip this item belongs to (generated items); null: any time. */
	buyOn: string | null;
	/** Dishes of the plan it is bought for (generated items). */
	sources: ShoppingSource[];
}

export interface ShoppingSource {
	recipeId: number;
	name: string;
	/** Cooking day. */
	date: string;
}

export interface AlgoWeights {
	waste: number;
	season: number;
	nutrition: number;
	easiness: number;
	variety: number;
}

export interface Settings {
	people: number;
	slots: Record<Slot, boolean>;
	freezer: boolean;
	useInventory: boolean;
	avoidOffSeason: boolean;
	equipment: string[];
	diet: 'any' | 'pescetarian' | 'vegetarian' | 'vegan';
	batchLevel: 0 | 1 | 2 | 3;
	maxActiveMinutes: number;
	weights: AlgoWeights;
	/** Foods never proposed by the planner (alternatives or optional lines are used to avoid them). */
	dislikedFoods: number[];
	/** 'once': one shopping trip for the whole plan; 'multiple': as few trips as freshness allows. */
	shoppingMode: 'once' | 'multiple';
	/** At most this many different ingredients to buy per generated plan (spices, oils not counted); null: no limit. */
	maxItems: number | null;
}

/** An entry of the ingredient/recipe autocomplete. */
export interface PickItem {
	type: 'food' | 'recipe';
	id: number;
	name: string;
	aliases?: string[];
}
