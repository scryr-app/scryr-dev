import { Text, type TextProps } from "@react-three/drei/core/Text";
import { currentTheme } from "@/theme/theme";

// Troika needs the font file and optical correction directly, independent of CSS.
export function SceneText({
	fontSize = 1,
	fitWidth,
	...props
}: Omit<TextProps, "font" | "onSync"> & { fitWidth?: number }) {
	return (
		<Text
			{...props}
			font={currentTheme.labelFont}
			fontSize={fontSize * currentTheme.labelScale}
			onSync={(text) => {
				if (fitWidth === undefined) return;
				const [left, , right] = text.textRenderInfo.blockBounds;
				const width = right - left;
				text.scale.setScalar(width > 0 ? Math.min(1, fitWidth / width) : 1);
			}}
		/>
	);
}
