import { pythonLanguage } from "@codemirror/lang-python";
import type { SyntaxNode, SyntaxNodeRef } from "@lezer/common";

function children(node: SyntaxNode): SyntaxNode[] {
	const result = [];
	for (let child = node.firstChild; child; child = child.nextSibling) {
		if (child.name !== "Comment") result.push(child);
	}
	return result;
}

function unwrapExpression(node: SyntaxNode | undefined): SyntaxNode | undefined {
	while (node?.name === "ParenthesizedExpression") {
		const [, expression, close] = children(node);
		if (close?.name !== ")") return undefined;
		node = expression;
	}
	return node;
}

function containsNode(node: SyntaxNode, matches: (node: SyntaxNodeRef) => boolean): boolean {
	let found = false;
	node.cursor().iterate((child) => {
		found ||= matches(child);
		return !found;
	});
	return found;
}

function constructorNames(
	statements: SyntaxNode[],
	spelling: (node: SyntaxNode) => string,
): Set<string> {
	const names = new Set(["Diagram"]);
	for (const statement of statements) {
		if (statement.name !== "ImportStatement" || statement.firstChild?.name !== "from") continue;
		const bindings = children(statement);
		const importIndex = bindings.findIndex((node) => node.name === "import");
		for (let index = importIndex + 1; index < bindings.length - 2; index++) {
			if (
				bindings[index].name === "VariableName" &&
				spelling(bindings[index]) === "Diagram" &&
				bindings[index + 1].name === "as" &&
				bindings[index + 2].name === "VariableName"
			) {
				names.add(spelling(bindings[index + 2]));
			}
		}
	}
	return names;
}

/** Update the selected top-level Diagram constructor without reformatting the manifest. */
export function setDiagramThemeSource(source: string, identifier: string, member: string): string {
	const spelling = (node: SyntaxNode) => source.slice(node.from, node.to);
	const replace = (from: number, to: number, value: string) =>
		source.slice(0, from) + value + source.slice(to);
	const script = pythonLanguage.parser.parse(source).topNode;
	const statements = children(script).flatMap((node) =>
		node.name === "StatementGroup" ? children(node) : [node],
	);
	const assignments = statements.filter((statement) => {
		const binding = statement.firstChild;
		return (
			statement.name === "AssignStatement" &&
			binding?.name === "VariableName" &&
			spelling(binding) === identifier
		);
	});
	const assignment = assignments.length === 1 ? assignments[0] : undefined;
	const parts = assignment ? children(assignment).filter((node) => node.name !== "TypeDef") : [];
	const call = parts.length === 3 && spelling(parts[1]) === "=" ? unwrapExpression(parts[2]) : null;
	const callee = call?.firstChild;
	const args = call?.getChild("ArgList");
	const constructor = callee ? spelling(callee) : "";
	const isQualifiedDiagram =
		callee?.name === "MemberExpression" &&
		/^(?:[\p{XID_Start}_][\p{XID_Continue}]*\s*\.\s*)+Diagram$/u.test(constructor);
	if (
		call?.name !== "CallExpression" ||
		!args ||
		!assignment ||
		!(
			isQualifiedDiagram ||
			(callee?.name === "VariableName" && constructorNames(statements, spelling).has(constructor))
		) ||
		containsNode(assignment, (node) => node.type.isError)
	) {
		throw new Error(
			`Edit the theme in the source editor. No direct Diagram declaration was found for "${identifier}".`,
		);
	}

	const value = `${constructor}.Theme.${member}`;
	const tokens = children(args);
	const namedThemes = tokens.filter(
		(token, index) =>
			token.name === "VariableName" &&
			spelling(token) === "theme" &&
			tokens[index + 1]?.name === "AssignOp" &&
			spelling(tokens[index + 1]) === "=",
	);
	if (
		namedThemes.length > 1 ||
		(!namedThemes.length && tokens.some((node) => node.name === "**"))
	) {
		throw new Error(
			"Edit the theme in the source editor. The Diagram's theme argument is ambiguous.",
		);
	}
	if (namedThemes.length === 1) {
		const current = tokens[tokens.indexOf(namedThemes[0]) + 2];
		if (containsNode(current, (node) => node.name === "Comment")) {
			throw new Error("Edit the theme in the source editor to preserve comments in its value.");
		}
		return replace(current.from, current.to, value);
	}

	const first = tokens[1];
	const openEnd = tokens[0].to;
	const beforeFirst = source.slice(openEnd, first.from);
	const newline = /\r?\n/.exec(beforeFirst);
	if (newline) {
		const start = openEnd + newline.index + newline[0].length;
		const firstLine = beforeFirst.slice(beforeFirst.lastIndexOf("\n") + 1);
		const indent =
			first.name === ")" ? firstLine + (firstLine.includes("\t") ? "\t" : "    ") : firstLine;
		return replace(start, start, `${indent}theme=${value},${newline[0]}`);
	}
	return replace(first.from, first.from, `theme=${value}${first.name === ")" ? "" : ", "}`);
}
