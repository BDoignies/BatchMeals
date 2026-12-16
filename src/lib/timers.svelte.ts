// Kitchen timers (cooking mode): kept in memory for the page's lifetime, shown by TimerBar in the layout.
import { toast } from './toast.svelte';

export interface Timer {
	id: number;
	label: string;
	endsAt: number;
	total: number;
	done: boolean;
}

export const timers = $state<Timer[]>([]);
export const clock = $state({ now: Date.now() });
let next = 1;
let interval: ReturnType<typeof setInterval> | null = null;

function beep() {
	try {
		const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
		const ac = new Ctx();
		for (let i = 0; i < 3; i++) {
			const osc = ac.createOscillator();
			const gain = ac.createGain();
			osc.frequency.value = 880;
			gain.gain.value = 0.25;
			osc.connect(gain).connect(ac.destination);
			osc.start(ac.currentTime + i * 0.45);
			osc.stop(ac.currentTime + i * 0.45 + 0.25);
		}
		setTimeout(() => ac.close(), 2000);
	} catch {
		/* no audio */
	}
	navigator.vibrate?.([300, 150, 300, 150, 300]);
}

function tick() {
	clock.now = Date.now();
	for (const t of timers) {
		if (!t.done && t.endsAt <= clock.now) {
			t.done = true;
			beep();
			toast(`⏰ ${t.label} : terminé`);
			if ('Notification' in window && Notification.permission === 'granted') {
				try {
					new Notification('Minuteur terminé', { body: t.label });
				} catch {
					/* mobile browsers need a service worker for notifications */
				}
			}
		}
	}
	if (!timers.length && interval) {
		clearInterval(interval);
		interval = null;
	}
}

export function startTimer(label: string, minutes: number) {
	timers.push({ id: next++, label, endsAt: Date.now() + minutes * 60_000, total: minutes * 60_000, done: false });
	if ('Notification' in window && Notification.permission === 'default') Notification.requestPermission().catch(() => {});
	if (!interval) interval = setInterval(tick, 1000);
	tick();
}

export function stopTimer(id: number) {
	const i = timers.findIndex((t) => t.id === id);
	if (i >= 0) timers.splice(i, 1);
}

export function addTime(id: number, minutes: number) {
	const t = timers.find((x) => x.id === id);
	if (!t) return;
	t.endsAt = Math.max(Date.now(), t.endsAt) + minutes * 60_000;
	t.done = false;
	if (!interval) interval = setInterval(tick, 1000);
}

export function remaining(t: Timer, now: number): string {
	const s = Math.max(0, Math.round((t.endsAt - now) / 1000));
	const m = Math.floor(s / 60);
	const h = Math.floor(m / 60);
	const ss = String(s % 60).padStart(2, '0');
	return h ? `${h}:${String(m % 60).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
}
