import { HighlightStyle, syntaxHighlighting } from "@codemirror/language";
import { EditorView } from "@codemirror/view";
import { tags } from "@lezer/highlight";
import type { Theme } from "@/theme/theme";

export function createThemeExtensions(theme: Theme) {
	return [
		EditorView.theme(
			{
				"&": {
					height: "100%",
					colorScheme: theme.isDarkDiagram ? "dark" : "light",
					backgroundColor: "var(--editor-background)",
					color: "var(--editor-text)",
					fontSize: "12px",
				},
				".cm-scroller": {
					fontFamily:
						'"SFMono-Regular", "SF Mono", "Cascadia Code", "Fira Code", Menlo, Consolas, monospace',
					lineHeight: "20px",
					overflow: "auto",
				},
				".cm-content": {
					minHeight: "100%",
					padding: "0",
					caretColor: "var(--editor-accent)",
				},
				".cm-line": { padding: "0 0 0 8px" },
				"&.cm-focused": { outline: "none" },
				".cm-gutters": {
					backgroundColor: "var(--editor-background)",
					border: "none",
					color: "var(--editor-muted)",
				},
				".cm-activeLine": { backgroundColor: "var(--editor-active-line)" },
				".cm-activeLineGutter": { backgroundColor: "transparent" },
				".cm-selectionBackground, &.cm-focused .cm-selectionBackground, ::selection": {
					backgroundColor: "var(--editor-selection)",
				},
				".cm-cursor, .cm-dropCursor": { borderLeftColor: "var(--editor-accent)" },
				".cm-tooltip": {
					border: "1px solid var(--border)",
					backgroundColor: "var(--popover)",
					color: "var(--popover-foreground)",
				},
				".cm-tooltip-autocomplete ul li[aria-selected]": {
					backgroundColor: "var(--selection-surface)",
					color: "var(--foreground)",
				},
				".cm-tooltip-autocomplete": { maxWidth: "320px" },
			},
			{ dark: theme.isDarkDiagram },
		),
		syntaxHighlighting(
			HighlightStyle.define([
				{ tag: tags.comment, color: "var(--editor-comment)", fontStyle: "italic" },
				{ tag: tags.keyword, color: "var(--editor-keyword)" },
				{ tag: [tags.string, tags.regexp], color: "var(--editor-string)" },
				{
					tag: [tags.number, tags.bool, tags.null],
					color: "var(--editor-number)",
				},
				{
					tag: [tags.typeName, tags.className, tags.namespace],
					color: "var(--editor-type)",
				},
				{
					tag: [tags.function(tags.variableName), tags.function(tags.propertyName)],
					color: "var(--editor-function)",
				},
				{
					tag: [tags.operator, tags.punctuation, tags.meta],
					color: "var(--editor-operator)",
				},
				{
					tag: tags.invalid,
					color: "var(--editor-number)",
					textDecoration: "underline wavy",
				},
			]),
		),
	];
}
