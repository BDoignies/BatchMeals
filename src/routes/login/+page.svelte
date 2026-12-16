<script lang="ts">
	import { page } from '$app/state';

	let password = $state('');
	let error = $state('');
	let busy = $state(false);

	async function submit(e: SubmitEvent) {
		e.preventDefault();
		busy = true;
		error = '';
		try {
			const res = await fetch('/api/login', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ password })
			});
			if (!res.ok) {
				error = (await res.json().catch(() => ({}))).message ?? 'Erreur';
				return;
			}
			const next = page.url.searchParams.get('next');
			window.location.href = next && next.startsWith('/') && !next.startsWith('//') ? next : '/';
		} finally {
			busy = false;
		}
	}
</script>

<svelte:head><title>Connexion · Repas</title></svelte:head>

<div class="wrap">
	<form class="card" onsubmit={submit}>
		<div class="logo">🥕</div>
		<h1>Repas</h1>
		<p class="muted">Planificateur de repas</p>
		<div class="field">
			<label for="pw">Mot de passe</label>
			<!-- svelte-ignore a11y_autofocus -->
			<input id="pw" type="password" autocomplete="current-password" bind:value={password} autofocus required />
		</div>
		{#if error}<div class="alert error">{error}</div>{/if}
		<button class="btn primary block" disabled={busy || !password}>{busy ? 'Connexion…' : 'Se connecter'}</button>
	</form>
</div>

<style>
	.wrap {
		min-height: 100dvh;
		display: grid;
		place-items: center;
		padding: 1rem;
	}
	form {
		width: min(380px, 100%);
		display: flex;
		flex-direction: column;
		gap: 0.9rem;
		text-align: center;
		padding: 2rem 1.5rem;
	}
	.field {
		text-align: left;
	}
	.logo {
		font-size: 3rem;
	}
	h1 {
		margin: 0;
	}
	p {
		margin: -0.6rem 0 0.4rem;
	}
</style>
