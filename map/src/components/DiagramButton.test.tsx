// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";
import type { GetScryrMapsQuery } from "@/graphql/generated";
import { selectDiagram } from "@/graphql/diagramNavigation";
import { mapSelectionStore } from "@/graphql/sampleStore";
import { DiagramButton } from "./DiagramButton";

const state = vi.hoisted(() => ({
	local: false,
	demo: false,
	maps: undefined as GetScryrMapsQuery["scryrMaps"] | undefined,
}));
vi.mock("@/auth/env", () => ({
	get isDemoAuthMode() {
		return state.demo;
	},
	get isLocalAuthMode() {
		return state.local;
	},
}));
const maps: GetScryrMapsQuery["scryrMaps"] = [
	{
		id: "calcom",
		key: "calcom",
		scryIdentifier: "calcom",
		name: "Cal.com",
		folderPath: "tests/samples/calcom",
	},
	{
		id: "mern-customer",
		key: "mern/customer",
		scryIdentifier: "mern-customer",
		name: "MERN Customer Path",
		folderPath: "tests/samples/mern",
	},
	{
		id: "mern-ops-upload",
		key: "mern/ops",
		scryIdentifier: "mern-ops",
		name: "MERN Operability",
		folderPath: "tests/samples/mern",
	},
	{
		id: "custom",
		key: "custom",
		scryIdentifier: "custom",
		name: "My service",
		folderPath: "services/api",
	},
	{
		id: "workers",
		key: "workers",
		scryIdentifier: "workers",
		name: "Workers",
		folderPath: "services/api",
		fileName: "workers.scry",
	},
].map((map) => ({
	...map,
	clerkOrgId: "org",
	orgSlug: null,
	theme: null,
	gitCommitSha: null,
	fileName: map.fileName ?? "index.scry",
	updatedAt: "",
	isChildDiagram: map.id === "workers",
}));
vi.mock("@/graphql/generated", () => ({
	useGetScryrMapsQuery: () => ({ data: { scryrMaps: state.maps ?? maps } }),
}));
beforeEach(() => {
	state.local = false;
	state.demo = false;
	state.maps = undefined;
	window.history.replaceState({}, "", "/");
	mapSelectionStore.set({ id: null, key: "" });
});
afterEach(cleanup);

it("opens the cloud customer path and groups diagrams by the full source path", () => {
	render(<DiagramButton />);
	expect(mapSelectionStore.get().id).toBe("mern-customer");
	const trigger = screen.getByRole("button", { name: /MERN Customer Path/ });
	expect(trigger.textContent).toContain("tests/samples/mern/index.scry");
	fireEvent.click(trigger);
	const chooser = within(screen.getByRole("region", { name: "Switch diagram" }));
	expect(chooser.getAllByRole("heading", { name: "tests/samples/mern/index.scry" })).toHaveLength(
		1,
	);
	expect(chooser.getByRole("heading", { name: "services/api/index.scry" })).toBeDefined();
	expect(chooser.queryByRole("heading", { name: "services/api/workers.scry" })).toBeNull();
	expect(
		chooser.getByRole("button", { name: "MERN Customer Path" }).getAttribute("aria-current"),
	).toBe("true");
	fireEvent.click(chooser.getByRole("button", { name: "MERN Operability" }));
	expect(mapSelectionStore.get().id).toBe("mern-ops");
	expect(window.location.search).toBe("?diagram=mern-ops");
	expect(document.activeElement).toBe(trigger);
});

it("matches a whole file by path or individual diagrams by name", () => {
	render(<DiagramButton />);
	const trigger = screen.getByRole("button", { name: /MERN Customer Path/ });
	fireEvent.click(trigger);
	const search = screen.getByRole("searchbox");
	expect(document.activeElement).toBe(search);
	const chooser = within(screen.getByRole("region", { name: "Switch diagram" }));
	fireEvent.change(search, { target: { value: "mern/INDEX.scry" } });
	expect(chooser.getAllByRole("button")).toHaveLength(2);
	fireEvent.change(search, { target: { value: "operability" } });
	expect(chooser.getAllByRole("button")).toHaveLength(1);
	expect(chooser.getByRole("button", { name: "MERN Operability" })).toBeDefined();
	expect(chooser.getByRole("heading", { name: "tests/samples/mern/index.scry" })).toBeDefined();
	fireEvent.change(search, { target: { value: "no-such-diagram" } });
	expect(chooser.getByRole("status").textContent).toBe("No matching diagrams");
	fireEvent.keyDown(search, { key: "Escape" });
	expect(screen.queryByRole("searchbox")).toBeNull();
	expect(document.activeElement).toBe(trigger);
});
it("honors a deep link before the default", () => {
	window.history.replaceState({}, "", "/?diagram=calcom");
	render(<DiagramButton />);
	expect(mapSelectionStore.get().id).toBe("calcom");
});

it.each([true, false])(
	"opens Dev for an unscoped link (unscoped record exists: %s)",
	(hasLegacy) => {
		const legacy = maps[0];
		const dev = { ...legacy, id: "calcom@dev", key: "calcom@dev", scryIdentifier: "calcom@dev" };
		const qa = { ...legacy, id: "calcom@qa", key: "calcom@qa", scryIdentifier: "calcom@qa" };
		state.maps = hasLegacy ? [legacy, dev, qa] : [dev, qa];
		window.history.replaceState({}, "", "/?diagram=calcom");
		render(<DiagramButton />);

		expect(mapSelectionStore.get().id).toBe(dev.scryIdentifier);
		expect(new URLSearchParams(window.location.search).get("diagram")).toBe(dev.scryIdentifier);
		fireEvent.click(screen.getByRole("button", { name: /Cal.com · Dev/ }));
		const chooser = within(screen.getByRole("region", { name: "Switch diagram" }));
		expect(chooser.queryByRole("button", { name: "Cal.com" })).toBeNull();
		fireEvent.click(chooser.getByRole("button", { name: "Cal.com · QA" }));
		expect(mapSelectionStore.get().id).toBe(qa.scryIdentifier);
	},
);
it("preserves an existing selection", () => {
	mapSelectionStore.set({ id: "custom", key: "custom" });
	render(<DiagramButton />);
	expect(mapSelectionStore.get().id).toBe("custom");
});
it("keeps the local diagram default and shows its source file", () => {
	state.local = true;
	render(<DiagramButton />);
	expect(mapSelectionStore.get().id).toBe("calcom");
	fireEvent.click(screen.getByRole("button", { name: /Cal.com/ }));
	expect(screen.getByRole("heading", { name: "tests/samples/calcom/index.scry" })).toBeDefined();
});

it("drills into a child diagram and returns through nested parents", async () => {
	const [, parent, child, detail] = maps;
	render(<DiagramButton />);
	act(() => selectDiagram(child, { map: parent, block: "Orders" }));
	expect(window.location.search).toBe("?diagram=mern-ops");
	expect(mapSelectionStore.get().id).toBe("mern-ops");

	act(() => selectDiagram(detail, { map: child, block: "Workers" }));
	expect(mapSelectionStore.get().id).toBe(detail.id);

	fireEvent.click(screen.getByRole("button", { name: "Back to MERN Operability" }));
	await waitFor(() => expect(mapSelectionStore.get().id).toBe("mern-ops"));
	fireEvent.click(screen.getByRole("button", { name: "Back to MERN Customer Path" }));
	await waitFor(() => expect(mapSelectionStore.get().id).toBe("mern-customer"));
	expect(screen.queryByRole("button", { name: /Back to/ })).toBeNull();
});

it("opens the default root for a pasted child URL and restores a child reached through a card", () => {
	window.history.replaceState({}, "", "/?diagram=workers");
	const view = render(<DiagramButton />);
	expect(mapSelectionStore.get().id).toBe("mern-customer");
	expect(window.location.search).toBe("?diagram=mern-customer");
	act(() => selectDiagram(maps[4], { map: maps[1], block: "Workers" }));
	view.unmount();
	mapSelectionStore.set({ id: null, key: "" });
	render(<DiagramButton />);
	expect(mapSelectionStore.get().id).toBe("workers");
	expect(screen.getByRole("button", { name: "Back to MERN Customer Path" })).toBeDefined();
});

it("defaults demo sessions to Northwind Dev while honoring selected diagrams", () => {
	state.demo = true;
	const northwind = "northwind_commerce_diagram@dev";
	state.maps = [
		...maps,
		{ ...maps[0]!, key: northwind, id: northwind, scryIdentifier: northwind, name: "Northwind" },
	];
	render(<DiagramButton />);
	expect(mapSelectionStore.get().id).toBe(northwind);
	fireEvent.click(screen.getByRole("button", { name: /Northwind/ }));
	fireEvent.click(screen.getByRole("button", { name: /My service/ }));
	expect(mapSelectionStore.get().id).toBe("custom");
});
