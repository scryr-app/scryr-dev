import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import type { MeshStandardMaterial } from "three";
import { currentTheme } from "@/theme/theme";
import { createFloorTexture } from "./floorTexture";

export function MapFloor() {
	const inks = currentTheme.scene;
	const floor = currentTheme.appearance.floor;
	const floorMaterial = useRef<MeshStandardMaterial>(null);
	const texture = useMemo(
		() => createFloorTexture(...floor.tiles, inks, floor.pattern),
		[floor, inks],
	);
	useEffect(() => () => texture?.dispose(), [texture]);
	useFrame(({ clock }) => {
		const texture = floorMaterial.current?.map;
		if (!texture) return;
		const elapsed = clock.getElapsedTime();
		if (floor.pattern === "stars") {
			texture.center.set(0.5, 0.5);
			texture.rotation = elapsed * 0.0025;
		} else if (floor.pattern === "seabed") {
			texture.offset.x = elapsed * 0.008;
			texture.offset.y = elapsed * 0.014;
		}
	});
	return (
		<>
			<mesh rotation-x={-Math.PI / 2} position={[0, -0.025, 0]} receiveShadow>
				<planeGeometry args={[52, 52]} />
				<meshStandardMaterial
					ref={floorMaterial}
					map={texture}
					color={currentTheme.scene["--scene-material-neutral"]}
					transparent
					opacity={floor.opacity}
					roughness={floor.roughness}
					metalness={floor.metalness}
				/>
			</mesh>
			<gridHelper
				args={[50, 50, floor.gridMajor, floor.gridMinor]}
				onUpdate={(helper) => {
					helper.material.transparent = true;
					helper.material.opacity = floor.gridOpacity;
				}}
			/>
		</>
	);
}
