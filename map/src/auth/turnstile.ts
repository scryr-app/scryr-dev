import { runtimeConfig } from "./env";

export const turnstileSiteKey =
	runtimeConfig?.turnstileSiteKey ?? import.meta.env.VITE_TURNSTILE_SITE_KEY;

interface Turnstile {
	render(
		container: HTMLElement,
		options: {
			sitekey: string;
			action: string;
			callback: (token: string) => void;
			"error-callback": () => void;
			"expired-callback": () => void;
			"timeout-callback": () => void;
			retry: "never";
			size: "flexible";
		},
	): string;
	remove(id: string): void;
}

declare global {
	interface Window {
		turnstile?: Turnstile;
	}
}

let loading: Promise<Turnstile> | undefined;

export function loadTurnstile(): Promise<Turnstile> {
	if (window.turnstile) return Promise.resolve(window.turnstile);
	loading ??= new Promise((resolve, reject) => {
		const script = document.createElement("script");
		script.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
		script.async = true;
		const fail = () => {
			script.remove();
			loading = undefined;
			reject(new Error("Could not load Turnstile."));
		};
		script.onload = () => (window.turnstile ? resolve(window.turnstile) : fail());
		script.onerror = fail;
		document.head.append(script);
	});
	return loading;
}
