// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vite-plus/test";
import { MapTray } from "./MapTray";
import { MapTrayProvider } from "./MapTrayContext";

vi.mock("@/theme/ThemeSwitcher", () => ({ ThemeOptions: () => null }));
afterEach(cleanup);
it.each([
	"Zoom In",
	"Zoom Out",
	"Pan Up",
	"Pan Down",
	"Pan Left",
	"Pan Right",
	"Rotate Up",
	"Rotate Down",
	"Rotate Left",
	"Rotate Right",
])("clears %s rollover when moving through the tray", (label) => {
	render(
		<MapTrayProvider>
			<MapTray isPyodideOpen={false} onTogglePyodide={vi.fn()} />
		</MapTrayProvider>,
	);
	const card = screen.getByRole("button", { name: "Secrets" });
	fireEvent.mouseEnter(card);
	expect(screen.getByText("Secrets")).toBeDefined();
	fireEvent.mouseLeave(card);
	const camera = screen.getByRole("button", { name: label });
	fireEvent.mouseEnter(camera);
	expect(screen.queryByText("Secrets")).toBeNull();
	expect(screen.getByText(label)).toBeDefined();
	fireEvent.mouseLeave(camera);
	fireEvent.mouseEnter(screen.getByRole("button", { name: "Select map view" }));
	expect(screen.queryByText(label)).toBeNull();
});

it("offers all six card types and keeps Enlarge Card at the end of the toolbar", () => {
	render(
		<MapTrayProvider>
			<MapTray isPyodideOpen={false} onTogglePyodide={vi.fn()} />
		</MapTrayProvider>,
	);
	const types = ["Info", "Health", "Vulnerabilities", "Secrets", "Artifacts", "Deployments"];
	const labels = screen.getAllByRole("button").map((button) => button.getAttribute("aria-label"));
	expect(labels.slice(labels.indexOf("Info"), labels.indexOf("Info") + types.length)).toEqual(
		types,
	);
	expect(labels.at(-1)).toBe("Enlarge Card");

	for (const name of types) {
		const button = screen.getByRole("button", { name });
		fireEvent.click(button);
		expect(button.getAttribute("aria-pressed")).toBe("true");
	}
	expect(screen.queryByRole("button", { name: "Diagrams" })).toBeNull();
});

it("offers an enlarge tooltip and lets users enter and cancel card selection", () => {
	render(
		<MapTrayProvider>
			<MapTray isPyodideOpen={false} onTogglePyodide={vi.fn()} />
		</MapTrayProvider>,
	);
	const button = screen.getByRole("button", { name: "Enlarge Card" });
	fireEvent.focus(button);
	expect(screen.getByRole("tooltip").textContent).toBe("Enlarge Card");
	fireEvent.click(button);
	expect(button.getAttribute("aria-pressed")).toBe("true");
	expect(screen.getByRole("status").textContent).toContain("Select a card");
	fireEvent.keyDown(window, { key: "Escape" });
	expect(button.getAttribute("aria-pressed")).toBe("false");
	fireEvent.click(button);
	fireEvent.click(button);
	expect(button.getAttribute("aria-pressed")).toBe("false");
});
