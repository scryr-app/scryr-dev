import type { Vector3 } from "three";
import type { OrbitControls } from "three-stdlib";
import type { FocusBlock } from "./blockFocus";

export const BLOCK_TRANSITION_MS = 1900;

/** Progress runs from the overview (0) to the inside of the block (1). */
export function blockCameraPath(
	ctrl: OrbitControls,
	start: Vector3,
	target: Vector3,
	center: Vector3,
	{ width, height, depth }: Pick<FocusBlock, "width" | "height" | "depth">,
) {
	const direction = start.clone().sub(target).normalize();
	const approach = center.clone().addScaledVector(direction, Math.max(width, height) * 1.5);
	const inside = center.clone().addScaledVector(direction, Math.min(width, height, depth) * 0.2);
	return (progress: number) => {
		const framing = Math.min(1, progress / 0.48);
		const dolly = Math.max(0, (progress - 0.48) / 0.52);
		const ease = framing * framing * (3 - 2 * framing);
		ctrl.target.lerpVectors(target, center, ease);
		ctrl.object.position.lerpVectors(start, approach, ease).lerp(inside, dolly * dolly);
		ctrl.update();
	};
}
