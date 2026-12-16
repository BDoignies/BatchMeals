<script lang="ts">
	import Icon from '#lib/components/Icon.svelte';
	import { api } from '#lib/client';

	async function logout(all = false) {
		if (all && !confirm('Déconnecter tous les appareils (y compris celui-ci) ?')) return;
		await api('POST', all ? '/api/logout?all=1' : '/api/logout');
		window.location.href = '/login';
	}
	const links = [
		{ href: '/stock', icon: 'box', label: 'Stock & restes', desc: 'Ce que vous avez, et que cuisiner avec' },
		{ href: '/ingredients', icon: 'carrot', label: 'Ingrédients', desc: 'Nutrition, saisons, poids, paquets' },
		{ href: '/import', icon: 'import', label: 'Importer / exporter', desc: 'Lien, texte, JSON, CSV, sauvegarde' },
		{ href: '/reglages', icon: 'gear', label: 'Réglages', desc: 'Personnes, repas, congélateur, équipement' }
	];
</script>

<svelte:head><title>Plus · Repas</title></svelte:head>
<h1>Plus</h1>
<div class="stack tight">
	{#each links as l}
		<a class="card tight item" href={l.href}>
			<Icon name={l.icon} />
			<span class="grow"><b>{l.label}</b><span class="small muted">{l.desc}</span></span>
			<span class="muted">›</span>
		</a>
	{/each}
	<button class="card tight item logout" onclick={() => logout()}>
		<Icon name="logout" />
		<span class="grow"><b>Se déconnecter</b></span>
	</button>
	<button class="card tight item logout" onclick={() => logout(true)}>
		<Icon name="logout" />
		<span class="grow"><b>Se déconnecter partout</b><span class="small muted">Tous les appareils connectés (téléphone perdu…)</span></span>
	</button>
</div>

<style>
	.item {
		display: flex;
		align-items: center;
		gap: 0.8rem;
		color: var(--text);
		padding: 0.9rem 1rem;
	}
	.item span.grow {
		display: flex;
		flex-direction: column;
	}
	.logout {
		font: inherit;
		text-align: left;
		cursor: pointer;
		color: var(--danger);
	}
</style>
