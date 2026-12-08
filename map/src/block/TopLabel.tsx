import { Billboard } from "@react-three/drei/core/Billboard";
import { Text } from "@react-three/drei/core/Text";
import { useRef } from "react";
import type { Mesh } from "three";
import { sceneLabelColor } from "@/theme/sceneColors";
import { currentTheme } from "@/theme/theme";
import { BLOCK_LABEL_LIFT } from "./dimensions";

const TOP_LABEL_FONT_SIZE = 0.28;
const TOP_LABEL_HORIZONTAL_PADDING = 0.2;
const BACKING_PADDING_X = 0.08;
const BACKING_PADDING_Y = 0.025;
const TOP_LABEL_RENDER_ORDER = 1;

export interface TopLabelProps {
	/** Icon emoji to display before the name */
	icon: string;
	/** Name/title of the block */
	name: string;
	/** Text color */
	fontColor?: string;
	/** Half-height of the block for positioning */
	hh: number;
	/** Width of the block that the label must fit within */
	width: number;
}

export function TopLabel({ icon, name, fontColor, hh, width }: TopLabelProps) {
	const backing = useRef<Mesh>(null);
	const label = `${icon} ${name}`.replace(/\s+/g, " ").trim();
	const { scene } = currentTheme;
	const surface = scene["--scene-block-title-background"];
	const ink = fontColor
		? sceneLabelColor(scene, fontColor, surface, 1)
		: scene["--scene-block-title-text"];
	const maxLabelWidth = Math.max(0, width - TOP_LABEL_HORIZONTAL_PADDING);

	if (!label || !maxLabelWidth) return null;

	return (
		// Draw in the transparent pass above scene geometry, with nearer titles
		// covering farther ones where they overlap.
		<Billboard key={width} position={[0, hh + BLOCK_LABEL_LIFT, 0]}>
			<mesh ref={backing} visible={false} renderOrder={TOP_LABEL_RENDER_ORDER}>
				<planeGeometry />
				<meshBasicMaterial
					color={surface}
					transparent
					depthTest={false}
					depthWrite={false}
					toneMapped={false}
				/>
			</mesh>
			<Text
				position-z={0.001}
				renderOrder={TOP_LABEL_RENDER_ORDER}
				fontSize={TOP_LABEL_FONT_SIZE}
				color={ink}
				anchorX="center"
				anchorY="middle"
				whiteSpace="nowrap"
				onSync={(text) => {
					const [left, bottom, right, top] = text.textRenderInfo.blockBounds;
					const paddedWidth = right - left + 2 * BACKING_PADDING_X;
					const scale = Math.min(1, maxLabelWidth / paddedWidth);
					text.scale.setScalar(scale);
					if (backing.current) {
						backing.current.position.set(
							((left + right) / 2) * scale,
							((bottom + top) / 2) * scale,
							0,
						);
						backing.current.scale.set(
							paddedWidth * scale,
							(top - bottom + 2 * BACKING_PADDING_Y) * scale,
							1,
						);
						backing.current.visible = true;
					}
				}}
			>
				<meshBasicMaterial transparent depthTest={false} depthWrite={false} toneMapped={false} />
				{label}
			</Text>
		</Billboard>
	);
}
