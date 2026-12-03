// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { expect, it } from "vite-plus/test";
import { CardType } from "@/graphql/schema.generated";
import { MapTrayProvider, useMapTray } from "./MapTrayContext";

it("docks a clicked card only on its own block and lets the toolbar reset all blocks", () => {
	const { result } = renderHook(() => useMapTray(), {
		wrapper: MapTrayProvider,
	});

	act(() => result.current.selectCardForBlock("API", CardType.Artifacts));
	expect(result.current.getActiveCardType("API")).toBe(CardType.Artifacts);
	expect(result.current.getActiveCardType("Database")).toBe(CardType.Info);
	expect(result.current.activeCardType).toBe(CardType.Artifacts);

	act(() => result.current.selectCardForBlock("Database", CardType.Health));
	expect(result.current.getActiveCardType("API")).toBe(CardType.Artifacts);
	expect(result.current.getActiveCardType("Database")).toBe(CardType.Health);
	expect(result.current.activeCardType).toBe(CardType.Health);

	act(() => result.current.selectBlock("API", 10));
	expect(result.current.activeCardType).toBe(CardType.Artifacts);
	act(() => result.current.selectBlock("Database", 20));
	expect(result.current.activeCardType).toBe(CardType.Health);

	act(() => result.current.toggleCard(CardType.Secrets));
	expect(result.current.getActiveCardType("API")).toBe(CardType.Secrets);
	expect(result.current.getActiveCardType("Database")).toBe(CardType.Secrets);
	act(() => result.current.toggleCard(CardType.Secrets));
	expect(result.current.getActiveCardType("API")).toBe(CardType.Info);
	expect(result.current.getActiveCardType("Database")).toBe(CardType.Info);
});

it("keeps overview selectable and accepts arbitrary block names", () => {
	const { result } = renderHook(() => useMapTray(), {
		wrapper: MapTrayProvider,
	});
	act(() => result.current.toggleCard(CardType.Artifacts));
	act(() => result.current.selectCardForBlock("__proto__", CardType.Info));
	expect(result.current.getActiveCardType("__proto__")).toBe(CardType.Info);
	expect(result.current.getActiveCardType("toString")).toBe(CardType.Artifacts);
});

it("resets all cards when toggling the card highlighted by a direct selection", () => {
	const { result } = renderHook(() => useMapTray(), {
		wrapper: MapTrayProvider,
	});
	act(() => result.current.selectCardForBlock("API", CardType.Artifacts));
	act(() => result.current.toggleCard(CardType.Artifacts));
	expect(result.current.activeCardType).toBe(CardType.Info);
	expect(result.current.getActiveCardType("API")).toBe(CardType.Info);
	expect(result.current.getActiveCardType("Database")).toBe(CardType.Info);
});

it("tracks hover previews without changing docked cards and restores the selected highlight", () => {
	const { result } = renderHook(() => useMapTray(), {
		wrapper: MapTrayProvider,
	});
	act(() => result.current.selectCardForBlock("API", CardType.Artifacts));
	act(() => result.current.previewCardForBlock("Database", CardType.Health));
	expect(result.current.activeCardType).toBe(CardType.Health);
	expect(result.current.getActiveCardType("API")).toBe(CardType.Artifacts);
	expect(result.current.getActiveCardType("Database")).toBe(CardType.Info);
	expect(result.current.selectedBlock).toBeNull();
	act(() => result.current.previewCardForBlock("Database", CardType.Vulnerabilities));
	act(() => result.current.clearCardPreview("Database", CardType.Health));
	expect(result.current.activeCardType).toBe(CardType.Vulnerabilities);
	act(() => result.current.clearCardPreview("Database", CardType.Vulnerabilities));
	expect(result.current.activeCardType).toBe(CardType.Artifacts);
});
