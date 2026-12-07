import type { SceneColors } from "@/theme/sceneColors";
import { useFrame } from "@react-three/fiber";
import { useMemo, useRef } from "react";
import {
	Color,
	DynamicDrawUsage,
	type BufferAttribute,
	type CurvePath,
	type ShaderMaterial,
	Vector3,
} from "three";

const vertexShader = `
	uniform float viewportHeight;
	attribute vec2 sparkle;
	varying float glow;

	void main() {
		vec4 view = modelViewMatrix * vec4(position, 1.0);
		// Put the glow on the surface of the wire without moving its screen position.
		view.xyz *= 1.0 - 0.055 / max(0.1, -view.z);
		gl_Position = projectionMatrix * view;
		gl_PointSize = clamp(
			viewportHeight * projectionMatrix[1][1] * sparkle.y / max(0.01, -2.0 * view.z),
			1.0, 64.0
		);
		glow = sparkle.x;
	}
`;

const fragmentShader = `
	uniform vec3 haloColor;
	uniform vec3 coreColor;
	varying float glow;

	void main() {
		vec2 p = abs(gl_PointCoord - 0.5) * 2.0;
		float radius = length(p);
		float halo = exp(-5.5 * radius * radius) * (1.0 - smoothstep(0.55, 1.0, radius));
		float core = exp(-24.0 * radius * radius);
		float rays = exp(-34.0 * min(p.x, p.y) - 6.0 * max(p.x, p.y));
		float alpha = glow * (0.4 * halo + 0.45 * core + 0.15 * rays);
		gl_FragColor = vec4(mix(haloColor, coreColor, max(core, rays)), alpha);
		#include <colorspace_fragment>
	}
`;

export type ConnectionFlow = "forward" | "reverse" | "both" | "undirected";
const motesPerTrail = 7;

export function ConnectionPulse({
	path,
	flow,
	index,
	active,
	colors,
}: {
	path: CurvePath<Vector3>;
	flow: ConnectionFlow;
	index: number;
	active: boolean;
	colors: SceneColors;
}) {
	const position = useRef<BufferAttribute>(null);
	const sparkle = useRef<BufferAttribute>(null);
	const material = useRef<ShaderMaterial>(null);
	const trails = flow === "both" || flow === "undirected" ? 2 : 1;
	const count = motesPerTrail * trails;
	const { positions, sparkles, point } = useMemo(
		() => ({
			positions: new Float32Array(count * 3),
			sparkles: new Float32Array(count * 2),
			point: new Vector3(),
		}),
		[count],
	);
	const uniforms = useMemo(
		() => ({
			viewportHeight: { value: 1 },
			haloColor: { value: new Color(colors["--scene-pulse-halo"]) },
			coreColor: { value: new Color(colors["--scene-pulse-core"]) },
		}),
		[colors],
	);
	const length = path.getLength();
	const travel = Math.max(2.4, Math.min(9, length / (active ? 2.2 : 1.2)));
	const cycle = travel + (active ? 0.5 : 2.8);
	const range = flow === "undirected" ? 0.5 : 1;
	const spacing = Math.min(0.037, 0.085 / (length * range));

	useFrame(({ clock, size, gl }) => {
		if (!position.current || !sparkle.current || !material.current) return;
		const time = clock.elapsedTime;
		const progress = (((time / cycle + index * 0.618) % 1) * cycle) / travel;
		material.current.uniforms.viewportHeight.value = size.height * gl.getPixelRatio();

		for (let trail = 0; trail < trails; trail++) {
			const reverse = flow === "reverse" || trail === 1;
			const start = flow === "undirected" ? 0.5 : reverse ? 1 : 0;
			for (let mote = 0; mote < motesPerTrail; mote++) {
				const i = trail * motesPerTrail + mote;
				const along = progress - mote * spacing;
				if (along <= 0 || along >= 1) {
					sparkle.current.setX(i, 0);
					continue;
				}
				path.getPoint(start + (reverse ? -1 : 1) * range * along, point);
				position.current.setXYZ(i, point.x, point.y, point.z);
				const taper = 1 - mote / motesPerTrail;
				const twinkle = 0.82 + 0.18 * Math.sin(time * 8 + mote * 2.4 + index);
				const fade = Math.min(1, along * 8, (1 - along) * 8);
				sparkle.current.setXY(
					i,
					fade * taper * twinkle * (active ? 0.76 : 0.52),
					(active ? 0.54 : 0.43) * (0.35 + 0.65 * taper),
				);
			}
		}
		position.current.needsUpdate = true;
		sparkle.current.needsUpdate = true;
	});

	return (
		<points frustumCulled={false} raycast={() => {}}>
			<bufferGeometry>
				<bufferAttribute
					ref={position}
					attach="attributes-position"
					args={[positions, 3]}
					usage={DynamicDrawUsage}
				/>
				<bufferAttribute
					ref={sparkle}
					attach="attributes-sparkle"
					args={[sparkles, 2]}
					usage={DynamicDrawUsage}
				/>
			</bufferGeometry>
			<shaderMaterial
				ref={material}
				vertexShader={vertexShader}
				fragmentShader={fragmentShader}
				uniforms={uniforms}
				transparent
				depthWrite={false}
			/>
		</points>
	);
}
