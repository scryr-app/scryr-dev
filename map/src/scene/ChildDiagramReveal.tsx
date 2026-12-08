import { useFrame } from "@react-three/fiber";
import { useRef, useState, type ReactNode } from "react";
import type { Group } from "three";

/** Let a child map rise from its floor as the camera arrives. */
export function ChildDiagramReveal({ children }: { children: ReactNode }) {
	const group = useRef<Group>(null);
	const elapsed = useRef(0);
	const [animated] = useState(
		() =>
			Boolean(window.history.state?.diagramParent) &&
			!window.matchMedia("(prefers-reduced-motion: reduce)").matches,
	);
	const animate = useRef(animated);
	useFrame((_, delta) => {
		if (!group.current || !animate.current) return;
		elapsed.current += delta;
		const progress = Math.min(1, elapsed.current / 1.8);
		const eased = 1 - (1 - progress) ** 3;
		group.current.scale.y = 0.02 + 0.98 * eased;
		if (progress === 1) animate.current = false;
	});
	return (
		<group ref={group} scale={[1, animated ? 0.02 : 1, 1]}>
			{children}
		</group>
	);
}
