import { isDemoAuthMode } from "@/auth/env";
import { replaceDiagramUrl } from "./diagramNavigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createContext, useContext, useEffect, useMemo, useRef, useState } from "react";
import { runPythonDocument } from "@/pyodide/pyodideRuntime";
import { setDiagramThemeSource } from "@/pyodide/diagramThemeSource";
import type { ThemeId } from "@/theme/theme";
import { graphqlFetcher } from "./client";
import { diagramEnvironment, diagramFamily } from "./diagramEnvironment";
import {
	GetBlocksDocument,
	type GetBlocksQuery,
	type GetBlocksQueryVariables,
	useGetBlocksQuery,
} from "./generated";
import { documentKey, type ManifestDocument, readDocument, saveDocument } from "./manifestDocument";
import { mapSelectionStore, useSelectedMap } from "./sampleStore";

export const EditorScope = createContext("local");
type Draft = { document: ManifestDocument; code: string };
const entrySource = (doc: ManifestDocument) =>
	doc.files.find((file) => file.path === doc.entrypoint)?.content ?? "";
const sourceKey = (doc: ManifestDocument) =>
	JSON.stringify([doc.folderPath, doc.entrypoint, diagramEnvironment(doc.identifier)]);

export function useManifestEditor(isOpen: boolean, themePreview?: { member: string }) {
	const selected = useSelectedMap();
	const scope = useContext(EditorScope);
	const identifier = selected.id || selected.key;
	const client = useQueryClient();
	const [drafts, setDrafts] = useState(() => new Map<string, Draft>());
	const [dismissedPreview, setDismissedPreview] = useState<typeof themePreview>();
	const [status, setStatus] = useState("Ready");
	const [output, setOutput] = useState("");
	const [runPhase, setRunPhase] = useState<"idle" | "executing" | "saving">("idle");
	const running = runPhase !== "idle";
	const abort = useRef<AbortController | null>(null);
	const mounted = useRef(true);

	const source = useQuery({
		queryKey: [...documentKey(identifier), scope],
		queryFn: () => readDocument(identifier),
		enabled: !isDemoAuthMode && Boolean(identifier),
		staleTime: 0,
		refetchInterval: (query) => {
			if (!isOpen) return false;
			return query.state.data?.manifestDocument.local ? 1500 : 15000;
		},
	});
	const loaded = source.data?.manifestDocument;
	const savedDraft = loaded ? drafts.get(sourceKey(loaded)) : undefined;
	const doc =
		savedDraft && loaded
			? {
					...savedDraft.document,
					identifier: loaded.identifier,
					key: loaded.key,
				}
			: loaded;
	const code = savedDraft?.code ?? (loaded ? entrySource(loaded) : "");
	const dirty = Boolean(doc && code !== entrySource(doc));
	const hasDrafts = drafts.size > 0;
	const conflict = Boolean(dirty && loaded && doc?.revision !== loaded.revision);
	const variable = doc && (diagramFamily(doc.identifier) ?? doc.identifier);
	const writable = doc?.writable;
	const shownCode = useMemo(() => {
		if (!themePreview || themePreview === dismissedPreview || !writable || !variable || conflict) {
			return code;
		}
		try {
			return setDiagramThemeSource(code, variable, themePreview.member);
		} catch {
			// Explicit updates report declarations that can't be changed automatically.
			return code;
		}
	}, [themePreview, dismissedPreview, writable, variable, conflict, code]);
	const previousRevision = useRef<string | undefined>(undefined);
	useEffect(() => {
		if (
			loaded?.revision &&
			previousRevision.current &&
			previousRevision.current !== loaded.revision
		) {
			void client.invalidateQueries({ queryKey: ["GetBlocks"] });
			void client.invalidateQueries({ queryKey: ["GetScryrMaps"] });
		}
		previousRevision.current = loaded?.revision;
	}, [loaded?.revision, client]);
	const setDraftCode = (value: string) => {
		if (!loaded) return;
		const key = sourceKey(loaded);
		setDrafts((current) => {
			const next = new Map(current);
			if (value === entrySource(loaded)) next.delete(key);
			else next.set(key, { document: current.get(key)?.document ?? loaded, code: value });
			return next;
		});
	};
	const setCode = (value: string) => {
		setDismissedPreview(themePreview);
		setDraftCode(value);
	};
	useEffect(() => {
		mounted.current = true;
		return () => {
			mounted.current = false;
			// React can reconnect this same editor during an effect replay.
			// Only terminate the worker if its session actually went away.
			const controller = abort.current;
			if (controller) {
				queueMicrotask(() => {
					if (!mounted.current) controller.abort();
				});
			}
		};
	}, []);
	useEffect(() => {
		if (!hasDrafts) return;
		const protect = (event: BeforeUnloadEvent) => {
			event.preventDefault();
			event.returnValue = "";
		};
		window.addEventListener("beforeunload", protect);
		return () => window.removeEventListener("beforeunload", protect);
	}, [hasDrafts]);
	const saveCode = async (code: string, expectedTheme?: { identifier: string; id: ThemeId }) => {
		if (!doc?.writable || running || conflict || abort.current) return;
		const startedIdentifier = identifier;
		const isStillSelected = () => {
			const { id, key } = mapSelectionStore.get();
			return (id || key) === startedIdentifier;
		};
		const controller = new AbortController();
		abort.current = controller;
		setRunPhase("executing");
		setOutput("");
		setStatus("Running Python…");
		let committed = false;
		try {
			const result = await runPythonDocument(
				doc,
				code,
				(line) => setOutput((text) => `${text}${line}\n`),
				controller.signal,
			);
			if (controller.signal.aborted || !mounted.current) return;
			if (!isStillSelected())
				throw new Error("Diagram changed during execution. Return to the draft and run again.");
			if (
				expectedTheme &&
				!result.envelope.diagrams.some(
					(diagram) =>
						diagram.variable_name === expectedTheme.identifier &&
						diagram.theme === expectedTheme.id,
				)
			)
				throw new Error("The selected diagram did not use the new theme when evaluated.");
			setOutput((text) => text + result.stdout);
			setStatus(doc.local ? "Saving file and validating…" : "Saving source and diagrams…");
			// Cancellation stops execution; once saving starts its committed result must be reconciled.
			abort.current = null;
			setRunPhase("saving");
			const { saveManifestDocument: saved } = await saveDocument(doc, result.envelope);
			committed = true;
			if (!mounted.current) return;
			setDrafts((current) => {
				const key = sourceKey(doc);
				const latestDraft = current.get(key);
				if (!latestDraft) return current;
				const next = new Map(current);
				if (latestDraft === savedDraft || latestDraft.code === code) next.delete(key);
				else next.set(key, { document: saved, code: latestDraft.code });
				return next;
			});
			if (isStillSelected()) {
				replaceDiagramUrl(saved.identifier);
				mapSelectionStore.set({ id: saved.identifier, key: saved.key });
			}
			client.setQueryData([...documentKey(saved.identifier), scope], {
				manifestDocument: saved,
			});
			await client.invalidateQueries({ queryKey: ["ManifestDocument"] });
			await client.invalidateQueries({ queryKey: ["GetScryrMaps"] });
			// fetchQuery otherwise reuses the default five-minute fresh blocks cache.
			await client.invalidateQueries({
				queryKey: ["GetBlocks"],
				refetchType: "none",
			});
			const variables = { scryIdentifier: saved.identifier };
			await client.fetchQuery<GetBlocksQuery>({
				queryKey: useGetBlocksQuery.getKey(variables),
				queryFn: graphqlFetcher<GetBlocksQuery, GetBlocksQueryVariables>(
					GetBlocksDocument,
					variables,
				),
				staleTime: 0,
			});
			setStatus(doc.local ? "Saved to disk · Diagram updated" : "Saved to cloud · Diagram updated");
			return "Theme saved";
		} catch (error) {
			const message = error instanceof Error ? error.message : String(error);
			if (mounted.current) {
				setStatus(
					committed ? "Source saved; diagram refresh failed. Reload to retry." : "Run failed",
				);
				setOutput((text) => `${text}\n${message}`);
			}
			if (expectedTheme) {
				if (committed) return "Theme saved. Reload to refresh the diagram.";
				throw new Error(message);
			}
		} finally {
			abort.current = null;
			if (mounted.current) setRunPhase("idle");
		}
	};
	const run = async () => {
		await saveCode(shownCode);
	};
	const updateTheme = async (id: ThemeId, member: string) => {
		if (!doc?.writable || !variable || running || conflict) return;
		const nextCode = setDiagramThemeSource(code, variable, member);
		if (dirty) {
			setCode(nextCode);
			return "Added to draft. Use Save and Run to save.";
		}
		return saveCode(nextCode, { identifier: variable, id });
	};
	const reload = async () => {
		setDismissedPreview(themePreview);
		if (loaded) {
			setDrafts((current) => {
				const next = new Map(current);
				next.delete(sourceKey(loaded));
				return next;
			});
		}
		await source.refetch();
		setStatus("Reloaded source");
	};
	return {
		doc,
		code: shownCode,
		themePreviewChanged: shownCode !== code,
		setCode,
		dirty,
		conflict,
		running,
		run,
		updateTheme,
		reload,
		cancel: () => abort.current?.abort(),
		canCancel: runPhase === "executing",
		status: source.error
			? `Unable to load source: ${source.error.message}`
			: source.isLoading
				? "Loading source…"
				: !identifier
					? "Select a diagram to edit"
					: status,
		output,
	};
}
