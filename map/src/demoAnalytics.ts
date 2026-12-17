import { isDemoAuthMode } from "@/auth/env";

type DemoEvent =
	| "demo_arrived"
	| "demo_verification_failed"
	| "demo_access_granted"
	| "demo_map_failed"
	| "demo_map_ready"
	| "demo_camera_moved"
	| "demo_card_selected"
	| "demo_child_opened";

// One random ID per page load. Never reuse a verification token or a docs ID.
let visit: string | undefined;
const sent = new Set<DemoEvent>();

export function trackDemo(event: DemoEvent) {
	const token = import.meta.env.VITE_POSTHOG_PROJECT_TOKEN;
	if (!isDemoAuthMode || !token || sent.has(event) || typeof window === "undefined") return;
	if (window.location.hostname !== "scryr.app" || navigator.doNotTrack === "1") return;
	if (
		(event === "demo_camera_moved" || event === "demo_card_selected") &&
		!sent.has("demo_map_ready")
	)
		return;

	try {
		visit ??= crypto.randomUUID();
		sent.add(event);
		void fetch("https://us.i.posthog.com/i/v0/e/", {
			method: "POST",
			credentials: "omit",
			referrerPolicy: "no-referrer",
			keepalive: true,
			body: JSON.stringify({
				api_key: token,
				event,
				timestamp: new Date().toISOString(),
				properties: {
					distinct_id: visit,
					$process_person_profile: false,
					$geoip_disable: true,
					$host: "scryr.app",
					from_docs: /^https:\/\/(www\.)?scryr\.dev\//.test(document.referrer),
				},
			}),
		}).catch(() => {});
	} catch {
		// Browser restrictions or blocked analytics must never interrupt the demo.
	}
}
