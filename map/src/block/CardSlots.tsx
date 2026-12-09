import { currentTheme } from "@/theme/theme";
import { type ReactNode, useEffect, useState } from "react";
import { getFocusCardId, useCardFocus } from "@/cards/CardFocusContext";
import { CardSlot, getCardLayout } from "@/cards";
import { CHILD_DIAGRAMS, type MapCardType } from "@/cards/cardTypes";
import { useMapTray } from "@/cards/MapTrayContext";
import { CardType } from "@/graphql/schema.generated";
import { paneBlockId, useMapPane } from "@/scene/mapPane";

export interface CardSlotsProps {
	blockId: string;
	/** Cards in manifest order */
	cards: Array<{ key: string; type: MapCardType; content: ReactNode }>;
	/** Width of individual cards */
	cardWidth: number;
	/** Height of individual cards */
	cardHeight: number;
	/** Color of the parent block */
	blockColor: string;
	/** Half-width of the parent block for positioning */
	blockHalfWidth: number;
	/** Half-depth of the parent block for front-face docking */
	blockHalfDepth: number;
	/** Type of the currently active (front-face) card. */
	activeCardKey: string;
	/** Called when any card in the block is clicked. */
	onCardSelect: (type: MapCardType, key: string) => void;
}

/**
 * CardSlots component manages the dynamic card slots on the right side of a Block.
 * Calculates layout and renders individual CardSlot components.
 * Only one card may be docked to the front face at a time (controlled by Block state).
 */
export function CardSlots({
	blockId,
	cards,
	cardWidth,
	cardHeight,
	blockColor,
	blockHalfWidth,
	blockHalfDepth,
	activeCardKey,
	onCardSelect,
}: CardSlotsProps) {
	const { isSelecting, focusCard, focusedIds } = useCardFocus();
	const { id: pane } = useMapPane();
	const trayBlockId = paneBlockId(blockId, pane);
	const hasFocus = focusedIds.length > 0;
	const { previewCardForBlock, clearCardPreview } = useMapTray();
	const cardLayout = getCardLayout(cards);
	const active =
		cardLayout.find((card) => card.key === activeCardKey) ??
		cardLayout.find((card) => card.type === activeCardKey) ??
		(activeCardKey === CHILD_DIAGRAMS
			? cardLayout.find((card) => card.type === CardType.Info)
			: undefined);
	const slotKeys = JSON.stringify(cardLayout.map(({ key }) => key));
	const [hover, setHover] = useState<{ layout: string; key: string } | null>(null);
	// Focus changes the scene's hit filter, and a refreshed layout replaces hover targets.
	// Neither guarantees a pointer-out event on the previous slot.
	if (hover && (hasFocus || hover.layout !== slotKeys)) setHover(null);
	useEffect(
		() => () => clearCardPreview(trayBlockId),
		[trayBlockId, clearCardPreview, hasFocus, slotKeys],
	);

	return (
		<>
			{cardLayout.map((cardConfig) => {
				const { type, key } = cardConfig;

				return (
					<group
						key={key}
						onPointerOver={(event) => {
							// R3F also delivers hover to farther intersections unless the nearest slot stops it.
							event.stopPropagation();
							if (hasFocus) return;
							setHover({ layout: slotKeys, key });
							previewCardForBlock(trayBlockId, type, key);
						}}
						onPointerOut={() => {
							clearCardPreview(trayBlockId, key);
							setHover((current) => (current?.key === key ? null : current));
						}}
					>
						{/* biome-ignore lint/a11y/noStaticElementInteractions: THREE.Mesh uses R3F pointer events. */}
						<mesh
							position={[blockHalfWidth + 0.035, 0, cardConfig.zOffset]}
							onClick={(event) => {
								event.stopPropagation();
								if (isSelecting) focusCard(getFocusCardId(blockId, key, pane));
								else onCardSelect(type, key);
							}}
						>
							<boxGeometry args={[0.07, cardHeight, 0.075]} />
							<meshBasicMaterial
								color={currentTheme.scene["--scene-selection"]}
								transparent
								opacity={isSelecting ? 0.28 : 0}
								depthWrite={false}
							/>
						</mesh>
						<CardSlot
							focusId={getFocusCardId(blockId, key, pane)}
							config={cardConfig}
							cardWidth={cardWidth}
							cardHeight={cardHeight}
							blockColor={blockColor}
							blockHalfWidth={blockHalfWidth}
							blockHalfDepth={blockHalfDepth}
							isActive={active?.key === key}
							isSlotHovered={hover?.key === key}
							scrollWhenDocked={[
								CardType.Health,
								CardType.Metrics,
								CardType.Vulnerabilities,
								CardType.Secrets,
								CardType.Runtime,
								CHILD_DIAGRAMS,
							].includes(type)}
							onSelect={() => onCardSelect(type, key)}
						/>
					</group>
				);
			})}
		</>
	);
}
