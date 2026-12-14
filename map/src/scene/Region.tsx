import { FLOOR_SIGN_THICKNESS } from "./layout";
import { SceneText } from "@/scene/SceneText";
import { useEffect, useMemo, useRef } from "react";
import type { Group } from "three";
import * as THREE from "three";
import { GlowFrame } from "@/components/GlowFrame";
import { useCrystalGlowTexture, useGroundTexture } from "@/theme/textures";
import { sceneLabelColor } from "@/theme/sceneColors";
import { currentTheme } from "@/theme/theme";

export interface RegionProps {
	/** Top-left corner [x, y?, z?] - y defaults to 0, z defaults to 0 */
	p1: [number] | [number, number] | [number, number, number];
	/** Top-right corner [x, y?, z?] - y defaults to 0, z defaults to 0 */
	p2: [number] | [number, number] | [number, number, number];
	/** Bottom-right corner [x, y?, z?] - y defaults to 0, z defaults to 0 */
	p3: [number] | [number, number] | [number, number, number];
	/** Bottom-left corner [x, y?, z?] - y defaults to 0, z defaults to 0 */
	p4: [number] | [number, number] | [number, number, number];
	/** Plane color (hex or CSS color) */
	color?: string;
	/** Text color for the region boundary */
	labelColor?: string;
	/** Transparency (0-1) */
	opacity?: number;
	/** Shading style */
	shading?: "none" | "subtle";
	/** Stacking order used to resolve Z-fighting when regions overlap (0 = bottom) */
	zIndex?: number;
	/** Draw a contrasting boundary when adjacent surfaces share a tint. */
	outline?: boolean;
}

export interface SignProps {
	/** Label text to display on the sign */
	label: string;
	/** Background color of the sign panel */
	color?: string;
	/** Text color */
	labelColor?: string;
	fontSize: number;
	width: number;
	depth: number;
}

/** A shallow plaque, rotated onto the floor by MapRegions. */
export function Sign({
	label,
	color = currentTheme.scene["--scene-sign"],
	labelColor = currentTheme.scene["--scene-sign-text"],
	fontSize,
	width,
	depth,
}: SignProps) {
	const signColor = currentTheme.appearance.regions.signColor ?? color;
	const ink = sceneLabelColor(currentTheme.scene, labelColor, signColor, 1);

	return (
		<group>
			<mesh>
				<boxGeometry args={[width, depth, FLOOR_SIGN_THICKNESS]} />
				{/* Opaque, unlit paint keeps the wire and scene lighting out of the lettering. */}
				<meshBasicMaterial color={signColor} toneMapped={false} />
			</mesh>
			<SceneText
				position={[0, 0, FLOOR_SIGN_THICKNESS / 2 + 0.001]}
				fontSize={fontSize}
				whiteSpace="nowrap"
				fitWidth={width - 0.12}
				color={ink}
				material-toneMapped={false}
				strokeWidth="1.5%"
				strokeColor={ink}
				anchorX="center"
				anchorY="middle"
			>
				{label}
			</SceneText>
		</group>
	);
}

/**
 * 3D Region Component for React Three Fiber
 * Renders a flat plane defined by four corner points
 * Perfect for defining areas or zones in 3D scenes
 */
export function Region({
	p1,
	p2,
	p3,
	p4,
	color = currentTheme.scene["--scene-region"],
	labelColor = currentTheme.scene["--scene-sign-text"],
	opacity = 1,
	shading = "subtle",
	zIndex = 0,
	outline = false,
}: RegionProps) {
	const groupRef = useRef<Group>(null);

	// Normalize positions to 3D coordinates
	const normalizePos = (
		p: [number] | [number, number] | [number, number, number],
	): THREE.Vector3 => {
		return p.length === 3 ? new THREE.Vector3(...p) : new THREE.Vector3(p[0], 0, p[1] ?? 0);
	};

	const pos1 = normalizePos(p1);
	const pos2 = normalizePos(p2);
	const pos3 = normalizePos(p3);
	const pos4 = normalizePos(p4);

	// Calculate plane center and normal
	const center = pos1.clone().add(pos2).add(pos3).add(pos4).multiplyScalar(0.25);

	// Calculate edges to determine plane orientation
	const edge1 = pos2.clone().sub(pos1);
	const edge2 = pos4.clone().sub(pos1);

	// Calculate normal vector
	const normal = edge1.clone().cross(edge2).normalize();

	// Create quaternion to orient plane along normal
	const quaternion = new THREE.Quaternion();
	const zAxis = new THREE.Vector3(0, 0, 1);
	quaternion.setFromUnitVectors(zAxis, normal);

	// Calculate plane dimensions
	const width = Math.sqrt(edge1.x ** 2 + edge1.y ** 2 + edge1.z ** 2);
	const height = Math.sqrt(edge2.x ** 2 + edge2.y ** 2 + edge2.z ** 2);

	// Build a plane geometry and (optionally) apply subtle vertex-color shading
	const planeGeometry = useMemo(() => {
		const geo = new THREE.PlaneGeometry(width, height, 1, 1);
		if (shading === "subtle") {
			// Compute per-vertex colors based on base color and vertex position
			const base = new THREE.Color(color);
			const posAttr = geo.getAttribute("position");
			const count = posAttr.count;
			const colors = new Float32Array(count * 3);

			// Determine half extents for normalization
			let maxX = 0;
			let maxY = 0;
			for (let i = 0; i < count; i++) {
				const x = posAttr.getX(i);
				const y = posAttr.getY(i);
				maxX = Math.max(maxX, Math.abs(x));
				maxY = Math.max(maxY, Math.abs(y));
			}

			for (let i = 0; i < count; i++) {
				const x = posAttr.getX(i);
				const y = posAttr.getY(i);
				const nx = maxX > 0 ? x / maxX : 0;
				const ny = maxY > 0 ? y / maxY : 0;
				// Subtle gradient factor: range ~[-0.07, 0.07]
				const f = Math.max(-0.07, Math.min(0.07, 0.05 * nx + 0.05 * ny));
				const shaded = base.clone().multiplyScalar(1 + f);
				colors[i * 3 + 0] = shaded.r;
				colors[i * 3 + 1] = shaded.g;
				colors[i * 3 + 2] = shaded.b;
			}

			geo.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
		}
		return geo;
	}, [width, height, color, shading]);

	useEffect(() => () => planeGeometry.dispose(), [planeGeometry]);
	const regionColor = currentTheme.appearance.regions.tint ?? color;
	const groundTexture = useGroundTexture(regionColor, width, height);
	const regionGlowTexture = useCrystalGlowTexture();
	const regionMaterial = currentTheme.appearance.walls;

	const planeUp = normal.clone().negate();

	return (
		<group ref={groupRef} position={center.toArray() as [number, number, number]}>
			{/* 3D plane with optional subtle shading */}
			{/* Use white when vertex colors or texture carry the color, to avoid double-multiply */}
			<mesh quaternion={quaternion} geometry={planeGeometry} receiveShadow renderOrder={zIndex}>
				<meshPhysicalMaterial
					color={groundTexture ? currentTheme.scene["--scene-material-neutral"] : regionColor}
					map={groundTexture ?? undefined}
					{...regionMaterial}
					emissive={regionColor}
					emissiveMap={regionGlowTexture ?? undefined}
					ior={1.48}
					thickness={0.18}
					attenuationColor={regionColor}
					attenuationDistance={1.2}
					side={THREE.DoubleSide}
					transparent={opacity < 1}
					opacity={opacity}
					roughness={currentTheme.appearance.regions.roughness}
					vertexColors={shading === "subtle" && !groundTexture}
					polygonOffset
					polygonOffsetFactor={-1 - zIndex}
					polygonOffsetUnits={-1 - zIndex * 4}
				/>
			</mesh>
			{outline && (
				<lineSegments
					quaternion={quaternion}
					position={planeUp.clone().multiplyScalar(0.01)}
					raycast={() => {}}
				>
					<edgesGeometry args={[planeGeometry]} />
					<lineBasicMaterial
						color={sceneLabelColor(currentTheme.scene, labelColor, regionColor, 1)}
						transparent
						opacity={0.7}
						toneMapped={false}
					/>
				</lineSegments>
			)}
			{currentTheme.appearance.regions.frame > 0 && (
				<group
					quaternion={quaternion}
					position={planeUp.clone().multiplyScalar(0.012 + zIndex * 0.002)}
				>
					<GlowFrame
						width={width}
						height={height}
						color={color}
						strength={currentTheme.appearance.regions.frame}
					/>
				</group>
			)}
		</group>
	);
}
