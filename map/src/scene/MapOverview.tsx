import { useThree } from "@react-three/fiber";
import { useEffect } from "react";
import { PerspectiveCamera } from "three";
import type { OrbitControls } from "three-stdlib";
import type { LayoutResult } from "./layout";
import { getLayoutOverview, type LayoutView } from "./layoutOverview";

/** Fit once per layout, leaving subsequent orbit, zoom and view switches alone. */
export function MapOverview({ layout, view }: { layout: LayoutResult; view: LayoutView }) {
	const get = useThree((state) => state.get);
	const camera = useThree((state) => state.camera);
	const controls = useThree((state) => state.controls);
	useEffect(() => {
		const { camera: activeCamera, controls: activeControls } = get();
		if (!(activeCamera instanceof PerspectiveCamera) || !activeControls) return;
		const orbit = activeControls as OrbitControls;
		const overview = getLayoutOverview(layout, view);
		const start = activeCamera.position.clone();
		const startTarget = orbit.target.clone();
		const animated =
			Boolean(window.history.state?.diagramParent) &&
			!window.matchMedia("(prefers-reduced-motion: reduce)").matches;
		activeCamera.far = overview.camera.far;
		activeCamera.updateProjectionMatrix();
		let frame = 0;
		const began = performance.now();
		const step = (now: number) => {
			const progress = animated ? Math.min(1, (now - began) / 1800) : 1;
			const eased = 1 - (1 - progress) ** 3;
			activeCamera.position.lerpVectors(start, overview.camera.position, eased);
			orbit.target.lerpVectors(startTarget, overview.target, eased);
			orbit.update();
			if (progress < 1) frame = requestAnimationFrame(step);
		};
		step(began);
		return () => cancelAnimationFrame(frame);
	}, [get, camera, controls, layout, view]);
	return null;
}
