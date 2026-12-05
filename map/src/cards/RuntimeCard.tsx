import { Activity } from "lucide-react";
import { useContext, useLayoutEffect, useRef, useState } from "react";
import { isLocalAuthMode } from "@/auth/env";
import styles from "./CardContent.module.css";
import { CardCloseButton, CardContentInteractiveContext, CardTitle } from "./CardTitle";

const runnerOrigin = "http://127.0.0.1:4300";

function LocalServices({ serviceIds }: { serviceIds: string[] }) {
	const frame = useRef<HTMLIFrameElement>(null);
	const [attempt, setAttempt] = useState(0);
	const [connection, setConnection] = useState<"connecting" | "ready" | "unavailable">(
		"connecting",
	);
	const url = new URL("/services", runnerOrigin);
	url.searchParams.set("ids", serviceIds.join(","));

	useLayoutEffect(() => {
		const timeout = window.setTimeout(() => setConnection("unavailable"), 3000);
		const onMessage = (event: MessageEvent<unknown>) => {
			if (
				event.origin === runnerOrigin &&
				event.source === frame.current?.contentWindow &&
				event.data === "scryr-local-runtime-ready"
			) {
				window.clearTimeout(timeout);
				setConnection("ready");
			}
		};
		window.addEventListener("message", onMessage);
		return () => {
			window.clearTimeout(timeout);
			window.removeEventListener("message", onMessage);
		};
	}, [attempt]);

	return (
		<>
			<iframe
				key={attempt}
				ref={frame}
				className={styles.runtimeFrame}
				hidden={connection !== "ready"}
				title="Local service controls"
				src={url.href}
				sandbox="allow-scripts allow-same-origin"
			/>
			{connection === "connecting" && (
				<p className={styles.empty} role="status">
					Connecting to the local runner…
				</p>
			)}
			{connection === "unavailable" && (
				<div className={styles.panel}>
					<p className={styles.empty} role="status">
						Could not connect to the local runner.
					</p>
					<button
						type="button"
						onClick={() => {
							setConnection("connecting");
							setAttempt((current) => current + 1);
						}}
					>
						Retry connection
					</button>
				</div>
			)}
			<div className={styles.links}>
				<a href={runnerOrigin} target="_blank" rel="noreferrer">
					Open local runner
				</a>
			</div>
		</>
	);
}

export function RuntimeCard({ serviceIds }: { serviceIds: string[] }) {
	const interactive = useContext(CardContentInteractiveContext);
	const localHost = ["127.0.0.1", "localhost", "[::1]"].includes(window.location.hostname);

	return (
		<article className={styles.card} aria-label="Runtime">
			<header className={styles.header}>
				<CardTitle>
					<Activity aria-hidden="true" />
					Runtime
				</CardTitle>
				<CardCloseButton />
			</header>
			<div className={styles.sections} inert={!interactive}>
				{isLocalAuthMode && localHost ? (
					<LocalServices key={serviceIds.join(",")} serviceIds={serviceIds} />
				) : (
					<p className={styles.empty}>Open this diagram on localhost to control its services.</p>
				)}
			</div>
		</article>
	);
}
