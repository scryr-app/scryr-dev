import { ensureSyntaxTree } from "@codemirror/language";
import type { EditorState } from "@codemirror/state";
import { EditorView, keymap } from "@codemirror/view";
import type { SyntaxNode } from "@lezer/common";

function spelling(state: EditorState, node: SyntaxNode | null | undefined) {
	return node ? state.sliceDoc(node.from, node.to) : "";
}

function keywordValue(state: EditorState, node: SyntaxNode, ...keywords: string[]) {
	const operator = node.prevSibling;
	return (
		node.parent?.name === "ArgList" &&
		operator?.name === "AssignOp" &&
		keywords.includes(spelling(state, operator.prevSibling))
	);
}

function callName(state: EditorState, node: SyntaxNode | null | undefined) {
	return node?.name === "CallExpression" ? spelling(state, node.firstChild) : undefined;
}

function literalValue(state: EditorState, node: SyntaxNode) {
	// Only plain literals have an unambiguous value without evaluating Python.
	const match = /^(?:"([^"\\\r\n]*)"|'([^'\\\r\n]*)')$/.exec(spelling(state, node));
	return match?.[1] ?? match?.[2];
}

type ConnectionReference =
	| { kind: "diagram"; value: string }
	| { kind: "manifest"; value: string; preferIdentifier: boolean };

function connectionReference(
	state: EditorState,
	node: SyntaxNode,
): ConnectionReference | undefined {
	const value = literalValue(state, node);
	if (value === undefined) return undefined;
	const call = node.parent?.parent;
	if (callName(state, call) === "DiagramRef" && keywordValue(state, node, "identifier")) {
		return { kind: "diagram", value };
	}
	if (callName(state, call) === "ManifestRef") {
		if (keywordValue(state, node, "identifier", "label"))
			return { kind: "manifest", value, preferIdentifier: true };
		if (keywordValue(state, node, "name"))
			return { kind: "manifest", value, preferIdentifier: false };
	}
	const list = call?.parent;
	if (
		keywordValue(state, node, "title", "name") &&
		callName(state, call) === "Manifest" &&
		list?.name === "ArrayExpression" &&
		keywordValue(state, list, "connections") &&
		callName(state, list.parent?.parent) === "Manifest"
	) {
		return { kind: "manifest", value, preferIdentifier: false };
	}
}

function referenceMatch(
	state: EditorState,
	manifest: SyntaxNode | null,
	reference: { value: string; preferIdentifier: boolean },
) {
	if (callName(state, manifest) !== "Manifest") return 0;
	const matching = manifest?.lastChild
		?.getChildren("String")
		.filter((arg) => literalValue(state, arg) === reference.value);
	if (
		reference.preferIdentifier &&
		matching?.some((arg) => keywordValue(state, arg, "identifier", "label", "manifest_id"))
	)
		return 2;
	return matching?.some((arg) => keywordValue(state, arg, "title", "name")) ? 1 : 0;
}

export function definitionAt(state: EditorState, pos: number): number | null {
	const tree = ensureSyntaxTree(state, state.doc.length, 50);
	if (!tree) return null;
	const right = tree.resolveInner(pos, 1);
	const node = ["VariableName", "String"].includes(right.name) ? right : tree.resolveInner(pos, -1);
	const reference = node.name === "String" ? connectionReference(state, node) : undefined;
	if (reference === undefined && node.name !== "VariableName") return null;
	if (node.nextSibling?.name === "AssignOp") return null;

	// Top-level bindings only. A nested scope can shadow the same spelling.
	for (let parent = node.parent; parent; parent = parent.parent) {
		if (
			["Body", "LambdaExpression", "ParamList", "ImportStatement"].includes(parent.name) ||
			parent.name.includes("Comprehension")
		)
			return null;
	}

	const name = spelling(state, node);
	let target: number | null = null;
	let priority = 0;
	for (const statement of tree.topNode.getChildren("AssignStatement")) {
		const binding = statement.firstChild;
		const operator = statement.getChild("AssignOp");
		if (
			binding?.name !== "VariableName" ||
			!operator ||
			(operator.prevSibling?.from !== binding.from && operator.prevSibling?.name !== "TypeDef")
		)
			continue;
		if (reference?.kind === "diagram") {
			// DiagramRef names the public Python binding, even for forward references.
			if (spelling(state, binding) !== reference.value || reference.value.startsWith("_")) continue;
			if (target !== null || callName(state, operator.nextSibling) !== "Diagram") return null;
			target = binding.from;
			continue;
		}
		const match = reference
			? referenceMatch(state, operator.nextSibling, reference)
			: Number(binding.from < node.from && spelling(state, binding) === name);
		if (!match || match < priority) continue;
		target = match === priority ? null : binding.from;
		priority = match;
	}
	return target;
}

function jump(view: EditorView, pos: number) {
	const target = definitionAt(view.state, pos);
	if (target === null) return false;
	view.dispatch({
		selection: { anchor: target },
		effects: EditorView.scrollIntoView(target, { y: "center" }),
	});
	view.focus();
	return true;
}

export const definitionNavigation = [
	keymap.of([{ key: "F12", run: (view) => jump(view, view.state.selection.main.head) }]),
	EditorView.domEventHandlers({
		mousedown(event, view) {
			if (event.button !== 0 || !(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey)
				return false;
			const pos = view.posAtCoords({ x: event.clientX, y: event.clientY });
			return pos !== null && jump(view, pos);
		},
	}),
];
