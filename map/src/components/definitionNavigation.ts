import { ensureSyntaxTree } from "@codemirror/language";
import type { EditorState } from "@codemirror/state";
import { EditorView, keymap } from "@codemirror/view";
import type { SyntaxNode } from "@lezer/common";

function spelling(state: EditorState, node: SyntaxNode | null | undefined) {
	return node ? state.sliceDoc(node.from, node.to) : "";
}

function keywordValue(state: EditorState, node: SyntaxNode, keyword: string) {
	const operator = node.prevSibling;
	return (
		node.parent?.name === "ArgList" &&
		operator?.name === "AssignOp" &&
		spelling(state, operator.prevSibling) === keyword
	);
}

function callName(state: EditorState, node: SyntaxNode | null | undefined) {
	return node?.name === "CallExpression" ? spelling(state, node.firstChild) : undefined;
}

function literalName(state: EditorState, node: SyntaxNode) {
	// Only plain literals have an unambiguous name without evaluating Python.
	const match = /^(?:"([^"\\\r\n]*)"|'([^'\\\r\n]*)')$/.exec(spelling(state, node));
	return match?.[1] ?? match?.[2];
}

function connectionName(state: EditorState, node: SyntaxNode) {
	const call = node.parent?.parent;
	if (keywordValue(state, node, "name") && callName(state, call) === "ManifestRef") {
		return literalName(state, node);
	}
	const list = call?.parent;
	if (
		keywordValue(state, node, "name") &&
		callName(state, call) === "Manifest" &&
		list?.name === "ArrayExpression" &&
		keywordValue(state, list, "connections") &&
		callName(state, list.parent?.parent) === "Manifest"
	) {
		return literalName(state, node);
	}
}

export function definitionAt(state: EditorState, pos: number): number | null {
	const tree = ensureSyntaxTree(state, state.doc.length, 50);
	if (!tree) return null;
	const right = tree.resolveInner(pos, 1);
	const node = ["VariableName", "String"].includes(right.name) ? right : tree.resolveInner(pos, -1);
	const block = node.name === "String" ? connectionName(state, node) : undefined;
	if (block === undefined && node.name !== "VariableName") return null;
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
	for (const statement of tree.topNode.getChildren("AssignStatement")) {
		const binding = statement.firstChild;
		const operator = statement.getChild("AssignOp");
		if (
			binding?.name !== "VariableName" ||
			!operator ||
			(operator.prevSibling?.from !== binding.from && operator.prevSibling?.name !== "TypeDef")
		)
			continue;
		if (block === undefined) {
			if (binding.from >= node.from || spelling(state, binding) !== name) continue;
		} else {
			const value = operator.nextSibling;
			if (
				callName(state, value) !== "Manifest" ||
				!value?.lastChild
					?.getChildren("String")
					.some((arg) => keywordValue(state, arg, "name") && literalName(state, arg) === block)
			)
				continue;
		}
		if (target !== null) return null;
		target = binding.from;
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
