// @vitest-environment jsdom
// @vitest-environment-options {"url":"http://127.0.0.1:3000/"}
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vite-plus/test";
import { RuntimeCard } from "./RuntimeCard";

afterEach(cleanup);

it("opens only the configured local services after the runner identifies its frame", () => {
	const { container } = render(<RuntimeCard serviceIds={["sample-api", "sample-web"]} />);
	const frame = container.querySelector("iframe");
	expect(frame?.src).toBe("http://127.0.0.1:4300/services?ids=sample-api%2Csample-web");

	const announceReady = (origin: string, source: MessageEventSource | null) => {
		act(() => {
			window.dispatchEvent(
				new MessageEvent("message", { origin, source, data: "scryr-local-runtime-ready" }),
			);
		});
	};
	announceReady("http://127.0.0.1:4300", window);
	announceReady("http://127.0.0.1:3000", frame?.contentWindow ?? null);
	expect(screen.getByRole("status").textContent).toContain("Connecting");
	expect(frame?.hidden).toBe(true);

	announceReady("http://127.0.0.1:4300", frame?.contentWindow ?? null);
	expect(frame?.hidden).toBe(false);
	expect(screen.queryByRole("status")).toBeNull();
});
