import { expect, it } from "vite-plus/test";
import { getCardLayout } from "./cardLayout";

it("assigns each declared card one slot in manifest order", () => {
	const cards = [{ content: "Health" }, { content: "Artifacts" }];
	expect(getCardLayout(cards)).toEqual([
		{ content: "Health", zOffset: -0.1 },
		{ content: "Artifacts", zOffset: 0.1 },
	]);
	expect(getCardLayout([])).toEqual([]);
});
