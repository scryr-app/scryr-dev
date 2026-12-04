// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vite-plus/test";
import { Path } from "./Path";

afterEach(cleanup);

it("copies the exact path without triggering its parent action", async () => {
	const writeText = vi.fn().mockResolvedValue(undefined);
	Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
	render(
		<details>
			<summary>
				<Path path="src/tests/example.test.ts" />
			</summary>
			Details
		</details>,
	);
	const button = screen.getByRole("button", { name: "Copy src/tests/example.test.ts" });
	fireEvent.click(button);
	await waitFor(() =>
		expect(screen.getByRole("button", { name: "Copied src/tests/example.test.ts" })).toBeDefined(),
	);
	expect(writeText).toHaveBeenCalledWith("src/tests/example.test.ts");
	expect(button.closest("details")?.open).toBe(false);
});

it("allows retrying a failed clipboard write", async () => {
	const writeText = vi
		.fn()
		.mockRejectedValueOnce(new Error("Clipboard unavailable"))
		.mockResolvedValue(undefined);
	Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
	render(<Path path="tests/example.ts" />);
	const button = screen.getByRole("button", { name: "Copy tests/example.ts" });
	fireEvent.click(button);
	await waitFor(() => expect(button.title).toBe("Copy failed. Try again."));
	fireEvent.click(button);
	await waitFor(() => expect(button.title).toBe("Copied"));
	expect(writeText).toHaveBeenCalledTimes(2);
});
