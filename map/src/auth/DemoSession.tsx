import { type PropsWithChildren, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { GRAPHQL_ENDPOINT } from "@/graphql/client";
import { demoSession } from "./demoSessionStore";
import { runtimeConfig } from "./env";
import styles from "./DemoSession.module.css";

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

function loadTurnstile(): Promise<Turnstile> {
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

function Challenge({ sitekey }: { sitekey: string }) {
	const container = useRef<HTMLDivElement>(null);
	const [failed, setFailed] = useState(false);
	useEffect(() => {
		if (failed) return;
		const controller = new AbortController();
		const { signal } = controller;
		let widget: string | undefined;
		function fail() {
			if (!signal.aborted) setFailed(true);
		}
		async function verify(token: string) {
			try {
				const response = await fetch(new URL("demo/session", GRAPHQL_ENDPOINT), {
					method: "POST",
					headers: { "Content-Type": "application/json" },
					body: JSON.stringify({ token }),
					signal,
				});
				if (!response.ok) return fail();
				const session = await response.json();
				if (
					typeof session.token !== "string" ||
					!session.token ||
					!Number.isFinite(session.expiresIn) ||
					session.expiresIn <= 0
				)
					return fail();
				if (!signal.aborted)
					demoSession.set({
						token: session.token,
						expiresAt: Date.now() + session.expiresIn * 1000,
					});
			} catch {
				fail();
			}
		}
		void loadTurnstile()
			.then((turnstile) => {
				if (!container.current || signal.aborted) return;
				widget = turnstile.render(container.current, {
					sitekey,
					action: "scryr_demo",
					callback: verify,
					"error-callback": fail,
					"expired-callback": fail,
					"timeout-callback": fail,
					retry: "never",
					size: "flexible",
				});
			})
			.catch(fail);
		return () => {
			controller.abort();
			if (widget !== undefined) window.turnstile?.remove(widget);
		};
	}, [sitekey, failed]);

	return failed ? (
		<>
			<p role="alert">Verification failed. Check your connection and try again.</p>
			<button type="button" onClick={() => setFailed(false)}>
				Try again
			</button>
		</>
	) : (
		<>
			<p role="status">Verifying your browser…</p>
			<div ref={container} />
		</>
	);
}

export function DemoSession({ children }: PropsWithChildren) {
	const session = useSyncExternalStore(demoSession.subscribe, demoSession.get);
	useEffect(() => {
		if (!session) return;
		const timer = window.setTimeout(() => {
			if (session === demoSession.get()) demoSession.set(null);
		}, session.expiresAt - Date.now());
		return () => window.clearTimeout(timer);
	}, [session]);
	if (session) return children;

	const sitekey = runtimeConfig?.turnstileSiteKey ?? import.meta.env.VITE_TURNSTILE_SITE_KEY;
	return (
		<main className={styles.screen}>
			<section className={styles.panel}>
				<h1>Scryr demo</h1>
				{sitekey ? (
					<Challenge sitekey={sitekey} />
				) : (
					<p role="alert">Demo verification is unavailable.</p>
				)}
			</section>
		</main>
	);
}
