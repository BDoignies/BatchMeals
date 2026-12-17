# Meals — planificateur de repas auto-hébergé

A self-hosted, single-user meal planner in French: recipes with alternatives, optional ingredients and
sub-recipes, ANSES **Ciqual** nutrition, seasonality, a kitchen stock, a shopping list, and an automatic planner
that minimises waste and favours batch cooking. Phone-first UI, installable as a PWA.

SvelteKit + SQLite in one small container. No external service is needed at runtime (except to import recipes
from web links).

---

## Features

**Recipes**
- Manual editor (form or text mode), plus mass import from text / JSON / CSV and from web links (schema.org) —
  see [docs/FORMAT.md](docs/FORMAT.md).
- "Choose one" alternatives (`600 g poulet | 400 g tofu`), optional ingredients, and sub-recipes (`@Riz basmati`)
  nested to any depth (cycles are refused).
- **Homemade ingredients**: an ingredient can be linked to the recipe that makes it (*Tonkatsu* the ingredient ↔
  *Tonkatsu* the recipe, on the ingredient page). Every recipe using it gets a "fait maison / acheté" choice, homemade
  by default: its ingredients go to the shopping list and its steps are shown first in cooking mode.
- Nutrition per portion and per recipe from Ciqual: energy, macros, fibre, sugars, salt, plus vitamins and
  minerals (expandable panel). Information only — no targets.
- Metric quantities with relatable equivalents: `250 g carottes ≈ 2 carottes moyennes`, `15 ml ≈ 1 c. à soupe`.
- Tags: equipment, diet (computed: vegan / végétarien / poisson / viande, and "vegan possible" when an alternative
  allows it), and dynamic tags: *de saison*, *hors saison*, *batch*, *se congèle*, easiness.
- **Easiness** from *active* time only (oven, simmering and resting are free): 5 levels, sub-recipes included.
- Serving scaler, variant chips, favourites, duplication, export.
- **Photos**: one per recipe, taken or picked from the phone (shrunk to 1600 px in the browser before upload),
  shown on the recipe page and as thumbnails in the lists; readable offline once seen.
- **Cooking mode**: screen kept awake, bigger text, tickable ingredients and steps, sub-recipes to prepare first,
  and one-tap timers for every duration found in a step ("cuire 25 min"). The first time a step mentions an
  ingredient ("Émincer les oignons"), the quantity needed for the portions cooked is shown next to it. When the
  text already gives a quantity ("200 g de farine"), only the factor is shown if you cook more or fewer portions
  than written (×2); "la moitié du beurre" shows the total ("sur 50 g").

**Planning**
- Week view with per-day calories/protein and a one-line summary of the week; meals are grouped in **batches**
  (cook once, eat several times).
- **Cooking sessions** at the top of the planning: everything to cook on the same day, at a glance (dishes, meals
  covered, active and total time). Each session has its own cooking mode: merged ingredient check against the stock
  still good that day, a **timed plan** that interleaves the steps of every dish for one cook (the gratin bakes
  while the soup vegetables are chopped; oven shared only at the same temperature; sub-recipes ready before the
  step that uses them; clock times once started, timers on unattended steps), or the same recipes one by one with
  scaled quantities, and *Session terminée* to mark everything cooked and update the stock. Step timing is read
  from the step text and can be made exact with annotations such as `[four 25 min]` (see docs/FORMAT.md).
- Plan by browsing recipes (time, ingredient count, easiness, season shown on each card), from what is in stock
  ("Que cuisiner avec ce que j'ai ?"), or automatically.
- **Automatic planner**: pick the meal slots (lunch/dinner per day, people per meal), then tune the options:
  batch-cooking level, avoid off-season produce (on/off), use stock / leftovers, diet, freezer, equipment,
  max active time, shopping in one go or not (and on which day), a maximum number of different ingredients to
  buy (spices, oils and what the stock covers don't count; recipes are then chosen to share ingredients), and
  the weight of each criterion. Lock the batches you like, exclude others, regenerate.
  The proposal starts with a plain summary: meals and dates, recipes and sessions, hands-on time (and time saved
  by batching), average calories/protein, diet mix, items to buy and on which shopping trips, stock used, waste,
  and whether everything will still be fresh on its cooking day.
- **Freshness**: stock counts for a dish only if it has not expired by its cooking day, and fresh food (vegetables,
  meat, fish, dairy, herbs) is bought at most its shelf life before it is cooked. Shopping either *quand il faut*
  (the fewest trips that keep everything fresh) or *en une seule fois* (one trip: dishes with fragile ingredients
  are placed first, and what would no longer be fresh is flagged). Sealed products (cans, hard cheese, UHT milk)
  don't constrain the trips.
- **Ingredients you don't like** (Réglages, or 👎 on an ingredient page): the planner and "what can I cook" use
  another option, drop the optional line, or skip the recipe; recipes open on a variant without them, and the
  recipe list hides the ones that can't avoid them.
- Off-season warnings everywhere (recipe page, cards, planner).

**Stock & shopping**
- Kitchen stock with expiry dates (pre-filled from each food's shelf life), easy to edit, and a global switch to
  ignore it.
- Shopping list generated from the plan minus stock still good on each cooking day, rounded to what you actually
  buy (pieces, packages), split by shopping trip when fresh food must be bought later, grouped by aisle; each
  item says which dishes it is for (and their cooking day); manual items; ticked items can be moved into the
  stock in one tap.
- Marking a batch as cooked can deduct its ingredients from the stock (always confirmable).

**Ingredients**
- 113 common foods pre-configured (piece weight, package size, density, shelf life, season) and linked to Ciqual;
  the 3 185 Ciqual foods are searchable to create more. Everything is editable, including manual nutrition.

---

## Install (Docker Compose / TrueNAS SCALE)

1. Copy this folder to the NAS (e.g. `/mnt/tank/apps/meals`).
2. Create the configuration and the data folder:
   ```sh
   cp .env.example .env      # then edit APP_PASSWORD (long!), PUID/PGID, PORT
   mkdir -p data && chown 568:568 data   # must match PUID:PGID (568 = TrueNAS "apps" user)
   ```
3. Build and start:
   ```sh
   docker compose up -d --build
   ```
4. Open `http://<nas>:3000`, log in with `APP_PASSWORD`.

On TrueNAS SCALE 24.10+ (Docker based) you can run these commands from a shell on the NAS, or use a compose
manager such as Dockge. If you prefer the "Custom App → Install via YAML" screen, first build the image on the NAS
(`docker build -t meals:latest .`), then paste `docker-compose.yml` without its `build:` line and with the
variables filled in.

**On the phone**: open the site, then *Add to Home Screen* (Safari share menu / Chrome menu). It opens full screen
like an app. Pages already visited stay readable offline; changes need the connection.

### Configuration

| Variable | Default | Purpose |
| --- | --- | --- |
| `APP_PASSWORD` | — (required) | The login password |
| `PORT` | `3000` | Host port (compose) |
| `DATA_PATH` | `./data` | Host folder holding the database |
| `PUID` / `PGID` | `1000` | User the container runs as; must own `DATA_PATH` |
| `TZ` | `Europe/Paris` | Time zone (decides "today", seasons) |
| `ADDRESS_HEADER`, `XFF_DEPTH` | unset, `1` | Real client IP behind a reverse proxy (`X-Forwarded-For`) |
| `ALLOW_PRIVATE_IMPORT` | `false` | Allow link imports from LAN addresses |
| `SEED` | `true` | Load starter recipes and ingredients into an empty database |
| `COOKIE_SECURE` | auto | Force the `Secure` cookie flag (normally set when the proxy sends `X-Forwarded-Proto: https`) |
| `BODY_SIZE_LIMIT` | `10M` (image) | Max upload size for imports |

### Reverse proxy

Put the app behind your proxy (Nginx Proxy Manager, Traefik, Caddy…) with HTTPS and forward to port 3000.
Nothing else is required:

- **Do not set `ORIGIN`**: the app works both through the proxy (`https://meals.example.com`) and directly on
  the LAN (`http://nas:3000`). The session cookie is marked `Secure` automatically when the proxy sends
  `X-Forwarded-Proto: https` (all common proxies do).
- Set `ADDRESS_HEADER=X-Forwarded-For` so the brute-force lockout (5 failures → 15 min) applies per client and not
  to the proxy as a whole.

### Security

Single password, as requested (no 2FA). Sessions are random 256-bit tokens stored hashed, in an `HttpOnly`,
`SameSite=Lax` cookie valid 180 days; *Plus → Se déconnecter partout* revokes them all. State-changing requests
are refused from other sites (CSRF), and link imports cannot reach your local network. Use a long password if the
app is reachable from the internet; a VPN is even better.

### Backup & restore

Everything lives in `data/`: the database `data/meals.db` (SQLite, WAL mode) and the recipe photos in
`data/photos/` (the database stores each photo's path relative to `data/`).

- **From the app**: *Plus → Importer / exporter → Sauvegarde complète* downloads a consistent copy of the database,
  safe while the app runs; it does **not** contain the photos (copy `data/photos/` too). The JSON export (recipes +
  ingredients) is a portable alternative that can be re-imported anywhere.
- **From the NAS**: include the `data` folder in your snapshots / replication tasks. A file copy is consistent only
  when the container is stopped (or copy `meals.db`, `meals.db-wal` and `meals.db-shm` together from a snapshot).
- **Restore**: stop the container, replace `data/meals.db` (and `data/photos/`), delete `meals.db-wal` /
  `meals.db-shm`, start again.

### Update

```sh
docker compose up -d --build
```
Database migrations run automatically at start-up.

---

## Development

Requires Node 22+.

```sh
npm install
APP_PASSWORD=dev npm run dev     # http://localhost:5173 — data in ./data
npm test                         # unit tests (vitest)
npm run check                    # type checking (svelte-check)
npm run build && APP_PASSWORD=x node build
```

### Updating the Ciqual table

`resources/ciqual.json.gz` is generated from the ANSES Ciqual XML export (2020 edition, Etalab open licence).
To use a newer edition, download the XML zip from <https://ciqual.anses.fr>, unzip it, then:

```sh
node scripts/build-ciqual.mjs path/to/xml-folder 2025
```
The app reloads the table at the next start; links between your ingredients and Ciqual codes are kept.

### Layout

```
src/lib/                 shared logic (runs on server and client)
  analysis.ts            flattening of sub-recipes, nutrition, diet, season, easiness, dynamic tags
  ingredient-parser.ts   French ingredient lines → quantity / unit / food
  textformat.ts          the text recipe format (parse + export)
  units.ts, purchase.ts  unit conversions, relatable quantities, rounding to pieces/packages
  server/                SQLite access and business logic
    db.ts                schema + migrations, Ciqual loading
    recommender.ts       the automatic planner
    importer.ts          text / JSON / CSV / URL import
    plan.ts, inventory.ts, shopping.ts, recipes.ts, foods.ts, auth.ts …
  components/            Svelte components (recipe editor, nutrition panel, bottom sheet…)
src/routes/              pages (French URLs) and the JSON API under /api
resources/               Ciqual table, starter ingredients and recipes
scripts/build-ciqual.mjs Ciqual XML → resources/ciqual.json.gz
tests/                   vitest tests
docs/FORMAT.md           import formats
```

---

## How it works

### Nutrition
Each ingredient line is converted to grams (pieces × piece weight, volumes × density, packages × package size),
sub-recipes are expanded recursively, then Ciqual values per 100 g are summed and divided by the servings.
Optional ingredients count only when enabled; for alternatives, the selected option counts. Ingredients without
known weight or nutrition are listed under the panel so the totals are never silently wrong. Where Ciqual has no
energy value, it is computed from the macronutrients (EU factors).

### Season
Each fresh fruit or vegetable has its months (France, from common seasonal calendars), editable per ingredient.
A recipe is *de saison* when all of its seasonal produce is in season during the month it is cooked.

### Automatic planner
A plan is a set of **batches** — recipe + chosen variant + number of meals — each cooked once on the day of its
first meal and eaten while it keeps (fridge days, or freezer days when the freezer option is on). The planner
searches plans with **simulated annealing** (thousands of small changes: swap a recipe, switch a variant, merge or
split batches, move meals) and minimises a weighted cost:

| Criterion | What is measured |
| --- | --- |
| Waste | What you would have to buy on each shopping trip, rounded to whole pieces and packages, minus what the plan uses, weighted by how perishable the food is (half a leek counts, leftover rice does not). Stock is used only while still good on the dish's cooking day; stock expiring unused also counts. Planned batches share packages, so the other half of the carrot goes to the next recipe. With a single shopping trip, food that would be past its shelf life when cooked weighs heavily. |
| Season | Share of seasonal produce bought out of season (when "éviter le hors-saison" is on). |
| Nutrition | A simple per-portion heuristic: protein, fibre, plant share, saturated fat, salt. |
| Easiness | Active minutes per meal, plus the batch-cooking preference (0 = no batches … 3 = big batches), plus each extra shopping trip. |
| Variety | Same recipe or same main protein too often. |

Each criterion has a weight in the planner screen (default 1, 0 to ignore). The result shows a 0-100 score per
criterion, the cooking sessions, what to buy, what stock is used, and the expected waste in grams. Hard rules:
diet, equipment, max active time, food safety (no meal after the dish's keeping time), the maximum number of
different ingredients to buy when one is set (a warning says so if the chosen meals can't fit), and leftovers already
cooked are eaten first when "utiliser les restes" is on.

---

## Planned: unified data-source API (not implemented)

The goal is to look up nutrition and product data from several providers behind one interface, so the ingredient
form and the importer don't care where data comes from:

```ts
interface FoodSource {
  id: 'ciqual' | 'openfoodfacts' | 'ai';
  search(query: string, opts?: { limit?: number }): Promise<FoodCandidate[]>;
  get(ref: string): Promise<FoodCandidate | null>;
}
interface FoodCandidate {
  source: FoodSource['id']; ref: string;           // Ciqual code, OFF barcode, …
  name: string; brand?: string;
  per100g: Partial<Nutrients>;                      // same keys as Ciqual
  packageQty?: number; packageUnit?: 'g' | 'ml' | 'pc';
  confidence: number;                               // 1 for Ciqual/OFF, provider-reported for AI
}
```

- **Ciqual** (local, today's behaviour) stays the default and the reference for raw foods.
- **Open Food Facts** for packaged products (barcode or name search via its public API; cached in SQLite;
  would also pre-fill package sizes).
- **AI provider** (pluggable: a remote API or a local model) as a last resort for foods missing elsewhere and to
  clean up imported ingredient lines; answers would always be shown as *à vérifier*.
- A `food_sources` table would remember which source and reference each ingredient uses, so values can be
  refreshed, and `foods.ts` would merge them with the current priority: manual values › chosen source › Ciqual.

---

## Known limitations

- Ingredient matching is word-based: unusual names in imports may need linking by hand (the preview and the
  *Ingrédients → non reliés* filter show them; creating the ingredient, or **C’est…** to make the name an alias
  of an existing one, links every recipe that uses it at once). An ingredient created by an import that already
  exists under another name (*water* → *Eau*) is fixed with **C’est…** in *À vérifier* (or on its page): it is
  merged into the existing one (recipes, stock, shopping list and disliked list follow) and its name is kept as an
  alias so the next imports match it. Quantities are kept as written and converted with the target's density and
  piece weight.
- Seasons are for metropolitan France; times taken from websites are often approximate.
- One user only (by design). One photo per recipe.
- Offline mode is read-only.
