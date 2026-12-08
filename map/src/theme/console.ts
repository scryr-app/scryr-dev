/** Console ink and surfaces belong to the full diagram theme. */
export interface ConsolePalette {
	background: string;
	panel: string;
	text: string;
	muted: string;
	comment: string;
	keyword: string;
	string: string;
	number: string;
	type: string;
	function: string;
	operator: string;
	accent: string;
	selection: string;
	activeLine: string;
}

/** Three percent transparent ink, without fading editor surfaces or selection. */
export function consoleTextColor(hex: string): string {
	const value = Number.parseInt(hex.slice(1), 16);
	return `rgba(${(value >> 16) & 255}, ${(value >> 8) & 255}, ${value & 255}, 0.97)`;
}

export const forestConsole: ConsolePalette = {
	background: "#f7f4e9",
	panel: "rgba(247,244,233,0.92)",
	text: "#293a2e",
	muted: "#515c4f",
	comment: "#515d43",
	keyword: "#87472f",
	string: "#3b622b",
	number: "#7e4f20",
	type: "#306069",
	function: "#675338",
	operator: "#4d5d52",
	accent: "#386245",
	selection: "rgba(90,130,68,0.22)",
	activeLine: "rgba(90,130,68,0.07)",
};

export const neonConsole: ConsolePalette = {
	background: "#141020",
	panel: "rgba(20,16,32,0.9)",
	text: "#e9e1ff",
	muted: "#a89cc0",
	comment: "#a89db8",
	keyword: "#ce9eff",
	string: "#9edbd1",
	number: "#f4bf8b",
	type: "#91d7f2",
	function: "#b6bcff",
	operator: "#d8b4ef",
	accent: "#c3a0ff",
	selection: "rgba(177,126,242,0.26)",
	activeLine: "rgba(177,126,242,0.08)",
};

export const grimoireConsole: ConsolePalette = {
	background: "#272119",
	panel: "rgba(39,33,25,0.92)",
	text: "#f3e5c8",
	muted: "#c5b599",
	comment: "#b4bb9b",
	keyword: "#e4bb7e",
	string: "#bdcc9c",
	number: "#e2aa95",
	type: "#a9c8c4",
	function: "#ddc69b",
	operator: "#cbb7d8",
	accent: "#e2c084",
	selection: "rgba(207,173,105,0.24)",
	activeLine: "rgba(207,173,105,0.08)",
};

export const celestialConsole: ConsolePalette = {
	background: "#071225",
	panel: "rgba(7,18,37,0.93)",
	text: "#edf2e7",
	muted: "#98a8c1",
	comment: "#9aa8bd",
	keyword: "#e7c77f",
	string: "#a8d7cf",
	number: "#e8ad78",
	type: "#9dbde8",
	function: "#d9c990",
	operator: "#bac9dc",
	accent: "#d8b66d",
	selection: "rgba(216,182,109,0.24)",
	activeLine: "rgba(130,160,204,0.09)",
};

export const porcelainConsole: ConsolePalette = {
	background: "#fffaf0",
	panel: "rgba(255,250,240,0.94)",
	text: "#17385f",
	muted: "#515d6c",
	comment: "#535e55",
	keyword: "#1f5592",
	string: "#3a6354",
	number: "#7e5324",
	type: "#2e5f85",
	function: "#7a4d72",
	operator: "#6d5830",
	accent: "#725828",
	selection: "rgba(37,91,148,0.18)",
	activeLine: "rgba(37,91,148,0.055)",
};

export const sunkenConsole: ConsolePalette = {
	background: "#09343b",
	panel: "rgba(9,52,59,0.93)",
	text: "#e1f3eb",
	muted: "#a2c6c0",
	comment: "#a5c8b1",
	keyword: "#e1b892",
	string: "#8fe0bd",
	number: "#efbd80",
	type: "#80cbea",
	function: "#ddb5c7",
	operator: "#b4c8df",
	accent: "#83dfd0",
	selection: "rgba(91,190,175,0.22)",
	activeLine: "rgba(91,190,175,0.075)",
};

export const velvetConsole: ConsolePalette = {
	background: "#fcf8ff",
	panel: "rgba(252,248,255,0.94)",
	text: "#32183f",
	muted: "#6c5678",
	comment: "#6a5775",
	keyword: "#713b79",
	string: "#705385",
	number: "#785a22",
	type: "#6e5191",
	function: "#54245f",
	operator: "#725b30",
	accent: "#77591e",
	selection: "rgba(146,112,181,0.2)",
	activeLine: "rgba(146,112,181,0.075)",
};

export function consoleTokens(palette: ConsolePalette) {
	return {
		"--editor-background": palette.background,
		"--editor-panel": palette.panel,
		"--editor-text": consoleTextColor(palette.text),
		"--editor-muted": consoleTextColor(palette.muted),
		"--editor-comment": consoleTextColor(palette.comment),
		"--editor-keyword": consoleTextColor(palette.keyword),
		"--editor-string": consoleTextColor(palette.string),
		"--editor-number": consoleTextColor(palette.number),
		"--editor-type": consoleTextColor(palette.type),
		"--editor-function": consoleTextColor(palette.function),
		"--editor-operator": consoleTextColor(palette.operator),
		"--editor-accent": palette.accent,
		"--editor-selection": palette.selection,
		"--editor-active-line": palette.activeLine,
	};
}
