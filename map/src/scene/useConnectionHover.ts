import { useThree } from "@react-three/fiber";
import { useEffect, useState } from "react";
import { Vector3 } from "three";

export type ConnectionPoint = [number, number, number];

export interface ConnectionHover {
	id: string;
	point: ConnectionPoint;
	x: number;
	y: number;
}

interface Route {
	edge: { id: string };
	points: ConnectionPoint[];
}

const hitRadius = 9;

export function useConnectionHover(routes: Route[]) {
	const [hover, setHover] = useState<ConnectionHover>();
	const camera = useThree((state) => state.camera);
	const canvas = useThree((state) => state.gl.domElement);

	useEffect(() => {
		const start = new Vector3();
		const end = new Vector3();
		const worldPoint = new Vector3();
		const segments = routes.flatMap(({ edge, points }) => {
			const vertices = points.map((point) => new Vector3(...point));
			return vertices.slice(0, -1).map((from, index) => ({
				id: edge.id,
				from,
				to: vertices[index + 1],
			}));
		});

		const clear = () => setHover(undefined);
		const move = (event: PointerEvent) => {
			if (
				event.target instanceof Element &&
				event.target.closest("[data-connection-hover-ignore]")
			) {
				clear();
				return;
			}
			const { left, top, width, height } = canvas.getBoundingClientRect();
			const x = event.clientX - left;
			const y = event.clientY - top;
			if (event.buttons || event.pointerType === "touch") {
				clear();
				return;
			}
			if (x < 0 || x > width || y < 0 || y > height) {
				clear();
				return;
			}

			let bestDistance = hitRadius ** 2;
			let hit: ConnectionHover | undefined;
			for (const { id, from, to } of segments) {
				start.copy(from).applyMatrix4(camera.matrixWorldInverse);
				end.copy(to).applyMatrix4(camera.matrixWorldInverse);
				const near = -camera.near;
				if (start.z > near && end.z > near) continue;

				// Clip at the near plane before projecting so a segment cannot fold
				// onto the diagram when the camera passes through its endpoint.
				const startFraction = start.z > near ? (near - start.z) / (end.z - start.z) : 0;
				const endFraction = end.z > near ? (near - start.z) / (end.z - start.z) : 1;
				if (startFraction > 0) start.lerp(end, startFraction);
				if (endFraction < 1) end.lerp(start, 1 - endFraction);
				start.applyMatrix4(camera.projectionMatrix);
				end.applyMatrix4(camera.projectionMatrix);

				const startX = (start.x + 1) * width * 0.5;
				const startY = (1 - start.y) * height * 0.5;
				const dx = (end.x - start.x) * width * 0.5;
				const dy = (start.y - end.y) * height * 0.5;
				const lengthSquared = dx * dx + dy * dy;
				if (!lengthSquared) continue;
				const fraction = Math.max(
					0,
					Math.min(1, ((x - startX) * dx + (y - startY) * dy) / lengthSquared),
				);
				const closestX = startX + dx * fraction;
				const closestY = startY + dy * fraction;
				const distance = (x - closestX) ** 2 + (y - closestY) ** 2;
				if (distance >= bestDistance) continue;

				bestDistance = distance;
				worldPoint.lerpVectors(from, to, startFraction + fraction * (endFraction - startFraction));
				hit = { id, point: worldPoint.toArray(), x: Math.round(closestX), y: Math.round(closestY) };
			}
			setHover((current) =>
				current?.id === hit?.id && current?.x === hit?.x && current?.y === hit?.y ? current : hit,
			);
		};
		const leave = (event: PointerEvent) => {
			if (event.relatedTarget === null) clear();
		};

		// DOM card overlays can stop events or sit outside the canvas subtree.
		// Capture without consuming the event so cards keep their interactions.
		window.addEventListener("pointermove", move, true);
		window.addEventListener("pointerdown", clear, true);
		window.addEventListener("pointercancel", clear, true);
		window.addEventListener("pointerout", leave, true);
		window.addEventListener("wheel", clear, true);
		window.addEventListener("blur", clear);
		return () => {
			window.removeEventListener("pointermove", move, true);
			window.removeEventListener("pointerdown", clear, true);
			window.removeEventListener("pointercancel", clear, true);
			window.removeEventListener("pointerout", leave, true);
			window.removeEventListener("wheel", clear, true);
			window.removeEventListener("blur", clear);
		};
	}, [camera, canvas, routes]);

	return hover;
}
