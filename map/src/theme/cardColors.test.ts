import { Color } from "three";
import { expect, it } from "vite-plus/test";
import { cardSurfaceColor, cardTokens } from "./cardColors";
import { Theme, ThemePresets } from "./theme";

function luminance(color: string) {
	const { r, g, b } = new Color(color);
	return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

it.each(Object.values(ThemePresets))(
	"$name keeps card text and charts legible on every block",
	(preset) => {
		const theme = new Theme(preset);
		const tokens = cardTokens(theme.appearance);
		for (let index = 0; index < 10; index++) {
			const block = theme.getBlockColorByIndex(index);
			for (const highlight of [0.24, 0.42]) {
				const card = new Color(block)
					.lerp(new Color(theme.cardHighlightColor), highlight)
					.getStyle();
				const surface = luminance(cardSurfaceColor(theme.appearance, block, card));
				for (const [role, minimum] of [
					["--card-text", 4.5],
					["--card-link", 4.5],
					["--card-muted", 4.5],
					["--test-passed", 3],
					["--test-failed", 3],
					["--test-error", 3],
					["--test-skipped", 3],
					["--metric-series", 3],
				] as const) {
					const ink = luminance(tokens[role]);
					expect(
						(Math.max(ink, surface) + 0.05) / (Math.min(ink, surface) + 0.05),
						role,
					).toBeGreaterThanOrEqual(minimum);
				}
			}
		}
	},
);
