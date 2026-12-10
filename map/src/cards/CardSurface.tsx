import { QueryClientContext, useQueryClient } from "@tanstack/react-query";
import { Html } from "@react-three/drei/web/Html";
import { useFrame, useThree } from "@react-three/fiber";
import { type CSSProperties, type ReactNode, useRef } from "react";
import { FrontSide, type Group, NoBlending } from "three";
import { useCardFocus, useVisiblePaneCards } from "./CardFocusContext";
import { CARD_HTML_Z_RANGE, useCardForeground } from "./CardFocusScene";
import { getCardSurfaceLayout } from "./cardSurfaceLayout";
import {
	CardCloseContext,
	CardContentFocusedContext,
	CardContentInteractiveContext,
	CardFocusedBlockContext,
	CardTitleContext,
} from "./CardTitle";
import { currentTheme } from "@/theme/theme";
import styles from "./CardSurface.module.css";

/** The only card-content renderer: ordinary React DOM with native CSS layout. */
export function CardSurface({
	width,
	height,
	focusId,
	color,
	titleInteractive,
	hovered,
	scrollWhenDocked,
	children,
}: {
	width: number;
	height: number;
	focusId: string;
	color: string;
	titleInteractive: boolean;
	hovered: boolean;
	scrollWhenDocked?: boolean;
	children: ReactNode;
}) {
	// Html uses a separate DOM root; keep card data hooks on the app query cache.
	const queryClient = useQueryClient();
	const { focusedIds, isSelecting, cards, focusCard, removeCard } = useCardFocus();
	const closeCard = () => removeCard(focusId);
	const visibleIds = useVisiblePaneCards();
	const focused = visibleIds.includes(focusId);
	const interactive = !isSelecting && (focused || (!focusedIds.length && hovered));
	const canScroll = (focused && interactive) || (scrollWhenDocked && titleInteractive);
	const size = useThree((state) => state.size);
	const foreground = useCardForeground();
	const group = useRef<Group>(null);
	const html = useRef<HTMLDivElement>(null);
	const layout = getCardSurfaceLayout(
		width,
		height,
		size.width,
		size.height,
		focused ? visibleIds.length : 0,
	);
	const card = cards.find((card) => card.id === focusId);
	const themeStyle = {
		"--card-background":
			currentTheme.appearance.content.surfaceOpacity === undefined
				? color
				: `color-mix(in srgb, ${color} ${currentTheme.appearance.content.surfaceOpacity * 100}%, var(--card-surface-underlay, transparent))`,
		backgroundColor: "var(--card-background)",
		zoom: layout.paintScale,
		width: layout.pixelWidth,
		height: layout.pixelHeight,
		pointerEvents: canScroll ? "auto" : "none",
	} as CSSProperties;

	useFrame(() => {
		const wrapper = html.current?.closest<HTMLElement>(`.${styles.layer}`);
		if (!wrapper || !group.current) return;
		// DOM ordering must mirror the foreground pass, including the return trip.
		if (foreground.contains(group.current)) wrapper.style.zIndex = focused ? "999999" : "999998";
		else wrapper.style.zIndex = String(Math.min(999000, Number(wrapper.style.zIndex)));
	}, 0.5);

	return (
		<group ref={group} scale={layout.scale}>
			<Html
				ref={html}
				transform
				occlude="blending"
				distanceFactor={10}
				geometry={
					<planeGeometry
						args={[
							(layout.pixelWidth * layout.paintScale) / 40,
							(layout.pixelHeight * layout.paintScale) / 40,
						]}
					/>
				}
				pointerEvents="none"
				wrapperClass={styles.layer}
				zIndexRange={CARD_HTML_Z_RANGE}
				material={
					<shaderMaterial
						side={FrontSide}
						blending={NoBlending}
						depthWrite
						depthTest
						vertexShader="void main() { gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }"
						fragmentShader="void main() { gl_FragColor = vec4(0.0); }"
					/>
				}
			>
				<QueryClientContext.Provider value={queryClient}>
					<div
						className={styles.surface}
						style={themeStyle}
						data-card-id={focusId}
						data-card-focused={focused}
						data-card-layout-width={layout.pixelWidth}
						role="region"
						aria-label={card?.label ?? "Card"}
						aria-hidden={!interactive && !titleInteractive}
						inert={!interactive && !titleInteractive}
						tabIndex={canScroll ? 0 : -1}
						onPointerDown={(event) => event.stopPropagation()}
						onPointerUp={(event) => event.stopPropagation()}
						onPointerMove={(event) => event.stopPropagation()}
						onClick={(event) => event.stopPropagation()}
						onDoubleClick={(event) => event.stopPropagation()}
						onWheel={(event) => event.stopPropagation()}
					>
						<CardTitleContext.Provider
							value={
								titleInteractive || interactive
									? () => {
											if (focusedIds.includes(focusId)) closeCard();
											else focusCard(focusId);
										}
									: null
							}
						>
							<CardContentInteractiveContext.Provider value={interactive || !!canScroll}>
								<CardCloseContext.Provider value={focused ? closeCard : null}>
									<CardContentFocusedContext.Provider value={focused}>
										<CardFocusedBlockContext.Provider value={focused ? card?.blockId : undefined}>
											{children}
										</CardFocusedBlockContext.Provider>
									</CardContentFocusedContext.Provider>
								</CardCloseContext.Provider>
							</CardContentInteractiveContext.Provider>
						</CardTitleContext.Provider>
					</div>
				</QueryClientContext.Provider>
			</Html>
		</group>
	);
}
