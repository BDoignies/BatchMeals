# Recipe file formats

Recipes can be imported (menu **Plus → Importer / exporter**) from:

- a **text file** (`.txt` / `.md`) — the format the app also exports, easiest to write by hand;
- a **JSON file** — the app's own backup format, a simplified structure, or schema.org `Recipe` objects;
- a **CSV file** (`;`, `,` or tab separated) — handy from a spreadsheet;
- **links** to recipe web pages (any site that publishes schema.org `Recipe` data: Marmiton, 750g, Cuisine AZ, most blogs…).

Every import shows a preview first: unrecognised ingredients are listed, and nothing is saved until you confirm.
Ingredients that don't exist yet can be created automatically; they are linked to the closest Ciqual food and
flagged **à vérifier** in the ingredient list. If one of them is in fact an existing ingredient under another
name, **C’est…** merges it into that one and keeps the name as an alias for the next imports.

---

## 1. Text format

A file can contain any number of recipes. Each one starts with a `# Title` line.

```text
// Lines starting with // are comments.

# Poulet croustillant
> Panure aux flocons, au four. Fonctionne aussi avec du tofu.
type: composant
portions: 4
actif: 15 min
passif: 25 min
équipement: four
tags: batch, enfants
frigo: 3
congélateur: 60
source: https://example.com/poulet

## Ingrédients
Protéine: 600 g filet de poulet | 400 g tofu ferme
2 œufs
80 g chapelure
1 c. à café paprika
? 1 pincée piment de Cayenne
sel
poivre

## Étapes
1. Préchauffer le four à 200 °C.
2. Couper la protéine en lanières, les passer dans l'œuf battu puis la chapelure.
3. Cuire 25 min en retournant à mi-cuisson.

## Notes
Se réchauffe bien à la poêle.
```

### Header fields

Written as `key: value`, between the title and the first `##` section. Keys are case- and accent-insensitive;
English synonyms work too.

| Key (synonyms) | Meaning | Example |
| --- | --- | --- |
| `>` (line prefix) or `description` | Short description | `> Un classique d'hiver.` |
| `type` (`catégorie`) | `plat`, `accompagnement`, `composant` (a base used in other recipes), `entrée`, `dessert`, `petit-déjeuner` | `type: plat` |
| `portions` (`personnes`, `parts`) | Number of servings the quantities are written for | `portions: 4` |
| `actif` (`temps actif`, `préparation`, `prep`) | **Active** time: hands-on work only. Used for the easiness score. | `actif: 20 min` |
| `passif` (`cuisson`, `repos`) | Unattended time (oven, simmering, resting) — not counted in easiness | `passif: 1 h 30` |
| `équipement` (`matériel`, `ustensiles`) | Comma-separated list | `équipement: four, mixeur` |
| `tags` (`étiquettes`, `mots clés`) | Comma-separated free tags | `tags: batch, rapide` |
| `frigo` (`conservation`) | Days the dish keeps in the fridge once cooked (default 3) | `frigo: 4` |
| `congélateur` (`congélation`) | Days it keeps frozen; `non` if it doesn't freeze; `oui` = 90 | `congélateur: 90` |
| `source` (`url`, `lien`) | Where it comes from | `source: https://…` |

Durations accept `20`, `20 min`, `1 h`, `1h30`, `1 h 30 min` or ISO `PT1H30M`.

Diet (vegan / vegetarian / meat…), nutrition, season and easiness are **not** written in the file: they are
computed from the ingredients.

### Sections

| Heading | Content |
| --- | --- |
| `## Ingrédients` | One ingredient per line (see below) |
| `## Étapes` (`Préparation`, `Instructions`) | One step per line; leading `1.`, `2)`, `-` are removed |
| `## Notes` (`Remarques`, `Astuces`) | Free text, kept as is |

### Ingredient lines

```
[?] [Label:] quantity [unit] name [(note)] [, note] [| alternative | alternative…]
```

- **Quantity**: `200`, `1,5`, `1.5`, `1/2`, `1 1/2`, `½`, a range `2-3` (the average is used), or a word
  (`un`, `deux`, `une demi`…). No quantity = "to taste" (`sel`), not counted in nutrition or shopping.
- **Unit** (optional — none means pieces: `2 oignons`):

  | Written | Stored as |
  | --- | --- |
  | `g`, `gr`, `grammes`, `kg`, `kilo` | grams / kilograms |
  | `ml`, `cl`, `dl`, `l`, `litre` | millilitres / centilitres / litres |
  | `c. à soupe`, `c. à s.`, `cs`, `cuillère à soupe`, `cuillerée` | tablespoon (15 ml) |
  | `c. à café`, `c. à c.`, `cc`, `cuillère à café`, `trait` | teaspoon (5 ml) |
  | `pincée` | pinch |
  | `verre` (200 ml), `tasse` (250 ml), `bol` (350 ml), `poignée` (30 g) | converted |
  | `noix de beurre` (15 g), `noisette de beurre` (5 g), `filet d'huile` (1 c. à soupe) | converted |
  | `boîte`, `sachet`, `paquet`, `brique`, `pot`, `barquette`, `bocal`, `rouleau`, `botte`, `bouquet` | one package (size set on the ingredient) |
  | `gousse`, `tranche`, `feuille`, `brin`, `branche`, `tête`, `morceau`, `pièce` | pieces |
  | `portion`, `part` | portions (for sub-recipes) |

- **Name**: matched against your ingredients (name, plural and aliases; `de`, `d'`, `du` are ignored:
  `200 g de farine` = `200 g farine`).
- **Note**: anything in parentheses or after the first comma: `1 oignon (émincé)`, `2 carottes, en rondelles`.
  So write `sel` and `poivre` on two lines: `sel, poivre` would read as *sel* with the note *poivre*.
- **Optional ingredient**: start the line with `?`, or end it with `(facultatif)` / `(optionnel)`.
  Optional ingredients can be switched on or off on the recipe page; the planner may leave them out.
- **Alternatives** ("choose one"): separate options with `|`. The first is the default; the recipe page and the
  planner can pick another one (e.g. the vegan option). Quantities can differ per option.
- **Label** (optional, before `:`): names the choice, shown in the UI: `Protéine: 600 g poulet | 400 g tofu`.
- **Sub-recipe**: prefix the name with `@`: `4 portions @Riz basmati`, `200 g @Sauce tomate maison`.
  The sub-recipe can be in the app already or in the same file. Its ingredients count in nutrition, shopping
  and diet; its active time is added to the parent's.

### Step timing (optional)

The timed plan of a cooking session interleaves the steps of every dish for one cook (something bakes while
the next dish is chopped). It reads the timing from the step text:

- a duration with an unattended verb is waiting time: `Enfourner 25 min`, `Laisser mijoter 30 min`,
  `Réserver 30 min au frais`; with an attention verb it is hands-on: `Faire revenir 5 min`;
- `Préchauffer le four à 200 °C` heats in the background until the dish's oven step; dishes share the oven
  only at the same temperature (two dishes at a time), and up to four burners;
- a step starting with `Pendant ce temps` can be done while the previous step cooks;
- steps without a duration share the recipe's remaining `actif` time, and its `passif` time not found in the
  text goes to its cooking step (`Cuire les pâtes…`).

To override a guess, end the step with an annotation in square brackets (not shown when cooking):

| Annotation | Meaning |
| --- | --- |
| `[5 min]`, `[actif 5 min]` | 5 minutes of hands-on work |
| `[four 25 min]` | 25 minutes in the oven, unattended |
| `[feu 20 min]` (`plaque`) | 20 minutes on a burner, unattended |
| `[passif 1 h 30]` | 1 h 30 unattended, without equipment (resting, marinating) |

```
3. Ajouter les légumes et laisser compoter. [feu 20 min]
4. Pendant ce temps, préparer la sauce. [8 min]
```

---

## 2. JSON

Three shapes are accepted.

**a) App backup** (Plus → Exporter → JSON): `{ "format": "meals-export", "version": 1, "foods": [...], "recipes": [...] }`.
Importing it on another instance recreates the ingredients (package sizes, seasons, Ciqual links, nutrition
overrides, and the homemade recipe of an ingredient as `"homemadeRecipe": "<recipe name>"`) before the recipes.

**b) Simplified recipes** — an array of recipes, or `{ "recipes": [...] }`:

```json
[
  {
    "name": "Curry de pois chiches",
    "type": "plat",
    "portions": 4,
    "activeMinutes": 15,
    "passiveMinutes": 20,
    "equipment": ["plaques"],
    "tags": ["batch"],
    "fridgeDays": 4,
    "freezerDays": 90,
    "ingredients": [
      "1 oignon",
      "2 boîtes pois chiches",
      { "food": "lait de coco", "quantity": 400, "unit": "ml" },
      { "label": "Légume", "options": [
          { "food": "épinards frais", "quantity": 200, "unit": "g" },
          "1 courgette"
      ] },
      { "food": "coriandre", "quantity": 10, "unit": "g", "optional": true },
      { "recipe": "Riz basmati", "quantity": 4 }
    ],
    "steps": ["Faire revenir l'oignon.", "Ajouter le reste, mijoter 20 min."],
    "notes": ""
  }
]
```

- French keys work too: `nom`, `portions`, `actif`, `passif`, `frigo`, `congelateur`.
- An ingredient is either a **string** (parsed like a text-format line, `|`, `?` and `@` included) or an object:
  `food` (or `name`), `quantity`, `unit` (`g kg ml cl l pc cs cc pincee pkg portion`, or a French unit word),
  `note`, `optional`, `label`, and `options` (array of alternatives). Use `recipe` instead of `food` for a
  sub-recipe (quantity in portions by default).
- `steps` is an array of strings or a single string with one step per line.

**c) schema.org** — objects with `"@type": "Recipe"` (as found in web pages) are converted like a link import.

---

## 3. CSV

First row = column names (case/accents ignored), then one recipe per row. Only `nom` and `ingrédients` are required.

| Column (synonyms) | Content |
| --- | --- |
| `nom` (`recette`, `titre`, `name`) | Recipe name |
| `description` | |
| `type` (`catégorie`) | As in the text format |
| `portions` (`personnes`) | |
| `actif` (`temps actif`, `préparation`) | Active time |
| `passif` (`temps passif`, `cuisson`) | Passive time |
| `équipement` (`matériel`) | Comma-separated |
| `tags` | Comma-separated |
| `frigo`, `congélateur` | Days |
| `source` (`url`) | |
| `ingrédients` | **One ingredient per line inside the cell**, or separated by ` // ` |
| `étapes` (`instructions`) | Same: one per line, or ` // ` |
| `notes` | |

Inside a cell, ingredient lines use exactly the text-format syntax (so `|` means *alternatives*, `?` optional,
`@` sub-recipe). Cells containing the separator, quotes or line breaks must be quoted (`"…"`, quotes doubled) —
any spreadsheet does this when saving as CSV.

```csv
nom;portions;actif;cuisson;ingrédients;étapes
Omelette;1;5 min;5 min;3 œufs // 10 g beurre // ? 20 g emmental râpé;Battre les œufs // Cuire dans le beurre
```

---

## 4. Links

Paste one or several URLs (one per line, 30 max). The page must contain schema.org `Recipe` data (JSON-LD),
which nearly all recipe sites provide. The prep time is used as active time and the cook time as passive time —
check them in the preview, sites are often approximate. For safety, addresses on your local network are refused
unless the server runs with `ALLOW_PRIVATE_IMPORT=true`.
