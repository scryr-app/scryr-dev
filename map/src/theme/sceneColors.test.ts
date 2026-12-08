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
	const titleContrast = [
		theme.scene["--scene-block-title-background"],
		theme.scene["--scene-block-title-text"],
	].map((color) => luminance(new Color(color)));
	expect(
		(Math.max(...titleContrast) + 0.05) / (Math.min(...titleContrast) + 0.05),
	).toBeGreaterThanOrEqual(4.5);

	for (let i = 0; i < 10; i++) {
		const surface = theme.appearance.regions.signColor ?? theme.getRegionColorByIndex(i);
		const label = sceneLabelColor(
			theme.scene,
			theme.scene["--scene-sign-text"],
			surface,
			wallBrightness,
		);
		const a = luminance(new Color(surface).multiplyScalar(wallBrightness));
		const b = luminance(new Color(label));
		expect((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)).toBeGreaterThanOrEqual(4.5);
	}
});
