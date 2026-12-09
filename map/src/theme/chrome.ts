import type { ThemeAppearance } from "./appearance";
import type { ConsolePalette } from "./console";

/** Opaque chrome keeps control contrast independent of the 3D scene behind it. */
export function chromeTokens(palette: ConsolePalette, tones: ThemeAppearance["cardPalette"]) {
	return {
		"--background": palette.background,
		"--foreground": palette.text,
		"--popover": palette.background,
		"--popover-foreground": palette.text,
		"--muted-foreground": `color-mix(in srgb, ${palette.muted} 72%, ${palette.text})`,
		"--primary": tones.action.background,
		"--primary-foreground": tones.action.foreground,
		"--accent": `color-mix(in srgb, ${palette.accent} 8%, ${palette.background})`,
		"--accent-foreground": palette.text,
		"--selection-surface": `color-mix(in srgb, ${palette.accent} 14%, ${palette.background})`,
		"--border": `color-mix(in srgb, ${palette.text} 28%, ${palette.background})`,
		"--comparison-divider": `oklab(from ${palette.text} l 0 0)`,
		"--input": palette.muted,
		"--ring": `color-mix(in srgb, ${palette.accent} 78%, ${palette.text})`,
		"--destructive": tones.error.foreground,
		"--destructive-surface": tones.error.background,
		"--warning": tones.alert.foreground,
		"--warning-surface": tones.alert.background,
		"--chrome-shadow": "rgb(0 0 0 / 22%)",
	};
}
