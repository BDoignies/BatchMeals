export interface Toast {
	id: number;
	text: string;
	kind: 'info' | 'error';
}

export const toasts = $state<Toast[]>([]);
let next = 1;

export function toast(text: string, kind: 'info' | 'error' = 'info') {
	const id = next++;
	toasts.push({ id, text, kind });
	setTimeout(() => {
		const i = toasts.findIndex((t) => t.id === id);
		if (i >= 0) toasts.splice(i, 1);
	}, kind === 'error' ? 5000 : 2600);
}
