import type { GetScryrMapsQuery } from "./generated";
import { mapSelectionStore, type SelectedMap } from "./sampleStore";

export type DiagramOption = GetScryrMapsQuery["scryrMaps"][number];

const DIAGRAM_SEARCH_PARAM = "diagram";

export function diagramDisplayName(map: DiagramOption): string {
	return map.name.trim() || map.scryIdentifier || map.key;
}

export function selectedMapFromScryrMap(map: DiagramOption): SelectedMap {
	return { id: map.scryIdentifier || map.id, key: map.key };
}

export function selectedMapEquals(left: SelectedMap, right: SelectedMap): boolean {
	return left.id === right.id && left.key === right.key;
}

export function currentDiagramParam(): string | null {
	return new URLSearchParams(window.location.search).get(DIAGRAM_SEARCH_PARAM);
}

function diagramUrl(map: DiagramOption): URL {
	const url = new URL(window.location.href);
	url.searchParams.set(DIAGRAM_SEARCH_PARAM, map.scryIdentifier || map.id || map.key);
	return url;
}

export function selectDiagram(map: DiagramOption, parent?: { map: DiagramOption; block: string }) {
	const next = selectedMapFromScryrMap(map);
	if (selectedMapEquals(mapSelectionStore.get(), next)) {
		window.history.replaceState(window.history.state, "", diagramUrl(map));
		return;
	}

	if (parent) {
		// Give the starting diagram an address even when it was selected by default.
		window.history.replaceState(window.history.state, "", diagramUrl(parent.map));
	}
	window.history.pushState(
		parent
			? { diagramParent: { id: parent.map.id, org: parent.map.clerkOrgId, block: parent.block } }
			: {},
		"",
		diagramUrl(map),
	);
	mapSelectionStore.set(next);
}

export function diagramParent(current: DiagramOption, maps: DiagramOption[]) {
	const parent = window.history.state?.diagramParent;
	const map = maps.find(
		(map) => map.id === parent?.id && map.clerkOrgId === parent?.org && map.id !== current.id,
	);
	return map && typeof parent.block === "string" ? { map, block: parent.block } : undefined;
}
