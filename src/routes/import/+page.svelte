<script lang="ts">
	import { api } from '#lib/client';
	import { toast } from '#lib/toast.svelte';
	import type { RecipeDraft } from '#lib/textformat';

	type Kind = 'url' | 'text' | 'file';
	let tab = $state<Kind>('url');
	let urls = $state('');
	let text = $state('');
	let fileName = $state('');
	let busy = $state(false);
	let preview = $state<{ recipe: RecipeDraft; warnings: string[]; include: boolean }[]>([]);
	let foodsInFile = $state<Record<string, unknown>[]>([]);
	let errors = $state<string[]>([]);
	let createFoods = $state(true);
	let result = $state<{ created: { id: number; name: string }[]; foodsCreated: string[] } | null>(null);

	async function parse(kind: 'url' | 'text' | 'json' | 'csv', content: string) {
		busy = true;
		errors = [];
		result = null;
		try {
			const res = await api<{ recipes: { recipe: RecipeDraft; warnings: string[] }[]; foods?: Record<string, unknown>[]; errors?: string[] }>('POST', '/api/import/parse', { kind, content });
			preview = res.recipes.map((r) => ({ ...r, include: true }));
			foodsInFile = res.foods ?? [];
			errors = res.errors ?? [];
			if (!preview.length && !errors.length) toast('Aucune recette trouvée', 'error');
		} catch (e) {
			toast((e as Error).message, 'error');
		} finally {
			busy = false;
		}
	}
	async function onFile(e: Event) {
		const f = (e.currentTarget as HTMLInputElement).files?.[0];
		if (!f) return;
		fileName = f.name;
		const content = await f.text();
		const ext = f.name.split('.').pop()?.toLowerCase();
		const kind = ext === 'json' ? 'json' : ext === 'csv' || ext === 'tsv' ? 'csv' : 'text';
		await parse(kind, content);
	}
	async function save() {
		const recipes = preview.filter((p) => p.include).map((p) => p.recipe);
		if (!recipes.length) return;
		busy = true;
		try {
			result = await api('POST', '/api/import/save', { recipes, createFoods, foods: foodsInFile });
			preview = [];
			toast(`${result!.created.length} recette(s) importée(s)`);
		} catch (e) {
			toast((e as Error).message, 'error');
		} finally {
			busy = false;
		}
	}
	const unknownCount = (r: RecipeDraft) => r.ingredients.reduce((n, l) => n + l.options.filter((o) => !o.foodId && !o.recipeId && !o.name?.startsWith('@')).length, 0);

	const example = `# Curry de légumes
> Description facultative
type: plat
portions: 4
actif: 20 min
passif: 30 min
équipement: plaques, mixeur
tags: indien, batch
frigo: 4
congélateur: 90

## Ingrédients
2 oignons
3 c. à soupe huile d'olive
400 ml lait de coco
Protéine: 300 g poulet | 300 g tofu ferme
? coriandre (ciselée)
2 portions @Riz basmati
sel

## Étapes
1. Émincer les oignons…
2. …

## Notes
Texte libre.`;
</script>

<svelte:head><title>Importer · Repas</title></svelte:head>

<h1>Importer des recettes</h1>

<div class="segmented tabs">
	<button class:on={tab === 'url'} onclick={() => (tab = 'url')}>Lien</button>
	<button class:on={tab === 'text'} onclick={() => (tab = 'text')}>Texte</button>
	<button class:on={tab === 'file'} onclick={() => (tab = 'file')}>Fichier</button>
</div>

<div class="card stack">
	{#if tab === 'url'}
		<p class="small muted">Collez un ou plusieurs liens (un par ligne). Fonctionne avec la plupart des sites de recettes (Marmiton, 750g, Cuisine AZ, Ricardo, blogs WordPress…) grâce aux données structurées schema.org.</p>
		<textarea bind:value={urls} rows="4" placeholder="https://…"></textarea>
		<button class="btn primary" disabled={busy || !urls.trim()} onclick={() => parse('url', urls)}>{busy ? 'Lecture…' : 'Lire'}</button>
	{:else if tab === 'text'}
		<p class="small muted">Une ou plusieurs recettes au format texte (chaque recette commence par « # Nom »).</p>
		<textarea class="mono" bind:value={text} rows="14" placeholder={example}></textarea>
		<div class="row">
			<button class="btn primary" disabled={busy || !text.trim()} onclick={() => parse('text', text)}>Analyser</button>
			<button class="btn small ghost" onclick={() => (text = example)}>Insérer un exemple</button>
		</div>
	{:else}
		<p class="small muted">Import en masse : <b>.txt</b> (format texte), <b>.json</b> (format de sauvegarde de l’application) ou <b>.csv</b> (une ligne par recette).</p>
		<input type="file" accept=".txt,.md,.json,.csv,.tsv,text/plain,application/json,text/csv" onchange={onFile} />
		{#if fileName}<p class="small">{fileName}</p>{/if}
	{/if}
</div>

{#each errors as e}<div class="alert error small">{e}</div>{/each}

{#if preview.length}
	<div class="section-title"><h2>Aperçu ({preview.length})</h2></div>
	<div class="stack tight">
		{#each preview as p}
			<div class="card tight">
				<label class="check"><input type="checkbox" bind:checked={p.include} /> <b>{p.recipe.name}</b></label>
				<div class="small muted">
					{p.recipe.ingredients.length} ingrédients · {p.recipe.steps.length} étapes · {p.recipe.servings} portions · {p.recipe.activeMinutes} min actif
				</div>
				{#if unknownCount(p.recipe)}<div class="small">🆕 {unknownCount(p.recipe)} ingrédient(s) inconnu(s)</div>{/if}
				{#if p.warnings.length}
					<details class="small"><summary>{p.warnings.length} remarque(s)</summary><ul>{#each p.warnings as w}<li>{w}</li>{/each}</ul></details>
				{/if}
			</div>
		{/each}
	</div>
	{#if foodsInFile.length}<p class="small muted">Le fichier contient aussi {foodsInFile.length} ingrédient(s) (créés s’ils n’existent pas).</p>{/if}
	<label class="check opt"><input type="checkbox" bind:checked={createFoods} /> Créer automatiquement les ingrédients inconnus (reliés à l’aliment Ciqual le plus proche, marqués « à vérifier »)</label>
	<button class="btn primary block" disabled={busy} onclick={save}>Importer {preview.filter((p) => p.include).length} recette(s)</button>
{/if}

{#if result}
	<div class="card stack">
		<h2>✅ Import terminé</h2>
		<ul class="list">{#each result.created as c}<li><a href="/recettes/{c.id}">{c.name}</a> · <a class="small" href="/recettes/{c.id}/modifier">modifier</a></li>{/each}</ul>
		{#if result.foodsCreated.length}
			<p class="small">{result.foodsCreated.length} ingrédient(s) créé(s) : {result.foodsCreated.join(', ')}. <a href="/ingredients?filtre=verifier">Les vérifier →</a></p>
		{/if}
	</div>
{/if}

<div class="section-title"><h2>Exporter / sauvegarder</h2></div>
<div class="card stack">
	<p class="small muted">Le JSON contient toutes les recettes et tous les ingrédients : il se réimporte tel quel (migration, partage). Le texte est lisible et modifiable.</p>
	<div class="row wrap">
		<a class="btn" href="/api/export?format=json" download>⬇ JSON (recettes + ingrédients)</a>
		<a class="btn" href="/api/export?format=text" download>⬇ Texte</a>
	</div>
	<p class="small muted">La sauvegarde complète contient toute la base (planning, stock, courses, réglages). Pour la restaurer : arrêter l’application et remplacer <code>meals.db</code> dans le dossier de données (supprimer aussi <code>meals.db-wal</code> et <code>meals.db-shm</code> s’ils existent).</p>
	<div class="row wrap">
		<a class="btn" href="/api/backup" download>⬇ Sauvegarde complète (.db)</a>
	</div>
</div>

<details class="card help">
	<summary><b>Aide : formats d’import</b></summary>
	<h3>Texte (.txt)</h3>
	<ul class="small">
		<li>Chaque recette commence par <code># Nom</code>. Lignes <code>clé: valeur</code> ensuite : type, portions, actif, passif, équipement, tags, frigo, congélateur (jours ou « non »), source.</li>
		<li><code>## Ingrédients</code> : une ligne par ingrédient, quantité puis unité (g, kg, ml, cl, l, c. à soupe, c. à café, pincée, boîte, portion…) puis le nom. Sans unité = pièces.</li>
		<li><code>Label: 300 g poulet | 300 g tofu</code> = au choix (le premier par défaut). <code>? …</code> = facultatif. <code>@Nom</code> = une autre recette. <code>(…)</code> = note. Sans quantité = à convenance.</li>
		<li><code>## Étapes</code> : une étape par ligne. <code>## Notes</code> : texte libre. <code>//</code> = commentaire.</li>
	</ul>
	<pre class="mono small">{example}</pre>
	<h3>CSV</h3>
	<p class="small">Une ligne par recette, séparateur <code>;</code> ou <code>,</code>. Colonnes : <code>nom;portions;actif;passif;type;equipement;tags;frigo;congelateur;source;ingredients;etapes;notes</code> (seuls nom et ingredients sont obligatoires). Dans les cellules ingredients et etapes : un élément par ligne (ou séparés par <code> // </code>), même syntaxe que le format texte.</p>
	<h3>JSON</h3>
	<p class="small">Le format de l’export ci-dessus : <code>{'{ "recipes": [ { "name", "servings", "activeMinutes", "passiveMinutes", "ingredients": [ "200 g carottes" ou { "label", "optional", "options": [ { "food" | "recipe", "quantity", "unit", "note" } ] } ], "steps": [...] } ] }'}</code>. Les objets schema.org « Recipe » sont aussi acceptés.</p>
</details>

<style>
	.tabs {
		margin: 0.4rem 0 0.8rem;
	}
	.mono {
		font-family: ui-monospace, 'SF Mono', Menlo, Consolas, monospace;
		font-size: 13px;
	}
	pre {
		white-space: pre-wrap;
		background: var(--surface-2);
		padding: 0.6rem;
		border-radius: 8px;
	}
	code {
		background: var(--surface-2);
		padding: 0 0.25rem;
		border-radius: 4px;
		font-size: 0.85em;
	}
	.opt {
		margin: 0.8rem 0;
		font-size: 0.9rem;
		align-items: flex-start;
	}
	.help {
		margin: 1.2rem 0;
	}
	summary {
		cursor: pointer;
	}
</style>
