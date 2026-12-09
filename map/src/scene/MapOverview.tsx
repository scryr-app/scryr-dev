import { useThree } from "@react-three/fiber";
import { useLayoutEffect, useRef } from "react";
import { PerspectiveCamera, Vector3 } from "three";
import type { OrbitControls } from "three-stdlib";
import { BLOCK_DIMENSIONS } from "@/block/dimensions";
import { blockCameraPath, BLOCK_TRANSITION_MS } from "@/camera/blockCameraPath";
import type { LayoutResult } from "./layout";
import { getLayoutOverview, type LayoutView } from "./layoutOverview";
import { useMapPane } from "./mapPane";

/** Fit once per layout, leaving subsequent orbit, zoom and view switches alone. */
export function MapOverview({
	layout,
	view,
	returnFromBlock,
}: {
	layout: LayoutResult;
	view: LayoutView;
	returnFromBlock?: string;
}) {
	const get = useThree((state) => state.get);
	const camera = useThree((state) => state.camera);
	const controls = useThree((state) => state.controls);
	const { navigation } = useMapPane();
	const finishedReturn = useRef(false);
	useLayoutEffect(() => {
		const { camera: activeCamera, controls: activeControls } = get();
		if (!(activeCamera instanceof PerspectiveCamera) || !activeControls) return;
		const orbit = activeControls as OrbitControls;
		const overview = getLayoutOverview(layout, view);
		activeCamera.far = overview.camera.far;
		activeCamera.updateProjectionMatrix();
		const index = layout.nodes.findIndex((node) => node.id === returnFromBlock);
		if (
			index >= 0 &&
			!finishedReturn.current &&
			!window.matchMedia("(prefers-reduced-motion: reduce)").matches
		) {
			const center = overview.blockBounds[index].getCenter(new Vector3());
			const move = blockCameraPath(
				orbit,
				overview.camera.position,
				overview.target,
				center,
				BLOCK_DIMENSIONS,
			);
			const began = performance.now();
			const events = navigation?.events ?? window;
			let frame = 0;
			const stop = () => {
				cancelAnimationFrame(frame);
				finishedReturn.current = true;
			};
			const step = (now: number) => {
				const t = Math.min(1, (now - began) / BLOCK_TRANSITION_MS);
				move(1 - t);
				if (t < 1) frame = requestAnimationFrame(step);
				else finishedReturn.current = true;
			};
			step(began);
			orbit.addEventListener("start", stop);
			events.addEventListener("scryr-enter-child", stop);
			return () => {
				cancelAnimationFrame(frame);
				orbit.removeEventListener("start", stop);
				events.removeEventListener("scryr-enter-child", stop);
			};
		}
		activeCamera.position.copy(overview.camera.position);
		orbit.target.copy(overview.target);
		orbit.update();
	}, [get, camera, controls, layout, view, returnFromBlock, navigation]);
	return null;
}
