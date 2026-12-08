import { globSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, it } from "vite-plus/test";

// Palette definitions own the literal values. UI and scene code consume roles.
const root = fileURLToPath(new URL("../", import.meta.url));
const consumers = globSync("**/*.{css,ts,tsx}", {
	cwd: root,
	exclude: ["theme/**", "**/*.test.*", "**/*.generated.*"],
});

it("keeps literal color values out of Map consumers", () => {
	const literal = /#[\da-f]{3,8}\b|\b(?:rgba?|hsla?|oklch|oklab)\(|\b0x[\da-f]{6}\b/i;
	const violations = consumers.flatMap((path) =>
		readFileSync(new URL(path, new URL("../", import.meta.url)), "utf8")
			.split("\n")
			.flatMap((line, index) => (literal.test(line) ? [`${path}:${index + 1}`] : [])),
	);
	expect(violations).toEqual([]);
});
