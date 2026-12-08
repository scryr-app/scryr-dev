import { Color } from "three";
import type { ThemeAppearance } from "./appearance";

/** Semantic colors inherited by card DOM roots, including the enlarged view. */
export function cardTokens({ content, cardPalette }: ThemeAppearance) {
	const tokens: Record<string, string> = {
		"--card-text": content.text,
		"--card-muted": content.muted,
		"--card-link": content.link,
		"--card-inset": content.inset,
		"--card-action": cardPalette.action.background,
		"--card-action-text": cardPalette.action.foreground,
		"--metric-series": content.metricSeries ?? content.link,
		"--test-passed": cardPalette.success.foreground,
		"--test-failed": cardPalette.error.foreground,
		"--test-error": cardPalette.alert.foreground,
		"--test-skipped": content.muted,
		"--setting-edge-color": content.link,
	};
	for (const tone of ["success", "info", "alert", "error", "critical"] as const) {
		tokens[`--card-status-${tone}`] = cardPalette[tone].background;
		tokens[`--card-status-${tone}-text`] = cardPalette[tone].foreground;
	}
	return tokens;
}

export function cardSurfaceColor(
	{ textures, cards }: ThemeAppearance,
	blockColor: string,
	cardColor: string,
) {
	const surface = new Color(cards.useBlockColor || textures.paperColor ? blockColor : cardColor);
	if (textures.paperColor) surface.lerp(new Color(textures.paperColor), textures.paperOpacity ?? 1);
	return surface.multiplyScalar(cards.brightness).getStyle();
}
