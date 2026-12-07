// @vitest-environment jsdom
// @vitest-environment-options {"url":"http://127.0.0.1:3000/"}
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vite-plus/test";
import { RuntimeCard } from "./RuntimeCard";

afterEach(() => {
	cleanup();
	vi.unstubAllGlobals();
});

it("shows the declared command and sends only the service ID and action", async () => {
	const service = {
		id: "sample-api",
		name: "Sample API",
		start: ["mise", "run", "api"],
		health: "http://127.0.0.1:8100/ready",
		servicePort: 8000,
	};
	const stopped = {
		id: service.id,
		name: service.name,
		state: "Stopped",
		detail: "No listener",
		canStart: true,
	};
	const fetchRuntime = vi.fn(async (_url: string, init?: RequestInit) =>
		Response.json(init?.method === "POST" ? { ...stopped, state: "Starting" } : [stopped]),
	);
	vi.stubGlobal("fetch", fetchRuntime);
	render(
		<QueryClientProvider client={new QueryClient()}>
			<RuntimeCard serviceIds={[service.id]} services={[service]} />
		</QueryClientProvider>,
	);
	expect(screen.getByText("mise run api")).toBeDefined();
	expect(screen.getByText("8000 → 8100")).toBeDefined();
	expect(screen.getByText("http://127.0.0.1:8100")).toBeDefined();
	expect(await screen.findByRole("button", { name: "Probe Sample API" })).toBeDefined();
	fireEvent.click(await screen.findByRole("button", { name: "Start Sample API" }));
	expect(await screen.findByText("Start requested.")).toBeDefined();
	expect(fetchRuntime).toHaveBeenCalledWith(
		"http://127.0.0.1:4300/api/action",
		expect.objectContaining({ body: JSON.stringify({ id: service.id, action: "start" }) }),
	);
});

it("enables Stop only while the runner owns the service", async () => {
	const ready = {
		id: "sample-api",
		name: "Sample API",
		state: "Ready",
		detail: "HTTP 200",
		canStop: true,
		canRestart: true,
	};
	const fetchRuntime = vi.fn(async (_url: string, init?: RequestInit) =>
		init?.method === "POST"
			? Response.json({
					...ready,
					state: "Stopped",
					detail: "No listener",
					canStop: false,
					canRestart: false,
					canStart: true,
				})
			: Response.json([ready]),
	);
	vi.stubGlobal("fetch", fetchRuntime);
	render(
		<QueryClientProvider client={new QueryClient()}>
			<RuntimeCard serviceIds={[ready.id]} services={[]} />
		</QueryClientProvider>,
	);
	const stop = await screen.findByRole<HTMLButtonElement>("button", { name: "Stop Sample API" });
	expect(stop.disabled).toBe(false);
	fireEvent.click(stop);
	await screen.findByText("Stopped");
	expect(stop.disabled).toBe(true);
	expect(screen.getByRole<HTMLButtonElement>("button", { name: "Start Sample API" }).disabled).toBe(
		false,
	);
	expect(fetchRuntime).toHaveBeenCalledWith(
		"http://127.0.0.1:4300/api/action",
		expect.objectContaining({ body: JSON.stringify({ id: ready.id, action: "stop" }) }),
	);
});

it("copies a TCP service's local address", async () => {
	const service = {
		id: "sample-cache",
		name: "Sample cache",
		start: ["mise", "run", "cache"],
		health: "tcp://[::1]:16379",
		servicePort: 6379,
	};
	const writeText = vi.fn(async () => {});
	const clipboard = Object.getOwnPropertyDescriptor(navigator, "clipboard");
	Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
	vi.stubGlobal(
		"fetch",
		vi.fn(async () => Response.json([])),
	);
	render(
		<QueryClientProvider client={new QueryClient()}>
			<RuntimeCard serviceIds={[service.id]} services={[service]} />
		</QueryClientProvider>,
	);
	expect(screen.getByText("6379 → 16379")).toBeDefined();
	expect(screen.getByText("tcp://[::1]:16379")).toBeDefined();
	fireEvent.click(screen.getByRole("button", { name: "Copy Sample cache local address" }));
	expect(
		await screen.findByRole("button", { name: "Copied Sample cache local address" }),
	).toBeDefined();
	expect(writeText).toHaveBeenCalledWith("tcp://[::1]:16379");
	if (clipboard) Object.defineProperty(navigator, "clipboard", clipboard);
	else Reflect.deleteProperty(navigator, "clipboard");
});
