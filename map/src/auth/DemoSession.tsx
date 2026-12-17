import { type PropsWithChildren, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { trackDemo } from "@/demoAnalytics";
import { GRAPHQL_ENDPOINT } from "@/graphql/client";
import { demoSession } from "./demoSessionStore";
import { loadTurnstile, turnstileSiteKey as sitekey } from "./turnstile";
import styles from "./DemoSession.module.css";

function Challenge({ sitekey }: { sitekey: string }) {
	const container = useRef<HTMLDivElement>(null);
	const [failed, setFailed] = useState(false);
	useEffect(() => {
		if (failed) return;
		const controller = new AbortController();
		const { signal } = controller;
		let widget: string | undefined;
		function fail() {
			if (signal.aborted) return;
			trackDemo("demo_verification_failed");
			setFailed(true);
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
		if (session) trackDemo("demo_access_granted");
		else if (!sitekey) trackDemo("demo_verification_failed");
	}, [session]);
	useEffect(() => {
		if (!session) return;
		const timer = window.setTimeout(() => {
			if (session === demoSession.get()) demoSession.set(null);
		}, session.expiresAt - Date.now());
		return () => window.clearTimeout(timer);
	}, [session]);
	if (session) return children;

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
