// @vitest-environment jsdom
import { expect, it } from "vite-plus/test";
import { chromeTokens } from "./chrome";
import { ThemePresets } from "./theme";

function luminance(cssColor: string) {
	const sample = document.createElement("span");
	sample.style.color = cssColor;
	document.body.append(sample);
	const color = getComputedStyle(sample).color;
	sample.remove();
	const scale = color.startsWith("color(srgb ") ? 1 : 255;
	const [red, green, blue] = (color.match(/[\d.]+/g) ?? []).map((part) => {
		const channel = Number(part) / scale;
		return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
	});
	return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

it.each(Object.values(ThemePresets))("$name preserves contrast across control states", (theme) => {
	const tokens = chromeTokens(theme.console, theme.appearance.cardPalette);
	type Token = keyof typeof tokens;
	function check(foreground: Token, background: Token, minimum: number) {
		const first = luminance(tokens[foreground]);
		const second = luminance(tokens[background]);
		const contrast = (Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05);
		expect(contrast, `${foreground} on ${background}`).toBeGreaterThanOrEqual(minimum);
	}
	for (const surface of ["--popover", "--accent", "--selection-surface"] as const) {
		check("--foreground", surface, 4.5);
		check("--muted-foreground", surface, 4.5);
		check("--ring", surface, 3);
		check("--input", surface, 3);
	}
	check("--primary-foreground", "--primary", 4.5);
	check("--warning", "--warning-surface", 4.5);
	check("--destructive", "--destructive-surface", 4.5);
});
