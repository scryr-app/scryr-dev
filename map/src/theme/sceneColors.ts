import { Color } from "three";
import type { ThemeAttributes } from "./theme";

/** Shared paint roles used by WebGL materials, canvas textures and DOM consumers. */
export function sceneColors({ appearance, console: palette, mode }: ThemeAttributes) {
	const dark = mode === "dark";
	const material = appearance.textures.wall;
	const engraving = {
		ribbed: palette.muted,
		crystal: "#dbd3ff",
		leather: "#d2a95b",
		celestial: "#deb869",
		porcelain: "#1e4d8b",
		sunkenStone: palette.accent,
		velvet: palette.accent,
	}[material];
	return {
		"--scene-material-highlight": "#ffffff",
		"--scene-material-shadow": "#000000",
		"--scene-label-light": "#ffffff",
		"--scene-label-dark": "#000000",
		"--scene-material-neutral": "#ffffff",
		"--scene-card-frame": palette.background,
		"--scene-frame-glow": appearance.lighting.key.color,
		"--scene-connection-label": palette.text,
		"--scene-selection": palette.accent,
		"--scene-error": appearance.cardPalette.error.foreground,
		"--scene-pulse-halo": palette.accent,
		"--scene-pulse-core": dark ? palette.text : palette.keyword,
		"--scene-moving-light": appearance.lighting.fill[0]?.color ?? appearance.lighting.key.color,
		"--scene-sign": appearance.regions.signColor ?? palette.background,
		"--scene-sign-text": appearance.regions.labelColor ?? palette.text,
		"--scene-region": appearance.regions.tint ?? palette.background,
		"--scene-texture-grain": palette.muted,
		"--scene-texture-engraving": engraving,
		"--scene-texture-ornament": palette.accent,
		"--scene-texture-fiber": material === "velvet" ? "#efdeff" : palette.text,
		"--scene-texture-star": palette.text,
		"--scene-texture-star-accent": palette.keyword,
		"--scene-texture-glaze": "#ffffff",
		"--scene-texture-glaze-edge": appearance.textures.card === "seaGlass" ? "#80aaa7" : "#b7b7b7",
		"--scene-texture-glaze-middle": appearance.textures.card === "seaGlass" ? "#d9eeee" : "#eeeeee",
		"--scene-texture-depth":
			material === "velvet" ? "#32183f" : dark ? palette.background : palette.text,
		"--scene-texture-wave": "#99effa",
	};
}

export type SceneColors = ReturnType<typeof sceneColors>;

/** Texture palettes use six-digit sRGB hex, which canvas also accepts with alpha. */
export function translucent(ink: string, opacity: number) {
	return (
		ink +
		Math.round(opacity * 255)
			.toString(16)
			.padStart(2, "0")
	);
}

/** Base paint for the textured block and its flat diagram preview. */
export function blockWallColor(fill: string, brightness: number) {
	return new Color(fill).multiplyScalar(brightness).getStyle();
}

function luminance(color: Color) {
	return 0.2126 * color.r + 0.7152 * color.g + 0.0722 * color.b;
}

/** Keep the preferred ink where it reads against the wall's tinted texture. */
export function sceneLabelColor(
	inks: SceneColors,
	preferred: string,
	surface: string,
	brightness: number,
) {
	const background = luminance(new Color(surface).multiplyScalar(brightness));
	const foreground = luminance(new Color(preferred));
	if ((Math.max(foreground, background) + 0.05) / (Math.min(foreground, background) + 0.05) >= 4.5)
		return preferred;
	return background > 0.179 ? inks["--scene-label-dark"] : inks["--scene-label-light"];
}

/** Separate label edges from lighting and specular highlights on the mesh. */
export function sceneLabelOutline(inks: SceneColors, label: string) {
	return luminance(new Color(label)) > 0.179
		? inks["--scene-label-dark"]
		: inks["--scene-label-light"];
}
