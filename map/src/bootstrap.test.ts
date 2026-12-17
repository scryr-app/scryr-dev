// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vite-plus/test";

vi.mock("./main.tsx", () => ({}));
const trackDemo = vi.hoisted(() => vi.fn());
vi.mock("./demoAnalytics", () => ({ trackDemo }));

afterEach(() => {
	vi.resetModules();
	vi.unstubAllEnvs();
	vi.unstubAllGlobals();
	sessionStorage.clear();
	document.head.querySelectorAll("script").forEach((script) => script.remove());
});

it("shares the in-flight Turnstile request with the demo challenge", async () => {
	vi.stubEnv("VITE_SCRYR_AUTH_MODE", "demo");
	vi.stubEnv("VITE_TURNSTILE_SITE_KEY", "site");
	await import("./bootstrap");
	expect(trackDemo).toHaveBeenCalledWith("demo_arrived");
	const script = document.head.querySelector<HTMLScriptElement>(
		'script[src^="https://challenges.cloudflare.com/turnstile/"]',
	);
	expect(script).toBeTruthy();
	const { loadTurnstile } = await import("./auth/turnstile");
	const pending = loadTurnstile();
	const widget = { render: vi.fn(), remove: vi.fn() };
	vi.stubGlobal("turnstile", widget);
	script?.dispatchEvent(new Event("load"));
	expect(await pending).toBe(widget);
	expect(document.head.querySelectorAll("script")).toHaveLength(1);
});

it.each(["local", "clerk", "demo"])("skips unnecessary verification in %s mode", async (mode) => {
	vi.stubEnv("VITE_SCRYR_AUTH_MODE", mode);
	vi.stubEnv("VITE_TURNSTILE_SITE_KEY", "site");
	if (mode === "demo") {
		sessionStorage.setItem(
			"scryr.demo.session",
			JSON.stringify({ token: "live", expiresAt: Date.now() + 60000 }),
		);
	}
	await import("./bootstrap");
	expect(document.head.querySelector("script")).toBeNull();
});
