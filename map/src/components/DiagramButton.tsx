import { ArrowLeft, Check, ChevronDown, FileCode2, Search } from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { isDemoAuthMode, isLocalAuthMode } from "@/auth/env";
import {
	currentDiagramParam,
	diagramDisplayName,
	type DiagramOption,
	diagramParent,
	replaceDiagramUrl,
	selectDiagram,
	selectedMapEquals,
	selectedMapFromScryrMap,
} from "@/graphql/diagramNavigation";
import { useGetScryrMapsQuery } from "@/graphql/generated";
import { getMapLabel, mapSelectionStore, useSelectedMap } from "@/graphql/sampleStore";
import styles from "./DiagramButton.module.css";
import { Loading } from "./Loading";

interface Props {
	/** Extra CSS classes applied to the trigger pill/button */
	className?: string;
}

const EMPTY_MAPS: DiagramOption[] = [];

function isBundledSample(map: DiagramOption): boolean {
	const folder = map.folderPath.trim().replaceAll("\\", "/").replace(/\/+$/, "");
	return /^(?:manifest\/)?tests\/samples\/[^/]+$/.test(folder);
}

function diagramSourcePath(map: DiagramOption): string {
	const folder = map.folderPath.trim().replaceAll("\\", "/").replace(/\/+$/, "");
	return [folder, map.fileName.trim()].filter(Boolean).join("/") || map.key;
}

function defaultEnvironmentMap(map: DiagramOption, maps: DiagramOption[]): DiagramOption {
	return (
		maps.find(
			(candidate) =>
				candidate.scryIdentifier === `${map.scryIdentifier}@dev` &&
				candidate.clerkOrgId === map.clerkOrgId &&
				candidate.isChildDiagram === map.isChildDiagram,
		) ?? map
	);
}

function matchDiagramParam(maps: DiagramOption[], value: string | null): DiagramOption | undefined {
	const normalizedValue = value?.trim();
	if (!normalizedValue) {
		return undefined;
	}

	return (
		maps.find((map) => map.scryIdentifier === normalizedValue) ??
		maps.find(
			(map) =>
				map.id === normalizedValue ||
				map.key === normalizedValue ||
				diagramDisplayName(map) === normalizedValue,
		)
	);
}

export function DiagramButton({ className = "" }: Props) {
	const current = useSelectedMap();
	const mapsQuery = useGetScryrMapsQuery();
	const maps = mapsQuery.data?.scryrMaps ?? EMPTY_MAPS;
	const rootMaps = useMemo(
		() =>
			Array.from(
				new Set(
					maps.filter((map) => !map.isChildDiagram).map((map) => defaultEnvironmentMap(map, maps)),
				),
			),
		[maps],
	);
	const [open, setOpen] = useState(false);
	const [search, setSearch] = useState("");
	const panelId = useId();
	const containerRef = useRef<HTMLDivElement>(null);
	const triggerRef = useRef<HTMLButtonElement>(null);
	const searchRef = useRef<HTMLInputElement>(null);
	const listRef = useRef<HTMLDivElement>(null);
	const activeOptionRef = useRef<HTMLButtonElement>(null);
	const currentMap = maps.find((map) => selectedMapEquals(selectedMapFromScryrMap(map), current));
	const currentName = currentMap ? diagramDisplayName(currentMap) : getMapLabel(current.key);
	const parent = currentMap && diagramParent(currentMap, maps);
	const currentSource = currentMap ? diagramSourcePath(currentMap) : current.key;

	const parentId = parent?.map.id;
	const parentBlock = parent?.block;
	useEffect(() => {
		function syncDiagram(event?: PopStateEvent) {
			if (maps.length === 0) {
				return;
			}

			const current = mapSelectionStore.get();
			const requestedDiagram = currentDiagramParam()?.trim();
			const urlMatch = matchDiagramParam(maps, requestedDiagram ?? null);
			const urlMap = urlMatch
				? defaultEnvironmentMap(urlMatch, maps)
				: maps.find((map) => requestedDiagram && map.scryIdentifier === `${requestedDiagram}@dev`);
			if (urlMap && (!urlMap.isChildDiagram || diagramParent(urlMap, maps))) {
				if (urlMap !== urlMatch) replaceDiagramUrl(urlMap.scryIdentifier);
				const next = selectedMapFromScryrMap(urlMap);
				if (!selectedMapEquals(current, next)) {
					mapSelectionStore.set(
						event && urlMap.id === parentId ? { ...next, returnFromBlock: parentBlock } : next,
					);
				}
				return;
			}

			if (
				!urlMap &&
				current.id &&
				rootMaps.some((map) => selectedMapFromScryrMap(map).id === current.id)
			) {
				return;
			}

			const currentRoot = maps.find(
				(map) => !map.isChildDiagram && selectedMapEquals(selectedMapFromScryrMap(map), current),
			);
			const matchingMap =
				(currentRoot && defaultEnvironmentMap(currentRoot, maps)) ??
				rootMaps.find((map) => map.key === current.key) ??
				(isDemoAuthMode
					? rootMaps.find((map) => map.scryIdentifier === "northwind_commerce_diagram@dev")
					: undefined) ??
				(!isLocalAuthMode && !isDemoAuthMode
					? rootMaps.find((map) => isBundledSample(map) && map.name === "MERN Customer Path")
					: undefined) ??
				rootMaps.at(0);
			if (!matchingMap) {
				if (current.id || current.key) mapSelectionStore.set({ id: null, key: "" });
				return;
			}

			if (urlMap?.isChildDiagram) {
				replaceDiagramUrl(matchingMap.scryIdentifier || matchingMap.id, {});
			}
			const next = selectedMapFromScryrMap(matchingMap);
			if (!selectedMapEquals(current, next)) mapSelectionStore.set(next);
		}
		syncDiagram();
		window.addEventListener("popstate", syncDiagram);
		return () => window.removeEventListener("popstate", syncDiagram);
	}, [maps, rootMaps, parentId, parentBlock]);

	useEffect(() => {
		if (!open) return;
		searchRef.current?.focus({ preventScroll: true });

		function handleOutsideClick(event: MouseEvent) {
			if (!containerRef.current?.contains(event.target as Node)) setOpen(false);
		}
		function handleEscape(event: KeyboardEvent) {
			if (event.key !== "Escape" || !containerRef.current?.contains(event.target as Node)) return;
			event.stopPropagation();
			setOpen(false);
			triggerRef.current?.focus();
		}

		document.addEventListener("mousedown", handleOutsideClick);
		document.addEventListener("keydown", handleEscape);
		return () => {
			document.removeEventListener("mousedown", handleOutsideClick);
			document.removeEventListener("keydown", handleEscape);
		};
	}, [open]);

	useEffect(() => {
		if (open) activeOptionRef.current?.scrollIntoView?.({ block: "nearest" });
	}, [open, currentMap]);

	function select(map: DiagramOption) {
		selectDiagram(map);
		setOpen(false);
		triggerRef.current?.focus();
	}

	const query = search.trim().toLowerCase();
	const mapsByFile = new Map<string, DiagramOption[]>();
	for (const map of rootMaps) {
		const path = diagramSourcePath(map);
		if (
			!path.toLowerCase().includes(query) &&
			!diagramDisplayName(map).toLowerCase().includes(query)
		) {
			continue;
		}
		const fileMaps = mapsByFile.get(path) ?? [];
		fileMaps.push(map);
		mapsByFile.set(path, fileMaps);
	}
	const sourceFiles = Array.from(mapsByFile).sort(([left], [right]) => left.localeCompare(right));

	return (
		<div className={`${styles.container} ${className}`} ref={containerRef}>
			<button
				type="button"
				ref={triggerRef}
				onClick={() => {
					if (!open) setSearch("");
					setOpen(!open);
				}}
				title={currentSource ? `${currentName} · ${currentSource}` : currentName}
				aria-expanded={open}
				aria-controls={open ? panelId : undefined}
				className={styles.trigger}
			>
				<span className={styles.triggerLabels}>
					<span className={styles.triggerPrimary}>{currentName}</span>
					{currentSource && <span className={styles.triggerSecondary}>{currentSource}</span>}
				</span>
				<ChevronDown size={16} className={styles.chevron} aria-hidden="true" />
			</button>

			{parent && (
				<button
					type="button"
					className={styles.parentLink}
					onClick={() => window.history.back()}
					title={`Return to ${parent.block} in ${diagramDisplayName(parent.map)}`}
				>
					<ArrowLeft size={15} aria-hidden="true" />
					<span>Back to {diagramDisplayName(parent.map)}</span>
				</button>
			)}

			{open && (
				<section id={panelId} aria-labelledby={`${panelId}-title`} className={styles.panel}>
					<div className={styles.panelHeader}>
						<h2 id={`${panelId}-title`}>Switch diagram</h2>
						<div className={styles.searchField}>
							<Search size={15} aria-hidden="true" />
							<input
								ref={searchRef}
								type="search"
								aria-label="Search diagrams or source files"
								placeholder="Search diagrams or source files"
								value={search}
								onChange={(event) => {
									setSearch(event.target.value);
									if (listRef.current) listRef.current.scrollTop = 0;
								}}
							/>
						</div>
					</div>
					<div className={styles.list} ref={listRef}>
						{sourceFiles.map(([path, fileMaps]) => (
							<div key={path} className={styles.fileGroup}>
								<h3 className={styles.fileHeading}>
									<FileCode2 size={15} aria-hidden="true" />
									<code>{path || "Unknown source"}</code>
								</h3>
								{fileMaps.map((map) => {
									const isSelected = map === currentMap;
									return (
										<button
											key={map.id || map.key}
											type="button"
											ref={isSelected ? activeOptionRef : undefined}
											onClick={() => select(map)}
											aria-current={isSelected ? "true" : undefined}
											className={styles.option}
										>
											<span>{diagramDisplayName(map)}</span>
											{isSelected && <Check size={16} aria-hidden="true" />}
										</button>
									);
								})}
							</div>
						))}
						{sourceFiles.length === 0 && (
							<div className={styles.status} role="status">
								{mapsQuery.isLoading ? (
									<Loading />
								) : mapsQuery.error && maps.length === 0 ? (
									"Unable to load diagrams"
								) : rootMaps.length === 0 ? (
									"No diagrams available"
								) : (
									"No matching diagrams"
								)}
							</div>
						)}
					</div>
				</section>
			)}
		</div>
	);
}
