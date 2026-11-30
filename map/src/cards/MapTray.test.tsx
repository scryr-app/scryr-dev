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
	const card = screen.getByRole("button", { name: "Diagrams" });
	fireEvent.mouseEnter(card);
	expect(screen.getByText("Diagrams")).toBeDefined();
	fireEvent.mouseLeave(card);
	const camera = screen.getByRole("button", { name: label });
	fireEvent.mouseEnter(camera);
	expect(screen.queryByText("Diagrams")).toBeNull();
	expect(screen.getByText(label)).toBeDefined();
	fireEvent.mouseLeave(camera);
	fireEvent.mouseEnter(screen.getByRole("button", { name: "Select map view" }));
	expect(screen.queryByText(label)).toBeNull();
});

it("offers Info, Diagrams, Builds, Verification, Security, and Performance card categories", () => {
	render(
		<MapTrayProvider>
			<MapTray isPyodideOpen={false} onTogglePyodide={vi.fn()} />
		</MapTrayProvider>,
	);
	expect(screen.getByRole("button", { name: "Info" })).toBeDefined();
	const diagrams = screen.getByRole("button", { name: "Diagrams" });
	fireEvent.click(diagrams);
	expect(diagrams.getAttribute("aria-pressed")).toBe("true");
	const delivery = screen.getByRole("button", { name: "Builds" });
	fireEvent.click(delivery);
	expect(delivery.getAttribute("aria-pressed")).toBe("true");
	const verification = screen.getByRole("button", { name: "Verification" });
	fireEvent.click(verification);
	expect(verification.getAttribute("aria-pressed")).toBe("true");
	const security = screen.getByRole("button", { name: "Security" });
	fireEvent.click(security);
	expect(security.getAttribute("aria-pressed")).toBe("true");
	const performance = screen.getByRole("button", { name: "Performance" });
	fireEvent.click(performance);
	expect(performance.getAttribute("aria-pressed")).toBe("true");
	for (const name of ["GitHub", "Metrics", "CI/CD", "Tests", "Dependencies"]) {
		expect(screen.queryByRole("button", { name })).toBeNull();
	}
});

it("places Diagrams in the former enlarge slot and Enlarge Card at the far right", () => {
	render(
		<MapTrayProvider>
			<MapTray isPyodideOpen={false} onTogglePyodide={vi.fn()} />
		</MapTrayProvider>,
	);
	const buttons = screen.getAllByRole("button");
	const labels = buttons.map((button) => button.getAttribute("aria-label"));
	expect(labels.indexOf("Verification")).toBe(labels.indexOf("Builds") + 1);
	expect(labels.indexOf("Security")).toBe(labels.indexOf("Verification") + 1);
	expect(labels.indexOf("Performance")).toBe(labels.indexOf("Security") + 1);
	expect(labels.indexOf("Diagrams")).toBe(labels.indexOf("Performance") + 1);
	expect(labels.at(-1)).toBe("Enlarge Card");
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
