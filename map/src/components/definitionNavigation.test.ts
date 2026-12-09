// @vitest-environment jsdom
import { python } from "@codemirror/lang-python";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import { definitionAt, definitionNavigation } from "./definitionNavigation";

const source = [
	'web = Manifest(name="Web", connections=[Connection(target=ManifestRef(name="API"))])',
	'api = Manifest(name="API")',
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
		expect(definitionAt(state, source.indexOf('"API"') + 2)).toBe(target);
	});

	it("resolves a connection against the current unsaved document", () => {
		const original = editorState();
		const insert = "# Unsaved change\n\n";
		const state = original.update({ changes: { from: 0, insert } }).state;
		expect(definitionAt(state, insert.length + source.indexOf('"API"') + 2)).toBe(
			insert.length + source.indexOf("api ="),
		);
	});

	it("leaves duplicate and missing connection names unresolved", () => {
		const position = source.indexOf('"API"') + 2;
		expect(
			definitionAt(editorState(source + '\nother = Manifest(name="API")'), position),
		).toBeNull();
		expect(
			definitionAt(
				editorState(source.replace('api = Manifest(name="API")', 'api = Manifest(name="Other")')),
				position,
			),
		).toBeNull();
	});

	it("ignores ordinary strings and keyword argument names", () => {
		const doc = source + '\nname = "API"\nManifest(name="api")';
		expect(definitionAt(editorState(doc), doc.lastIndexOf('"api"') + 2)).toBeNull();
		expect(definitionAt(editorState(doc), doc.lastIndexOf("name=") + 1)).toBeNull();
	});
});

describe("definition navigation gestures", () => {
	let view: EditorView | undefined;
	afterEach(() => {
		view?.destroy();
		vi.restoreAllMocks();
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
		vi.spyOn(view, "posAtCoords").mockReturnValue(source.indexOf('"API"') + 2);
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
