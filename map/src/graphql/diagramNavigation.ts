import { createBrowserHistory, type RouterHistory } from "@tanstack/react-router";
import { diagramEnvironment, environmentLabels } from "./diagramEnvironment";
import type { GetScryrMapsQuery } from "./generated";
import { mapSelectionStore, type SelectedMap } from "./sampleStore";

export type DiagramOption = GetScryrMapsQuery["scryrMaps"][number];

const DIAGRAM_SEARCH_PARAM = "diagram";
let history: RouterHistory | undefined;

export function diagramHistory() {
	return (history ??= createBrowserHistory());
}

export function diagramDisplayName(map: DiagramOption): string {
	const name = map.name.trim() || map.scryIdentifier || map.key;
	const environment = diagramEnvironment(map.scryIdentifier);
	return environment ? `${name} · ${environmentLabels[environment]}` : name;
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

function diagramPath(identifier: string): string {
	const url = new URL(window.location.href);
	url.searchParams.set(DIAGRAM_SEARCH_PARAM, identifier);
	return url.pathname + url.search + url.hash;
}

export function replaceDiagramUrl(identifier: string, state = window.history.state) {
	const history = diagramHistory();
	history.replace(diagramPath(identifier), state);
	history.flush();
}

export function selectDiagram(map: DiagramOption, parent?: { map: DiagramOption; block: string }) {
	const next = selectedMapFromScryrMap(map);
	const identifier = map.scryIdentifier || map.id || map.key;
	if (selectedMapEquals(mapSelectionStore.get(), next)) {
		replaceDiagramUrl(identifier);
		return;
	}

	if (parent) {
		// Flush the parent's address before pushing the child so Back restores it.
		replaceDiagramUrl(parent.map.scryIdentifier || parent.map.id || parent.map.key);
	}
	const history = diagramHistory();
	history.push(
		diagramPath(identifier),
		parent
			? { diagramParent: { id: parent.map.id, org: parent.map.clerkOrgId, block: parent.block } }
			: {},
	);
	history.flush();
	mapSelectionStore.set(next);
}

export function diagramParent(current: DiagramOption, maps: DiagramOption[]) {
	const parent = window.history.state?.diagramParent;
	const map = maps.find(
		(map) => map.id === parent?.id && map.clerkOrgId === parent?.org && map.id !== current.id,
	);
	return map && typeof parent.block === "string" ? { map, block: parent.block } : undefined;
}
