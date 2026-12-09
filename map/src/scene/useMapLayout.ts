import { queryOptions, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import type { LayoutBlock, LayoutResult } from "./layout";
import { type LayoutView, layoutBlocksForView } from "./layoutOverview";

export interface MapLayoutState {
	layout: LayoutResult | null;
	layoutView: LayoutView | null;
	layoutError: Error | null;
}

const pendingLayout: MapLayoutState = { layout: null, layoutView: null, layoutError: null };

export function mapLayoutQuery(blocks: LayoutBlock[], view: LayoutView) {
	// Evidence updates do not change the graph. Only the inputs consumed by ELK
	// and the camera fit participate in the layout cache.
	const topology = blocks.map(({ name, connections, tags }) => ({ name, connections, tags }));
	const graphAndCamera = JSON.stringify([topology, view.fov, view.position]);
	return queryOptions({
		queryKey: ["MapLayout", graphAndCamera, view.aspect] as const,
		queryFn: async ({ signal }): Promise<MapLayoutState> => ({
			layout: await layoutBlocksForView(topology, view, () => !signal.aborted),
			layoutView: view,
			layoutError: null,
		}),
		enabled: topology.length > 0,
		staleTime: Infinity,
		retry: false,
	});
}

export function useMapLayout(blocks: LayoutBlock[], view: LayoutView): MapLayoutState {
	const next = mapLayoutQuery(blocks, view);
	const [request, setRequest] = useState(next);
	// Preserve an active scene's fitted layout when the editor or window resizes.
	// A newly selected topology uses the current viewport, including a prefetched fit.
	if (request.queryKey[1] !== next.queryKey[1]) setRequest(next);
	const result = useQuery(request);
	return result.error
		? { ...pendingLayout, layoutError: result.error }
		: (result.data ?? pendingLayout);
}
