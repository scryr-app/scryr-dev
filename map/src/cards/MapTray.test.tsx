// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vite-plus/test";
import { cameraStore, createCameraStore } from "@/camera/cameraStore";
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
	const card = screen.getByRole("button", { name: "Setting" });
	fireEvent.mouseEnter(card);
	expect(screen.getByText("Setting")).toBeDefined();
	fireEvent.mouseLeave(card);
	const camera = screen.getByRole("button", { name: label });
	fireEvent.mouseEnter(camera);
	expect(screen.queryByText("Setting")).toBeNull();
	expect(screen.getByText(label)).toBeDefined();
	fireEvent.mouseLeave(camera);
	fireEvent.mouseEnter(screen.getByRole("button", { name: "Select map view" }));
	expect(screen.queryByText(label)).toBeNull();
});

it("places environment comparison next to focus and sends view changes to both panes", () => {
	const comparisonCamera = createCameraStore();
	const onSelect = vi.fn();
	const primaryView = vi.spyOn(cameraStore, "setTopDownView");
	const primaryIso = vi.spyOn(cameraStore, "setIsometricView");
	const comparisonIso = vi.spyOn(comparisonCamera, "setIsometricView");
	const comparisonView = vi.spyOn(comparisonCamera, "setTopDownView");
	render(
		<MapTrayProvider>
			<MapTray
				isPyodideOpen={false}
				onTogglePyodide={vi.fn()}
				comparisonCamera={comparisonCamera}
				comparison={{ options: ["staging", "prod"], selected: "staging", onSelect }}
			/>
		</MapTrayProvider>,
	);
	const trigger = screen.getByRole("button", { name: "Compare environments" });
	expect(trigger.parentElement?.previousElementSibling?.querySelector("button")?.ariaLabel).toBe(
		"Enlarge Card",
	);
	fireEvent.click(trigger);
	fireEvent.click(screen.getByRole("button", { name: "Prod" }));
	expect(onSelect).toHaveBeenLastCalledWith("prod");
	fireEvent.click(trigger);
	fireEvent.click(screen.getByRole("button", { name: "Remove comparison" }));
	expect(onSelect).toHaveBeenLastCalledWith(undefined);

	fireEvent.click(screen.getByRole("button", { name: "Select map view" }));
	fireEvent.click(screen.getByRole("button", { name: "Top Down" }));
	expect(primaryView).toHaveBeenCalledOnce();
	expect(comparisonView).toHaveBeenCalledOnce();
	fireEvent.click(screen.getByRole("button", { name: "Select map view" }));
	fireEvent.click(screen.getByRole("button", { name: "Isometric" }));
	expect(primaryIso).toHaveBeenCalledOnce();
	expect(comparisonIso).toHaveBeenCalledOnce();
	primaryIso.mockRestore();
	primaryView.mockRestore();
});

it("orders the six primary card controls and keeps Enlarge Card at the end of the toolbar", () => {
	render(
		<MapTrayProvider>
			<MapTray isPyodideOpen={false} onTogglePyodide={vi.fn()} />
		</MapTrayProvider>,
	);
	const types = ["Info", "Runtime", "Setting", "Vulnerabilities", "Tests", "Metrics"];
	const labels = screen.getAllByRole("button").map((button) => button.getAttribute("aria-label"));
	expect(labels.slice(labels.indexOf("Info"), labels.indexOf("Info") + types.length)).toEqual(
		types,
	);
	expect(labels).not.toContain("Artifacts");
	expect(labels).not.toContain("Deployments");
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
