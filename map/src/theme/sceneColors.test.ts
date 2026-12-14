import { Color } from "three";
import { expect, it } from "vite-plus/test";
import { sceneLabelColor } from "./sceneColors";
import { Theme, ThemePresets } from "./theme";

function luminance(color: Color) {
	return color.r * 0.2126 + color.g * 0.7152 + color.b * 0.0722;
}

it.each(Object.values(ThemePresets))("keeps $name block and sign labels readable", (preset) => {
	const theme = new Theme(preset);
	const { wallBrightness } = theme.appearance.textures;
	for (let i = 0; i < 10; i++) {
		for (const [surface, preferred, brightness] of [
			[theme.getBlockColorByIndex(i), theme.fontColor, wallBrightness],
			[
				theme.appearance.regions.signColor ?? theme.getRegionColorByIndex(i),
				theme.scene["--scene-sign-text"],
				1,
			],
		] as const) {
			const label = sceneLabelColor(theme.scene, preferred, surface, brightness);
			const a = luminance(new Color(surface).multiplyScalar(brightness));
			const b = luminance(new Color(label));
			expect((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)).toBeGreaterThanOrEqual(4.5);
		}
	}
});
