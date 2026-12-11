import { describe, expect, it } from "vite-plus/test";
import { setDiagramThemeSource } from "./diagramThemeSource";

describe("setDiagramThemeSource", () => {
	it("adds a theme only to the selected declaration while preserving comments", () => {
		const source = [
			"from scryr import Diagram",
			"# child = Diagram(title='comment')",
			`example = "child = Diagram(title='string')"`,
			'parent = Diagram(title="Parent", manifests=[record])',
			"child: Diagram = Diagram(  # keep this",
			"    # describes the title",
			'    title="Child",',
			")",
			"",
		].join("\n");

		expect(setDiagramThemeSource(source, "child", "LUMINOUS_CRYSTAL")).toBe(
			source.replace(
				"    # describes the title",
				"    theme=Diagram.Theme.LUMINOUS_CRYSTAL,\n    # describes the title",
			),
		);
	});

	it("replaces the existing theme value through an imported alias", () => {
		const source = [
			"from scryr import (",
			"    Diagram as Layout,",
			")",
			"chosen = (",
			"    Layout(",
			'        title="Map",',
			"        theme =  # keep this comment",
			"        (Layout.Theme.SUNKEN_SANCTUARY),",
			"    )",
			")",
		].join("\n");

		expect(setDiagramThemeSource(source, "chosen", "PORCELAIN_REVERIE")).toBe(
			source.replace("(Layout.Theme.SUNKEN_SANCTUARY)", "Layout.Theme.PORCELAIN_REVERIE"),
		);
	});

	it("uses the qualified constructor and keeps a compact declaration on one line", () => {
		expect(
			setDiagramThemeSource(
				'import scryr as sdk\nchosen = sdk.Diagram(title="Map")',
				"chosen",
				"VELVET_ORACLE",
			),
		).toBe(
			'import scryr as sdk\nchosen = sdk.Diagram(theme=sdk.Diagram.Theme.VELVET_ORACLE, title="Map")',
		);
		expect(setDiagramThemeSource("chosen = Diagram()", "chosen", "VELVET_ORACLE")).toBe(
			"chosen = Diagram(theme=Diagram.Theme.VELVET_ORACLE)",
		);
	});

	it("preserves line endings and indentation", () => {
		expect(
			setDiagramThemeSource(
				'chosen = Diagram(\r\n\ttitle="Map",\r\n)\r\n',
				"chosen",
				"VELVET_ORACLE",
			),
		).toBe('chosen = Diagram(\r\n\ttheme=Diagram.Theme.VELVET_ORACLE,\r\n\ttitle="Map",\r\n)\r\n');
	});

	it("avoids edits to indirect, duplicate, or ambiguous declarations", () => {
		for (const source of [
			"chosen = build_diagram()",
			"chosen = factory().Diagram()",
			"chosen = Diagram()\nchosen = Diagram()",
			"chosen = other = Diagram()",
			"chosen = Diagram(), Diagram()",
			"chosen = Diagram(**options)",
			"chosen = Diagram(theme=\n)",
			"chosen = Diagram(theme='LightningNeon', theme='VelvetOracle')",
			"chosen = Diagram(theme=( # keep this\n    Diagram.Theme.VELVET_ORACLE\n))",
		]) {
			expect(() => setDiagramThemeSource(source, "chosen", "VELVET_ORACLE"), source).toThrow(
				/source editor/,
			);
		}
	});
});
