import IBMPlexSansFont from "@fontsource/ibm-plex-sans/files/ibm-plex-sans-latin-400-normal.woff";
import InterFont from "@fontsource/inter/files/inter-latin-400-normal.woff";
import SourceSerif4Font from "@fontsource/source-serif-4/files/source-serif-4-latin-400-normal.woff";
import PublicSansFont from "@fontsource/public-sans/files/public-sans-latin-400-normal.woff";
import LatoFont from "@fontsource/lato/files/lato-latin-400-normal.woff";
import NunitoSansFont from "@fontsource/nunito-sans/files/nunito-sans-latin-400-normal.woff";
import RobotoSlabFont from "@fontsource/roboto-slab/files/roboto-slab-latin-400-normal.woff";
import { cardTokens } from "./cardColors";
import { chromeTokens } from "./chrome";
import { sceneColors } from "./sceneColors";
import { consoleTokens } from "./console";
import { useSyncExternalStore } from "react";
import {
	celestialAppearance,
	grimoireAppearance,
	industrialAppearance,
	neonAppearance,
	porcelainAppearance,
	sunkenAppearance,
	type ThemeAppearance,
	velvetAppearance,
} from "./appearance";
import {
	type ConsolePalette,
	celestialConsole,
	forestConsole,
	grimoireConsole,
	neonConsole,
	porcelainConsole,
	sunkenConsole,
	velvetConsole,
} from "./console";

// Theme attributes interface
export interface ThemeAttributes {
	id: string;
	name: string;
	description: string;
	mode: DiagramMode;
	appearance: ThemeAppearance;
	console: ConsolePalette;
	blockFills: readonly string[];
	regionFills: readonly string[];

	// Diagram/UI properties
	backgroundColor: string;
	surfaceColor: string;
	fontFace: string;
	labelFont: string;
	labelScale: number;
	fontColor: string;
	blockTitleStyle?: "plain" | "outlined";
}

export type DiagramMode = "light" | "dark";

export class Theme {
	private attributes: ThemeAttributes;
	readonly scene: ReturnType<typeof sceneColors>;

	constructor(attributes: ThemeAttributes) {
		this.attributes = attributes;
		this.scene = sceneColors(attributes);
	}

	get id() {
		return this.attributes.id;
	}
	get name() {
		return this.attributes.name;
	}
	get appearance() {
		return this.attributes.appearance;
	}
	get console() {
		return this.attributes.console;
	}

	getBlockColorByIndex(index: number): string {
		const fills = this.attributes.blockFills;
		return fills[index % fills.length] ?? fills[fills.length - 1];
	}

	getRegionColorByIndex(index: number): string {
		const fills = this.attributes.regionFills;
		return fills[index % fills.length] ?? fills[0];
	}

	// Diagram basics
	get background(): string {
		return this.attributes.backgroundColor;
	}

	get surface(): string {
		return this.attributes.surfaceColor;
	}

	get fontFace(): string {
		return this.attributes.fontFace;
	}

	get labelFont() {
		return this.attributes.labelFont;
	}

	get labelScale() {
		return this.attributes.labelScale;
	}

	get fontColor(): string {
		return this.attributes.fontColor;
	}

	get blockTitleStyle() {
		return this.attributes.blockTitleStyle ?? "outlined";
	}

	get connectionColor(): string {
		return this.appearance.connections.color;
	}

	get diagramMode(): DiagramMode {
		return this.attributes.mode;
	}

	get isDarkDiagram(): boolean {
		return this.attributes.mode === "dark";
	}

	// Additional derived colors for UI elements
	get cardTextColor(): string {
		return this.appearance.content.text;
	}

	get cardMutedTextColor() {
		return this.appearance.content.muted;
	}
	get cardLinkColor() {
		return this.appearance.content.link;
	}
	get cardInsetColor() {
		return this.appearance.content.inset;
	}

	get cardHighlightColor(): string {
		return this.scene["--scene-material-highlight"];
	}

	get innerWallColor(): string {
		return this.scene["--scene-material-highlight"];
	}

	get errorColor(): string {
		return this.scene["--scene-error"];
	}

	toCSSVariables(): Record<string, string> {
		return {
			...chromeTokens(this.console, this.appearance.cardPalette),
			...cardTokens(this.appearance),
			...consoleTokens(this.console),
			...this.scene,
			...Object.fromEntries(
				this.attributes.blockFills.map((fill, index) => [`--block-fill-${index + 1}`, fill]),
			),
			...Object.fromEntries(
				this.attributes.regionFills.map((fill, index) => [`--region-fill-${index + 1}`, fill]),
			),
			"--scene-connection": this.connectionColor,
			"--scene-floor-even": this.appearance.floor.tiles[0],
			"--scene-floor-odd": this.appearance.floor.tiles[1],
			"--scene-grid-major": this.appearance.floor.gridMajor,
			"--scene-grid-minor": this.appearance.floor.gridMinor,
			"--scene-light-sky": this.appearance.lighting.hemisphere.sky,
			"--scene-light-ground": this.appearance.lighting.hemisphere.ground,
			"--scene-light-key": this.appearance.lighting.key.color,
			...Object.fromEntries(
				this.appearance.lighting.fill.map((light, i) => [
					`--scene-light-fill-${i + 1}`,
					light.color,
				]),
			),
			...Object.fromEntries(
				this.appearance.lighting.reflections.map((light, i) => [
					`--scene-light-reflection-${i + 1}`,
					light.color,
				]),
			),
			...Object.fromEntries(
				Object.entries({
					"--scene-paper": this.appearance.textures.paperColor,
					"--scene-wall-sheen": this.appearance.walls.sheenColor,
					"--scene-inner-wall-sheen": this.appearance.innerWalls.sheenColor,
					"--scene-card-sheen": this.appearance.cards.sheenColor,
				}).filter((entry): entry is [string, string] => typeof entry[1] === "string"),
			),
			"--diagram-background": this.background,
			"--diagram-surface": this.surface,
			"--card-background": this.surface,
			"--diagram-font": this.fontFace,
			"--diagram-label": this.fontColor,
		};
	}
}

const originalPalette = {
	// Colors for blocks, warm autumn palette with rich earthy tones
	blockFills: [
		"#D4652A",
		"#5B8095",
		"#E8A630",
		"#6B8C3F",
		"#6B574A",
		"#9E3B30",
		"#CC5566",
		"#8A9E6A",
		"#C47A3A",
		"#B5451B",
	],

	// Region colors - warm light pastel tones
	regionFills: [
		"#F5CDB4",
		"#F2B89A",
		"#EDD0A8",
		"#C8E6A0",
		"#F0DFC0",
		"#F2C9A0",
		"#F5B8B8",
		"#EDB8C8",
		"#B8E0D8",
		"#F5ECD0",
	],

	// Diagram basics
	backgroundColor: "#FFFBF5", // Warm cream
	surfaceColor: "#FFF0E6", // Light peach
	fontColor: "#FFFFFF", // Pure white
};

export const ThemePresets = {
	IndustrialForest: {
		...originalPalette,
		id: "IndustrialForest",
		name: "Industrial Forest",
		fontFace: '"IBM Plex Sans", system-ui, sans-serif',
		labelFont: IBMPlexSansFont,
		labelScale: 1,
		description: "Textured blocks and soft daylight",
		mode: "light",
		appearance: industrialAppearance,
		console: forestConsole,
		blockTitleStyle: "plain",
	},
	LightningNeon: {
		...originalPalette,
		id: "LightningNeon",
		name: "Luminous Crystal",
		fontFace: '"Inter", system-ui, sans-serif',
		labelFont: InterFont,
		labelScale: 0.97,
		description: "Dark crystal and luminous edges",
		mode: "dark",
		appearance: neonAppearance,
		console: neonConsole,
		blockTitleStyle: "plain",
		backgroundColor: "#080611",
		surfaceColor: "#111827",
	},
	ScholarsGrimoire: {
		...originalPalette,
		id: "ScholarsGrimoire",
		name: "Scholarly Grimoire",
		fontFace: '"Source Serif 4", system-ui, sans-serif',
		labelFont: SourceSerif4Font,
		labelScale: 1.06,
		description: "Parchment, leather and candlelight",
		mode: "dark",
		appearance: grimoireAppearance,
		console: grimoireConsole,
		backgroundColor: "#191611",
		surfaceColor: "#2b2118",
		fontColor: "#fff0cf",
		blockFills: [
			"#985f4c",
			"#4d727b",
			"#947846",
			"#5c704f",
			"#75604b",
			"#96603d",
			"#875361",
			"#75815b",
			"#8a6649",
			"#8a4c50",
		],
		regionFills: [
			"#b79d70",
			"#ad987a",
			"#a8a28a",
			"#a2aa8a",
			"#c0a271",
			"#b39a77",
			"#b09483",
			"#a99891",
			"#94a399",
			"#c4b18b",
		],
	},
	CelestialObservatory: {
		...originalPalette,
		id: "CelestialObservatory",
		name: "Celestial Observatory",
		fontFace: '"Public Sans", system-ui, sans-serif',
		labelFont: PublicSansFont,
		labelScale: 1,
		description: "Brass instruments beneath a moving starfield",
		mode: "dark",
		appearance: celestialAppearance,
		console: celestialConsole,
		blockTitleStyle: "plain",
		backgroundColor: "#030a18",
		surfaceColor: "#0b1830",
		fontColor: "#f5efd8",
		blockFills: [
			"#ad8355",
			"#4e83b2",
			"#e0c170",
			"#6389a7",
			"#70798b",
			"#9c5d72",
			"#c78891",
			"#88a2ae",
			"#d3a45f",
			"#bd8550",
		],
		regionFills: [
			"#172b4c",
			"#1d3556",
			"#263b57",
			"#193f4e",
			"#3b3548",
			"#4b3d45",
			"#373657",
			"#253b5b",
			"#1f4558",
			"#403d52",
		],
	},
	PorcelainReverie: {
		...originalPalette,
		id: "PorcelainReverie",
		name: "Porcelain Reverie",
		fontFace: '"Lato", system-ui, sans-serif',
		labelFont: LatoFont,
		labelScale: 1.02,
		description: "Cobalt-painted porcelain with golden kintsugi",
		mode: "light",
		appearance: porcelainAppearance,
		console: porcelainConsole,
		backgroundColor: "#f8f4ea",
		surfaceColor: "#fffaf0",
		fontColor: "#183a67",
		blockFills: [
			"#24528d",
			"#49779c",
			"#c5a04f",
			"#5e8292",
			"#777c85",
			"#82617e",
			"#b77975",
			"#799b91",
			"#527aae",
			"#315f9d",
		],
		regionFills: [
			"#e9edf1",
			"#e7e5e2",
			"#f1e8d8",
			"#e1ece7",
			"#f2e9d1",
			"#e8e1d7",
			"#f0e0df",
			"#e8e0eb",
			"#deebec",
			"#f1ecdf",
		],
	},
	SunkenSanctuary: {
		...originalPalette,
		id: "SunkenSanctuary",
		name: "Sunken Sanctuary",
		fontFace: '"Nunito Sans", system-ui, sans-serif',
		labelFont: NunitoSansFont,
		labelScale: 1.03,
		description: "Ocean blues, sea-glass cards and a still seabed",
		mode: "dark",
		appearance: sunkenAppearance,
		console: sunkenConsole,
		backgroundColor: "#031d37",
		surfaceColor: "#084764",
		fontColor: "#e5f2e9",
		blockFills: [
			"#39a9a0",
			"#4f91bd",
			"#8cddd9",
			"#28a99e",
			"#7e82a8",
			"#527dc7",
			"#72cddc",
			"#79bda7",
			"#427ac2",
			"#2995bc",
		],
		regionFills: [
			"#286f78",
			"#347f91",
			"#267b9e",
			"#2b8b78",
			"#388eaa",
			"#396e9f",
			"#4e7eae",
			"#3f7896",
			"#2c8e91",
			"#3996a0",
		],
	},
	VelvetOracle: {
		...originalPalette,
		id: "VelvetOracle",
		name: "Velvet Oracle",
		fontFace: '"Roboto Slab", system-ui, sans-serif',
		labelFont: RobotoSlabFont,
		labelScale: 0.99,
		description: "Deep plum velvet, lavender, and warm gold accents",
		mode: "light",
		appearance: velvetAppearance,
		console: velvetConsole,
		backgroundColor: "#eee6f4",
		surfaceColor: "#faf5ff",
		fontColor: "#32183f",
		blockFills: [
			"#b38a3f",
			"#796092",
			"#9270b5",
			"#68416f",
			"#8d769b",
			"#cfad65",
			"#86516e",
			"#b69bca",
			"#713b79",
			"#54245f",
		],
		regionFills: [
			"#d8c0df",
			"#e0cde9",
			"#cec2e5",
			"#d9c8df",
			"#eadcbb",
			"#e3cda1",
			"#dec1d1",
			"#e3d4ef",
			"#d2c7e2",
			"#ddd0e5",
		],
	},
} satisfies Record<string, ThemeAttributes>;
export type ThemeId = keyof typeof ThemePresets;
export const defaultDiagramTheme: ThemeId = "LightningNeon";

export function diagramThemeId(theme: string | null | undefined): ThemeId {
	return theme && Object.hasOwn(ThemePresets, theme) ? (theme as ThemeId) : defaultDiagramTheme;
}

/** Old palettes and brightness settings migrate into one complete theme. */
export function resolveThemeId(selected: string | null, legacyMode: string | null): ThemeId {
	if (selected && Object.hasOwn(ThemePresets, selected)) return selected as ThemeId;
	if (legacyMode === "dark") return "LightningNeon";
	if (legacyMode === "light") return "IndustrialForest";
	return selected && ["SteelBlue", "IndustryOcean", "VibrantRainbow"].includes(selected)
		? "LightningNeon"
		: defaultDiagramTheme;
}
function readInitialTheme(): ThemeId {
	try {
		if (typeof window !== "undefined")
			return resolveThemeId(
				window.localStorage.getItem("selectedTheme"),
				window.localStorage.getItem("diagramMode"),
			);
	} catch {
		/* Storage may be disabled; the default still renders. */
	}
	return defaultDiagramTheme;
}
export let currentTheme = new Theme(ThemePresets[readInitialTheme()]);
const listeners = new Set<() => void>();
export function subscribeTheme(listener: () => void) {
	listeners.add(listener);
	return () => {
		listeners.delete(listener);
	};
}
export function getTheme() {
	return currentTheme;
}
export function useTheme() {
	return useSyncExternalStore(subscribeTheme, getTheme, getTheme);
}

export function setThemePreset(id: ThemeId): void {
	try {
		window.localStorage.setItem("selectedTheme", id);
		window.localStorage.removeItem("diagramMode");
	} catch {
		/* Theme switching also works without persistent storage. */
	}
	applyThemePreset(id);
}

export function applyThemePreset(id: ThemeId): void {
	if (currentTheme.id === id) return;
	currentTheme = new Theme(ThemePresets[id]);
	for (const listener of listeners) listener();
}

let previousTokens: Record<string, string> = {};

export function applyDocumentTheme() {
	const root = document.documentElement;
	root.style.colorScheme = currentTheme.diagramMode;
	const tokens = currentTheme.toCSSVariables();
	document
		.querySelector('meta[name="theme-color"]')
		?.setAttribute("content", tokens["--background"]);
	for (const name of Object.keys(previousTokens)) {
		if (!(name in tokens)) root.style.removeProperty(name);
	}
	previousTokens = tokens;
	for (const [name, value] of Object.entries(tokens)) {
		root.style.setProperty(name, value);
	}
}
