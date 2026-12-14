// @vitest-environment jsdom
import { globSync, readFileSync } from "node:fs";
import { python } from "@codemirror/lang-python";
import { ensureSyntaxTree } from "@codemirror/language";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import { definitionAt, definitionNavigation } from "./definitionNavigation";

const source = [
	'web = Manifest(title="Web", connections=[Connection(target=ManifestRef(identifier="orders-api"))])',
	'api = Manifest(identifier="orders-api", title="Orders API")',
	"diagram = Diagram(manifests=[web, api])",
].join("\n");

function editorState(doc = source) {
	return EditorState.create({ doc, extensions: [python(), definitionNavigation] });
}

describe("same-file definitions", () => {
	it("finds a referenced variable and a forward connection target", () => {
		const state = editorState();
		const target = source.indexOf("api =");
		expect(definitionAt(state, source.lastIndexOf("api") + 1)).toBe(target);
		expect(definitionAt(state, source.indexOf('"orders-api"') + 2)).toBe(target);
	});

	it("navigates to literal manifest references in the SDK and browser samples", () => {
		const files = [...globSync("../manifest/tests/samples/*/index.scry"), "src/pyodide/index.scry"];
		for (const file of files) {
			const doc = readFileSync(file, "utf8").replaceAll("\r\n", "\n");
			const state = editorState(doc);
			// A headless state has no EditorView to finish parsing large files in the background.
			expect(ensureSyntaxTree(state, doc.length, 2000), file).not.toBeNull();
			for (const ref of doc.matchAll(/ManifestRef\(identifier="([^"]+)"/g)) {
				const target = definitionAt(state, ref.index + ref[0].indexOf('"') + 1);
				expect(target, file + " " + ref[1]).not.toBeNull();
				expect(doc.slice(target ?? 0).split("\n)", 1)[0]).toContain(`\n    identifier="${ref[1]}"`);
			}
		}
	});

	it("finds a child diagram by public binding alone", () => {
		const prefix = 'ref = DiagramRef(identifier="child")\nother = Diagram(title="child")\n';
		const pos = prefix.indexOf("child");
		const doc = prefix + 'child: Diagram = Diagram(title="Checkout")';
		expect(definitionAt(editorState(doc), pos)).toBe(doc.indexOf("child:"));
		expect(definitionAt(editorState(prefix), pos)).toBeNull();
		expect(definitionAt(editorState(prefix + "child = Manifest()"), pos)).toBeNull();
		expect(definitionAt(editorState(doc + "\nchild = Diagram()"), pos)).toBeNull();
		expect(definitionAt(editorState(doc.replaceAll("child", "_child")), pos)).toBeNull();
	});

	it("resolves a connection against the current unsaved document", () => {
		const original = editorState();
		const insert = "# Unsaved change\n\n";
		const state = original.update({ changes: { from: 0, insert } }).state;
		expect(definitionAt(state, insert.length + source.indexOf('"orders-api"') + 2)).toBe(
			insert.length + source.indexOf("api ="),
		);
	});

	it("leaves duplicate and missing connection identifiers unresolved", () => {
		const position = source.indexOf('"orders-api"') + 2;
		expect(
			definitionAt(editorState(source + '\nother = Manifest(identifier="orders-api")'), position),
		).toBeNull();
		expect(
			definitionAt(
				editorState(
					source.replace(
						'api = Manifest(identifier="orders-api"',
						'api = Manifest(identifier="other"',
					),
				),
				position,
			),
		).toBeNull();
	});

	it("prefers a stable identifier over a matching title", () => {
		const prefix = 'other = Manifest(title="orders-api")\n';
		const doc = prefix + source;
		const position = prefix.length + source.indexOf('"orders-api"') + 2;
		expect(definitionAt(editorState(doc), position)).toBe(doc.indexOf("api ="));
	});

	it("resolves identifiers from the old label keyword in saved source", () => {
		const legacy = source.replaceAll("identifier=", "label=");
		expect(definitionAt(editorState(legacy), legacy.indexOf('"orders-api"') + 2)).toBe(
			legacy.indexOf("api ="),
		);
	});

	it("falls back to a title and preserves title-based navigation in old sources", () => {
		const position = source.indexOf('"orders-api"') + 2;
		const fallback = source.replace(
			'identifier="orders-api", title="Orders API"',
			'title="orders-api"',
		);
		expect(definitionAt(editorState(fallback), position)).toBe(fallback.indexOf("api ="));

		const legacy = [
			'web = Manifest(name="Web", connections=[Connection(target=ManifestRef(name="API"))])',
			'other = Manifest(identifier="API", title="Other")',
			'api = Manifest(name="API")',
		].join("\n");
		expect(definitionAt(editorState(legacy), legacy.indexOf('"API"') + 2)).toBe(
			legacy.indexOf("api ="),
		);
	});

	it("ignores ordinary strings and keyword argument names", () => {
		const doc = source + '\nlabel = "API"\nManifest(title="api")';
		expect(definitionAt(editorState(doc), doc.lastIndexOf('"api"') + 2)).toBeNull();
		expect(definitionAt(editorState(doc), doc.lastIndexOf("title=") + 1)).toBeNull();
	});
});

describe("definition navigation gestures", () => {
	let view: EditorView | undefined;
	afterEach(() => {
		view?.destroy();
		vi.restoreAllMocks();
	});

	it("jumps to the child diagram in the checked-in example with F12", () => {
		const doc = readFileSync("../manifest/examples/child-diagrams/index.scry", "utf8").replaceAll(
			"\r\n",
			"\n",
		);
		view = new EditorView({ state: editorState(doc), parent: document.body });
		view.dispatch({ selection: { anchor: doc.indexOf('"checkout_detail"') + 2 } });
		view.contentDOM.dispatchEvent(new KeyboardEvent("keydown", { key: "F12", bubbles: true }));
		expect(view.state.selection.main.head).toBe(doc.indexOf("checkout_detail ="));
		expect(view.state.doc.toString()).toBe(doc);
	});

	it("jumps from the cursor with F12 without modifying the draft", () => {
		view = new EditorView({ state: editorState(), parent: document.body });
		view.dispatch({ selection: { anchor: source.lastIndexOf("api") + 1 } });
		const event = new KeyboardEvent("keydown", { key: "F12", bubbles: true, cancelable: true });
		view.contentDOM.dispatchEvent(event);
		expect(event.defaultPrevented).toBe(true);
		expect(view.state.selection.main.head).toBe(source.indexOf("api ="));
		expect(view.state.doc.toString()).toBe(source);
	});

	it("jumps from the modified mouse location even when the cursor is elsewhere", () => {
		view = new EditorView({ state: editorState(), parent: document.body });
		// jsdom has no screen layout. Only substitute the pointer-to-document hit test.
		vi.spyOn(view, "posAtCoords").mockReturnValue(source.indexOf('"orders-api"') + 2);
		const mac = /Mac/.test(navigator.platform);
		const event = new MouseEvent("mousedown", {
			metaKey: mac,
			ctrlKey: !mac,
			button: 0,
			bubbles: true,
			cancelable: true,
		});
		view.contentDOM.dispatchEvent(event);
		expect(event.defaultPrevented).toBe(true);
		expect(view.state.selection.main.head).toBe(source.indexOf("api ="));
		expect(view.state.doc.toString()).toBe(source);
	});
});
