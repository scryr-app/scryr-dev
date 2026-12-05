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
		activeCamera.position.copy(overview.camera.position);
		activeCamera.far = overview.camera.far;
		activeCamera.updateProjectionMatrix();
		orbit.target.copy(overview.target);
		orbit.update();
	}, [get, camera, controls, layout, view]);
	return null;
}
