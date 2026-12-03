import { type ReactNode, useEffect, useState } from "react";
import { getFocusCardId, useCardFocus } from "@/cards/CardFocusContext";
import { CardSlot, getCardLayout } from "@/cards";
import { useMapTray } from "@/cards/MapTrayContext";
import type { CardType } from "@/graphql/schema.generated";

export interface CardSlotsProps {
	blockId: string;
	/** Cards in manifest order */
	cards: Array<{ type: CardType; content: ReactNode }>;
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
	activeCardType: CardType;
	/** Called when any card in the block is clicked. */
	onCardSelect: (type: CardType) => void;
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
	activeCardType,
	onCardSelect,
}: CardSlotsProps) {
	const { isSelecting, focusCard } = useCardFocus();
	const { previewCardForBlock, clearCardPreview } = useMapTray();
	const cardLayout = getCardLayout(cards);
	const [hoveredSlot, setHoveredSlot] = useState<CardType | null>(null);
	const slotKeys = cardLayout.map(({ type }) => type).join("|");
	useEffect(() => {
		// A refreshed slot layout replaces hover targets without pointer-out events.
		if (slotKeys) setHoveredSlot(null);
		return () => clearCardPreview(blockId);
	}, [blockId, clearCardPreview, slotKeys]);

	return (
		<>
			{cardLayout.map((cardConfig) => {
				const { type } = cardConfig;

				return (
					<group
						key={type}
						onPointerOver={(event) => {
							// R3F also delivers hover to farther intersections unless the nearest slot stops it.
							event.stopPropagation();
							setHoveredSlot(type);
							previewCardForBlock(blockId, type);
						}}
						onPointerOut={() => {
							clearCardPreview(blockId, type);
							setHoveredSlot((current) => (current === type ? null : current));
						}}
					>
						{/* biome-ignore lint/a11y/noStaticElementInteractions: THREE.Mesh uses R3F pointer events. */}
						<mesh
							position={[blockHalfWidth + 0.035, 0, cardConfig.zOffset]}
							onClick={(event) => {
								event.stopPropagation();
								if (isSelecting) focusCard(getFocusCardId(blockId, type));
								else onCardSelect(type);
							}}
						>
							<boxGeometry args={[0.07, cardHeight, 0.075]} />
							<meshBasicMaterial
								color="#93c5fd"
								transparent
								opacity={isSelecting ? 0.28 : 0}
								depthWrite={false}
							/>
						</mesh>
						<CardSlot
							focusId={getFocusCardId(blockId, type)}
							config={cardConfig}
							cardWidth={cardWidth}
							cardHeight={cardHeight}
							blockColor={blockColor}
							blockHalfWidth={blockHalfWidth}
							blockHalfDepth={blockHalfDepth}
							isActive={activeCardType === type}
							isSlotHovered={hoveredSlot === type}
							onSelect={() => onCardSelect(type)}
						/>
					</group>
				);
			})}
		</>
	);
}
