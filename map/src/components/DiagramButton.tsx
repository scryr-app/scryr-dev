import { Check, ChevronDown, FileCode2, Search } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { isLocalAuthMode } from "@/auth/env";
import { type GetScryrMapsQuery, useGetScryrMapsQuery } from "@/graphql/generated";
import {
	getMapLabel,
	mapSelectionStore,
	type SelectedMap,
	useSelectedMap,
} from "@/graphql/sampleStore";
import styles from "./DiagramButton.module.css";
import { Loading } from "./Loading";

interface Props {
	/** Extra CSS classes applied to the trigger pill/button */
	className?: string;
}

type ScryrMapOption = GetScryrMapsQuery["scryrMaps"][number];

const EMPTY_MAPS: ScryrMapOption[] = [];
const DIAGRAM_SEARCH_PARAM = "diagram";

function isBundledSample(map: ScryrMapOption): boolean {
	const folder = map.folderPath.trim().replaceAll("\\", "/").replace(/\/+$/, "");
	return /^(?:manifest\/)?tests\/samples\/[^/]+$/.test(folder);
}

function diagramSourcePath(map: ScryrMapOption): string {
	const folder = map.folderPath.trim().replaceAll("\\", "/").replace(/\/+$/, "");
	return [folder, map.fileName.trim()].filter(Boolean).join("/") || map.key;
}

function diagramDisplayName(map: ScryrMapOption): string {
	return map.name.trim() || map.scryIdentifier || map.key;
}

function diagramUrlValue(map: ScryrMapOption): string {
	return map.scryIdentifier || map.id || map.key;
}

function selectedMapFromScryrMap(map: ScryrMapOption): SelectedMap {
	return {
		id: map.scryIdentifier || map.id,
		key: map.key,
	};
}

function selectedMapEquals(left: SelectedMap, right: SelectedMap): boolean {
	return left.id === right.id && left.key === right.key;
}

function currentDiagramParam(): string | null {
	return new URLSearchParams(window.location.search).get(DIAGRAM_SEARCH_PARAM);
}

function updateDiagramParam(value: string): void {
	const url = new URL(window.location.href);
	url.searchParams.set(DIAGRAM_SEARCH_PARAM, value);
	window.history.pushState({}, "", `${url.pathname}${url.search}${url.hash}`);
}

function matchDiagramParam(
	maps: ScryrMapOption[],
	value: string | null,
): ScryrMapOption | undefined {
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
	const currentSource = currentMap ? diagramSourcePath(currentMap) : current.key;

	useEffect(() => {
		if (maps.length === 0) {
			return;
		}

		const urlMap = matchDiagramParam(maps, currentDiagramParam());
		if (urlMap) {
			const next = selectedMapFromScryrMap(urlMap);
			if (!selectedMapEquals(current, next)) {
				mapSelectionStore.set(next);
			}
			return;
		}

		if (current.id && maps.some((map) => selectedMapFromScryrMap(map).id === current.id)) {
			return;
		}

		const matchingMap =
			maps.find((map) => map.key === current.key) ??
			(!isLocalAuthMode
				? maps.find((map) => isBundledSample(map) && map.name === "MERN Customer Path")
				: undefined) ??
			maps.at(0);
		if (!matchingMap) {
			return;
		}

		mapSelectionStore.set(selectedMapFromScryrMap(matchingMap));
	}, [current, maps]);

	useEffect(() => {
		function handlePopState() {
			const urlMap = matchDiagramParam(maps, currentDiagramParam());
			if (!urlMap) {
				return;
			}

			const next = selectedMapFromScryrMap(urlMap);
			if (!selectedMapEquals(mapSelectionStore.get(), next)) {
				mapSelectionStore.set(next);
			}
		}

		window.addEventListener("popstate", handlePopState);
		return () => window.removeEventListener("popstate", handlePopState);
	}, [maps]);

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

	function select(map: ScryrMapOption) {
		updateDiagramParam(diagramUrlValue(map));
		const next = selectedMapFromScryrMap(map);
		if (!selectedMapEquals(current, next)) mapSelectionStore.set(next);
		setOpen(false);
		triggerRef.current?.focus();
	}

	const query = search.trim().toLowerCase();
	const mapsByFile = new Map<string, ScryrMapOption[]>();
	for (const map of maps) {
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
								) : maps.length === 0 ? (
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
