import { PerspectiveCamera, Spherical, Vector3 } from "three";
import type { OrbitControls } from "three-stdlib";
import { currentTheme } from "@/theme/theme";

import { type FocusBlock, getBlockFocus } from "./blockFocus";
import { getFocusViewport } from "./focusViewport";

const registeredBlocks = new Map<string, FocusBlock>();

/**
 * Module-level singleton so non-diagram components (e.g. MapTray)
 * can trigger camera actions without prop-drilling.
 */
export const cameraStore = {
	controls: null as OrbitControls | null,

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
		const direction = start.clone().sub(target).normalize();
		const approach = center
			.clone()
			.addScaledVector(direction, Math.max(block.width, block.height) * 1.5);
		const inside = center
			.clone()
			.addScaledVector(direction, Math.min(block.width, block.height, block.depth) * 0.2);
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
				const progress = Math.min(1, (now - began) / 1900);
				const framing = Math.min(1, progress / 0.48);
				const dolly = Math.max(0, (progress - 0.48) / 0.52);
				const ease = framing * framing * (3 - 2 * framing);
				ctrl.target.lerpVectors(target, center, ease);
				ctrl.object.position.lerpVectors(start, approach, ease).lerp(inside, dolly * dolly);
				ctrl.update();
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
		const damping = ctrl.enableDamping;
		ctrl.enableDamping = false;
		ctrl.update();
		ctrl.enableDamping = damping;
		const focus = getBlockFocus(block, ctrl.object, registeredBlocks.values(), {
			minPolarAngle: ctrl.minPolarAngle,
			maxPolarAngle: ctrl.maxPolarAngle,
			viewport: getFocusViewport(ctrl.domElement),
		});
		ctrl.target.copy(focus.target);
		ctrl.object.position.copy(focus.position);
		ctrl.update();
	},

	setTopDownView() {
		const ctrl = this.controls;
		if (!ctrl) return;
		const distance = ctrl.object.position.distanceTo(ctrl.target);
		ctrl.object.position.set(ctrl.target.x, ctrl.target.y + distance, ctrl.target.z);
		ctrl.update();
	},

	setIsometricView() {
		const ctrl = this.controls;
		if (!ctrl) return;
		const distance = ctrl.object.position.distanceTo(ctrl.target);
		const direction = new Vector3(...currentTheme.appearance.view.position).normalize();
		ctrl.object.position.copy(ctrl.target).addScaledVector(direction, distance);
		ctrl.update();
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
