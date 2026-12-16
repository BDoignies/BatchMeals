<script lang="ts">
	import { normalize } from '#lib/text';
	import type { PickItem } from '#lib/types';

	let {
		items,
		value = '',
		placeholder = 'Ingrédient ou recette…',
		onpick,
		oncreate,
		allowCreate = true,
		inline = false,
		autofocus = false
	}: {
		items: PickItem[];
		value?: string;
		placeholder?: string;
		onpick: (item: PickItem) => void;
		oncreate?: (name: string) => void;
		allowCreate?: boolean;
		/** Show the results in the page flow instead of a floating menu (inside sheets, which clip it). */
		inline?: boolean;
		autofocus?: boolean;
	} = $props();
	let input = $state<HTMLInputElement>();
	$effect(() => {
		if (autofocus) input?.focus();
	});

	let text = $state(value);
	let open = $state(false);
	let active = $state(0);
	$effect(() => {
		text = value;
	});

	const matches = $derived.by(() => {
		const q = normalize(text);
		if (!q) return [];
		const scored: { item: PickItem; s: number }[] = [];
		for (const it of items) {
			const names = [it.name, ...(it.aliases ?? [])].map(normalize);
			let s = -1;
			for (const n of names) {
				if (n === q) s = Math.max(s, 100);
				else if (n.startsWith(q)) s = Math.max(s, 50 - n.length * 0.1);
				else if (n.includes(q)) s = Math.max(s, 20 - n.length * 0.1);
				else if (q.split(' ').every((w) => n.includes(w))) s = Math.max(s, 10);
			}
			if (s >= 0) scored.push({ item: it, s });
		}
		return scored.sort((a, b) => b.s - a.s).slice(0, 8).map((x) => x.item);
	});
	const exact = $derived(matches.some((m) => normalize(m.name) === normalize(text)));
	const total = $derived(matches.length + (allowCreate && text.trim() && !exact ? 1 : 0));

	function choose(i: number) {
		if (i < matches.length) {
			onpick(matches[i]);
			text = matches[i].name;
		} else if (oncreate) oncreate(text.trim());
		open = false;
	}
	function onkeydown(e: KeyboardEvent) {
		if (!open) return;
		if (e.key === 'ArrowDown') {
			active = (active + 1) % Math.max(1, total);
			e.preventDefault();
		} else if (e.key === 'ArrowUp') {
			active = (active - 1 + total) % Math.max(1, total);
			e.preventDefault();
		} else if (e.key === 'Enter' && total) {
			choose(active);
			e.preventDefault();
		}
	}
</script>

<div class="picker">
	<input
		type="text"
		bind:this={input}
		bind:value={text}
		{placeholder}
		autocomplete="off"
		oninput={() => {
			open = true;
			active = 0;
		}}
		onfocus={() => (open = true)}
		onblur={() => !inline && setTimeout(() => (open = false), 150)}
		{onkeydown}
	/>
	{#if open && total > 0}
		<ul class="menu" class:inline role="listbox">
			{#each matches as m, i}
				<li>
					<button type="button" class:active={i === active} onmousedown={(e) => e.preventDefault()} onclick={() => choose(i)}>
						{m.name}
						{#if m.type === 'recipe'}<span class="chip blue">recette</span>{/if}
					</button>
				</li>
			{/each}
			{#if allowCreate && text.trim() && !exact}
				<li>
					<button type="button" class="create" class:active={active === matches.length} onmousedown={(e) => e.preventDefault()} onclick={() => choose(matches.length)}>
						+ Utiliser « {text.trim()} » (nouvel ingrédient)
					</button>
				</li>
			{/if}
		</ul>
	{/if}
</div>

<style>
	.picker {
		position: relative;
		width: 100%;
	}
	.menu {
		position: absolute;
		z-index: 30;
		top: calc(100% + 4px);
		left: 0;
		right: 0;
		list-style: none;
		margin: 0;
		padding: 4px;
		background: var(--surface);
		border: 1px solid var(--border);
		border-radius: 10px;
		box-shadow: 0 10px 30px rgb(0 0 0 / 15%);
		max-height: 280px;
		overflow-y: auto;
	}
	.menu.inline {
		position: static;
		margin-top: 4px;
		max-height: none;
		box-shadow: none;
	}
	.menu button {
		all: unset;
		box-sizing: border-box;
		width: 100%;
		display: flex;
		justify-content: space-between;
		align-items: center;
		gap: 0.4rem;
		padding: 0.55rem 0.6rem;
		border-radius: 7px;
		cursor: pointer;
		font-size: 0.95rem;
	}
	.menu button.active,
	.menu button:hover {
		background: var(--surface-2);
	}
	.create {
		color: var(--primary);
		font-weight: 600;
	}
</style>
