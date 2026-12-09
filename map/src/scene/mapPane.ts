import { createContext, useContext } from "react";
import { cameraStore, type SceneCamera } from "@/camera/cameraStore";
import type { DiagramOption } from "@/graphql/diagramNavigation";
import type { createMapSelectionStore } from "@/graphql/sampleStore";

export interface MapPaneNavigation {
	store: ReturnType<typeof createMapSelectionStore>;
	events: EventTarget;
	open: (diagram: DiagramOption, block: string) => void;
}

interface MapPane {
	id?: string;
	camera: SceneCamera;
	navigation?: MapPaneNavigation;
}

export const MapPaneContext = createContext<MapPane>({ camera: cameraStore });

export function useMapPane() {
	return useContext(MapPaneContext);
}

export function paneBlockId(block: string, pane?: string) {
	return pane ? JSON.stringify([pane, block]) : block;
}
