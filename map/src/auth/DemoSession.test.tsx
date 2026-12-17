// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { StrictMode } from "react";
import { afterEach, expect, it, vi } from "vite-plus/test";
import { graphqlFetcher } from "@/graphql/client";
import { DemoSession } from "./DemoSession";
import { demoSession } from "./demoSessionStore";

const trackDemo = vi.hoisted(() => vi.fn());
vi.mock("@/demoAnalytics", () => ({ trackDemo }));

vi.mock("./env", () => ({
	isDemoAuthMode: true,
	isLocalAuthMode: false,
	runtimeConfig: { turnstileSiteKey: "site", graphqlEndpoint: "https://api.example.com/graphql" },
}));

afterEach(() => {
	cleanup();
	demoSession.set(null);
	vi.unstubAllGlobals();
	vi.useRealTimers();
});

it("verifies before showing maps, retries failed verification and rechecks rejected sessions", async () => {
	const widget = vi.fn<NonNullable<Window["turnstile"]>["render"]>().mockReturnValue("widget");
	const remove = vi.fn();
	vi.stubGlobal("turnstile", { render: widget, remove });
	const fetch = vi
		.fn()
		.mockResolvedValueOnce(new Response(null, { status: 403 }))
		.mockResolvedValueOnce(Response.json({ token: "session", expiresIn: 1800 }))
		.mockResolvedValueOnce(new Response(null, { status: 401 }));
	vi.stubGlobal("fetch", fetch);
	render(
		<StrictMode>
			<DemoSession>Map</DemoSession>
		</StrictMode>,
	);
	await waitFor(() => expect(widget).toHaveBeenCalledTimes(1));
	expect(screen.queryByText("Map")).toBeNull();
	const options = widget.mock.calls[0]![1];
	expect(options).toMatchObject({ sitekey: "site", action: "scryr_demo" });
	options.callback("failed-challenge");
	fireEvent.click(await screen.findByRole("button", { name: "Try again" }));
	await waitFor(() => expect(widget).toHaveBeenCalledTimes(2));
	widget.mock.calls[1]![1].callback("challenge");
	expect(await screen.findByText("Map")).toBeDefined();
	expect(fetch.mock.calls[1]![0].href).toBe("https://api.example.com/demo/session");
	expect(JSON.parse(fetch.mock.calls[1]![1].body)).toEqual({ token: "challenge" });
	expect(remove).toHaveBeenCalledTimes(2);
	await act(async () => {
		await expect(graphqlFetcher("{health}")()).rejects.toThrow(/401/);
	});
	expect(fetch.mock.calls[2]![1].headers.Authorization).toBe("Bearer session");
	expect(screen.queryByText("Map")).toBeNull();
	expect(demoSession.get()).toBeNull();
	expect(widget).toHaveBeenCalledTimes(3);
	expect(trackDemo).toHaveBeenCalledWith("demo_verification_failed");
	expect(trackDemo).toHaveBeenCalledWith("demo_access_granted");
});

it("expires a demo even if the visitor is idle", async () => {
	vi.useFakeTimers();
	vi.stubGlobal("turnstile", { render: vi.fn(), remove: vi.fn() });
	demoSession.set({ token: "live", expiresAt: Date.now() + 1000 });
	render(<DemoSession>Map</DemoSession>);
	expect(screen.getByText("Map")).toBeDefined();
	await act(async () => vi.advanceTimersByTimeAsync(1000));
	expect(screen.queryByText("Map")).toBeNull();
	expect(screen.getByRole("status")).toBeDefined();
});
