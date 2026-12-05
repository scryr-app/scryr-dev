import { useEffect, useEffectEvent, useMemo, useState } from "react";
import type { LayoutBlock, LayoutResult } from "./layout";
import { type LayoutView, layoutBlocksForView } from "./layoutOverview";

export interface MapLayoutState {
	layout: LayoutResult | null;
	layoutView: LayoutView | null;
	layoutError: Error | null;
}

export function useMapLayout(blocks: LayoutBlock[], view: LayoutView): MapLayoutState {
	// Runtime metrics/card metadata refresh independently of the graph. They
	// must not rerun ELK or reset a camera the user has already positioned.
	const topology = JSON.stringify(
		blocks.map(({ name, connections, tags }) => ({ name, connections, tags })),
	);
	const {
		fov,
		position: [x, y, z],
	} = view;
	const getAspect = useEffectEvent(() => view.aspect);

	const request = useMemo(() => ({ topology, fov, x, y, z }), [topology, fov, x, y, z]);
	const [result, setResult] = useState<{ request: typeof request; state: MapLayoutState } | null>(
		null,
	);
	useEffect(() => {
		let isCurrent = true;
		const requestBlocks: LayoutBlock[] = JSON.parse(request.topology);
		if (!requestBlocks.length) return;
		// Capture the latest viewport without rearranging blocks on resize.
		const requestView: LayoutView = {
			position: [request.x, request.y, request.z],
			fov: request.fov,
			aspect: getAspect(),
		};
		layoutBlocksForView(requestBlocks, requestView, () => isCurrent)
			.then((layout) => {
				if (isCurrent)
					setResult({ request, state: { layout, layoutView: requestView, layoutError: null } });
			})
			.catch((err) => {
				if (isCurrent) {
					console.error("Error during layout:", err);
					setResult({
						request,
						state: {
							layout: null,
							layoutView: null,
							layoutError: err instanceof Error ? err : new Error(String(err)),
						},
					});
				}
			});
		return () => {
			isCurrent = false;
		};
	}, [request]);

	return result?.request === request
		? result.state
		: { layout: null, layoutView: null, layoutError: null };
}
