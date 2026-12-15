import { PerspectiveCamera, Spherical, Vector3 } from "three";
import type { OrbitControls } from "three-stdlib";

import { blockCameraPath, BLOCK_TRANSITION_MS } from "./blockCameraPath";
import { type FocusBlock, getBlockFocus } from "./blockFocus";
import { getFocusViewport } from "./focusViewport";

type OverviewProvider = (topDown: boolean) => { camera: PerspectiveCamera; target: Vector3 };

function clearInertia(ctrl: OrbitControls) {
	const damping = ctrl.enableDamping;
	ctrl.enableDamping = false;
	ctrl.update();
	ctrl.enableDamping = damping;
}

export function createCameraStore() {
	let overview: OverviewProvider | undefined;
	function resetView(ctrl: OrbitControls | null, topDown: boolean) {
		if (!ctrl || !overview || !(ctrl.object instanceof PerspectiveCamera)) return;
		const { camera, target } = overview(topDown);
		clearInertia(ctrl);
		ctrl.object.zoom = camera.zoom;
		ctrl.object.far = camera.far;
		ctrl.object.updateProjectionMatrix();
		ctrl.object.position.copy(camera.position);
		ctrl.target.copy(target);
		ctrl.update();
	}

	const registeredBlocks = new Map<string, FocusBlock>();
	return {
		controls: null as OrbitControls | null,

		setControls(controls: OrbitControls | null) {
			this.controls = controls;
		},

		async enterBlock(id: string, signal: AbortSignal, onInside: () => void) {
			const ctrl = this.controls;
			const block = registeredBlocks.get(id);
			if (!ctrl || !block || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
				if (!signal.aborted) onInside();
				return;
			}

			const start = ctrl.object.position.clone();
			const target = ctrl.target.clone();
			const center = new Vector3(...block.position);
			const move = blockCameraPath(ctrl, start, target, center, block);
			const restore = () => {
				if (this.controls !== ctrl) return;
				ctrl.target.copy(target);
				ctrl.object.position.copy(start);
				ctrl.update();
			};
			signal.addEventListener("abort", restore, { once: true });
			const began = performance.now();
			let entered = false;
			await new Promise<void>((resolve) => {
				const step = (now: number) => {
					if (signal.aborted || this.controls !== ctrl) return resolve();
					// Frame the selected building first, then cross its surface.
					const progress = Math.min(1, (now - began) / BLOCK_TRANSITION_MS);
					move(progress);
					if (!entered && progress >= 0.8) {
						entered = true;
						onInside();
					}
					if (progress < 1) requestAnimationFrame(step);
					else resolve();
				};
				requestAnimationFrame(step);
			});
		},

		registerBlock(block: FocusBlock & { id: string }) {
			registeredBlocks.set(block.id, block);

			return () => {
				registeredBlocks.delete(block.id);
			};
		},

		focusBlock(block: FocusBlock) {
			const ctrl = this.controls;
			if (!ctrl || !(ctrl.object instanceof PerspectiveCamera)) return;
			// Finish pending orbit/pan inertia before applying the fitted pose.
			clearInertia(ctrl);
			const focus = getBlockFocus(block, ctrl.object, registeredBlocks.values(), {
				minPolarAngle: ctrl.minPolarAngle,
				maxPolarAngle: ctrl.maxPolarAngle,
				viewport: getFocusViewport(ctrl.domElement),
			});
			ctrl.target.copy(focus.target);
			ctrl.object.position.copy(focus.position);
			ctrl.update();
		},

		registerOverview(provider: OverviewProvider) {
			overview = provider;
			return () => {
				if (overview === provider) overview = undefined;
			};
		},

		setTopDownView() {
			resetView(this.controls, true);
		},

		setIsometricView() {
			resetView(this.controls, false);
		},

		zoomIn(factor = 0.97) {
			const ctrl = this.controls;
			if (!ctrl) return;
			const offset = new Vector3().subVectors(ctrl.object.position, ctrl.target);
			offset.multiplyScalar(factor);
			ctrl.object.position.copy(ctrl.target).add(offset);
			ctrl.update();
		},

		zoomOut(factor = 0.97) {
			const ctrl = this.controls;
			if (!ctrl) return;
			const offset = new Vector3().subVectors(ctrl.object.position, ctrl.target);
			offset.multiplyScalar(1 / factor);
			ctrl.object.position.copy(ctrl.target).add(offset);
			ctrl.update();
		},

		panUp(distance = 0.08) {
			if (this.controls) {
				this.controls.target.y += distance;
				this.controls.object.position.y += distance;
				this.controls.update();
			}
		},

		panDown(distance = 0.08) {
			if (this.controls) {
				this.controls.target.y -= distance;
				this.controls.object.position.y -= distance;
				this.controls.update();
			}
		},

		panLeft(distance = 0.08) {
			if (this.controls) {
				this.controls.target.x -= distance;
				this.controls.object.position.x -= distance;
				this.controls.update();
			}
		},

		panRight(distance = 0.08) {
			if (this.controls) {
				this.controls.target.x += distance;
				this.controls.object.position.x += distance;
				this.controls.update();
			}
		},

		rotateLeft(angle = 0.02) {
			const ctrl = this.controls;
			if (!ctrl) return;
			const offset = new Vector3().subVectors(ctrl.object.position, ctrl.target);
			const spherical = new Spherical().setFromVector3(offset);
			spherical.theta -= angle;
			spherical.makeSafe();
			offset.setFromSpherical(spherical);
			ctrl.object.position.copy(ctrl.target).add(offset);
			ctrl.update();
		},

		rotateRight(angle = 0.02) {
			const ctrl = this.controls;
			if (!ctrl) return;
			const offset = new Vector3().subVectors(ctrl.object.position, ctrl.target);
			const spherical = new Spherical().setFromVector3(offset);
			spherical.theta += angle;
			spherical.makeSafe();
			offset.setFromSpherical(spherical);
			ctrl.object.position.copy(ctrl.target).add(offset);
			ctrl.update();
		},

		rotateUp(angle = 0.02) {
			const ctrl = this.controls;
			if (!ctrl) return;
			const offset = new Vector3().subVectors(ctrl.object.position, ctrl.target);
			const spherical = new Spherical().setFromVector3(offset);
			spherical.phi = Math.max(
				ctrl.minPolarAngle,
				Math.min(ctrl.maxPolarAngle, spherical.phi - angle),
			);
			spherical.makeSafe();
			offset.setFromSpherical(spherical);
			ctrl.object.position.copy(ctrl.target).add(offset);
			ctrl.update();
		},

		rotateDown(angle = 0.02) {
			const ctrl = this.controls;
			if (!ctrl) return;
			const offset = new Vector3().subVectors(ctrl.object.position, ctrl.target);
			const spherical = new Spherical().setFromVector3(offset);
			spherical.phi = Math.max(
				ctrl.minPolarAngle,
				Math.min(ctrl.maxPolarAngle, spherical.phi + angle),
			);
			spherical.makeSafe();
			offset.setFromSpherical(spherical);
			ctrl.object.position.copy(ctrl.target).add(offset);
			ctrl.update();
		},
	};
}

export const cameraStore = createCameraStore();
export type SceneCamera = ReturnType<typeof createCameraStore>;
