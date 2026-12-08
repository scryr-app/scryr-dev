import { type ReactNode, useEffect, useState } from "react";
import { cameraStore } from "@/camera";
import {
	HealthCard,
	InfoCard,
	MetricsCard,
	RuntimeCard,
	SettingCard,
	VulnerabilitiesCard,
} from "@/cards";
import { CHILD_DIAGRAMS, type DisplayCard, identifyCards } from "@/cards/cardTypes";
import { ChildDiagramsCard, type ChildDiagramCatalog } from "@/cards/ChildDiagramsCard";
import { useMapTray } from "@/cards/MapTrayContext";
import type { TestOutcomeScale } from "@/cards/TestResults";
import type { GetBlocksQuery } from "@/graphql/generated";
import { CardType } from "@/graphql/schema.generated";
import { sceneLabelColor } from "@/theme/sceneColors";
import { currentTheme } from "@/theme/theme";
import { CardSlots } from "./CardSlots";
import { BLOCK_CENTER_HEIGHT, BLOCK_DIMENSIONS } from "./dimensions";
import { TopLabel } from "./TopLabel";
import { Walls } from "./Walls";

export interface BlockLink {
	siteName?: string | null;
	httpUrl?: string | null;
}

export interface BlockProps {
	diagramCatalog?: ChildDiagramCatalog;
	position?: [number, number, number];
	color?: string;
	name?: string;
	icon?: string;
	fontColor?: string;
	width?: number;
	height?: number;
	depth?: number;
	description?: string;
	classification?: string;
	version?: string;
	languages?: string[];
	frameworks?: string[];
	owners?: string;
	metricTools?: string[];
	docs?: BlockLink[];
	website?: BlockLink[];
	blockData?: GetBlocksQuery["blocks"][number];
	diagramCommitSha?: string | null;
	testOutcomeScale?: TestOutcomeScale;
	verificationConnections?: ReadonlySet<string>;
	onShowVerificationConnection?: (target: string) => void;
	onBlockSelect?: () => void;
}

/**
 * Block component represents a 3D building/service in the architecture map.
 * Features:
 * - Custom 5-face geometry (no right face for card slots)
 * - Inner walls with lighter color for depth
 * - Top label with icon and name
 * - Dynamic card slots on the right side
 * - Front-facing metadata display
 */
export function Block({
	diagramCatalog,
	position = [0, 0, 0],
	color = currentTheme.surface,
	name = "",
	icon = "",
	fontColor = sceneLabelColor(
		currentTheme.scene,
		currentTheme.fontColor,
		color,
		currentTheme.appearance.textures.wallBrightness,
	),
	width = BLOCK_DIMENSIONS.width,
	height = BLOCK_DIMENSIONS.height,
	depth = BLOCK_DIMENSIONS.depth,
	description,
	classification,
	version,
	languages = [],
	frameworks = [],
	owners,
	metricTools = [],
	docs = [],
	website = [],
	blockData,
	diagramCommitSha,
	testOutcomeScale,
	verificationConnections,
	onShowVerificationConnection,
	onBlockSelect,
}: BlockProps) {
	const hw = width / 2;
	const hh = height / 2;
	const hd = depth / 2;
	const blockFocusId = blockData?.name ?? name;

	/** Individual card choices override the shared toolbar selection. */
	const { getActiveCardKey, selectCardForBlock, selectBlock } = useMapTray();
	const identified = blockData ? identifyCards(blockData.cards, blockData.connectionDetails) : [];
	const hasChildDiagrams = identified.some(({ key }) => key === CHILD_DIAGRAMS);
	const activeCardKey = getActiveCardKey(
		blockFocusId,
		hasChildDiagrams ? CHILD_DIAGRAMS : CardType.Info,
	);
	const [highlightChildDiagram, setHighlightChildDiagram] = useState(false);
	const handleBlockSelect = () => {
		if (!blockData?.name) {
			return;
		}

		selectBlock(blockData.name, blockData.lineNumber ?? null);
		onBlockSelect?.();
	};

	const CARD_MARGIN = 0.1; // world-unit margin around all edges
	const cardWidth = width - 2 * CARD_MARGIN;
	const cardHeight = height - 2 * CARD_MARGIN;

	const overviewCard = (
		<InfoCard
			key="info-card"
			classification={classification ?? blockData?.consumerType ?? undefined}
			description={description}
			version={version}
			languages={languages}
			frameworks={frameworks}
			owners={owners}
			metricTools={metricTools}
			docs={docs}
			website={website}
		/>
	);

	const renderCard = (card: DisplayCard): ReactNode => {
		switch (card.__typename) {
			case "ChildDiagramsCard":
				return (
					<ChildDiagramsCard
						catalog={diagramCatalog}
						blockName={blockFocusId}
						targets={card.targets}
						onHighlightChange={setHighlightChildDiagram}
					/>
				);
			case "InfoCard":
				return overviewCard;
			case "HealthCard":
				return (
					<HealthCard
						health={card.evidence}
						diagramCommitSha={diagramCommitSha}
						testOutcomeScale={testOutcomeScale}
						verificationConnections={verificationConnections}
						onShowConnection={onShowVerificationConnection}
					/>
				);
			case "VulnerabilitiesCard":
				return <VulnerabilitiesCard reports={card.reports} diagramCommitSha={diagramCommitSha} />;
			case "MetricsCard":
				return (
					<MetricsCard
						reports={card.reports}
						performance={card.performance}
						diagramCommitSha={diagramCommitSha}
					/>
				);
			case "SecretsCard":
				return <SettingCard settings={card.settings} />;
			case "RuntimeCard":
				return <RuntimeCard serviceIds={card.serviceIds} services={card.services} />;
		}
	};
	const allCards = blockData
		? identified.map(({ card, key }) => ({
				key,
				type: card.type,
				content: renderCard(card),
			}))
		: [{ key: CardType.Info, type: CardType.Info, content: overviewCard }];

	useEffect(() => {
		if (!blockFocusId) {
			return;
		}

		return cameraStore.registerBlock({
			id: blockFocusId,
			position,
			width,
			height,
			depth,
		});
	}, [blockFocusId, position, width, height, depth]);

	return (
		// biome-ignore lint/a11y/noStaticElementInteractions: THREE.Group is not an HTML element; onClick is a valid R3F pointer event
		<group
			position={position as [number, number, number]}
			onClick={() => {
				handleBlockSelect();
			}}
		>
			{/* Top label with icon and name */}
			<TopLabel icon={icon} name={name} fontColor={fontColor} hh={hh} width={width} />

			{hasChildDiagrams && highlightChildDiagram && (
				<group position={[0, -BLOCK_CENTER_HEIGHT + 0.1, hd]}>
					{[0.1, 0.28, 0.46].map((z) => (
						<mesh key={z} position={[0, 0, z]} raycast={() => {}}>
							<boxGeometry args={[0.038, 0.014, 0.11]} />
							<meshBasicMaterial color={currentTheme.scene["--scene-child-diagram-link"]} />
						</mesh>
					))}
					<mesh position={[0, 0, 0.62]} rotation={[-Math.PI / 2, 0, 0]} raycast={() => {}}>
						<ringGeometry args={[0.045, 0.075, 18]} />
						<meshBasicMaterial color={currentTheme.scene["--scene-child-diagram-link"]} />
					</mesh>
				</group>
			)}

			{/* Outer and inner walls */}
			<Walls color={color} hw={hw} hh={hh} hd={hd} />

			<CardSlots
				blockId={blockFocusId}
				cards={allCards}
				cardWidth={cardWidth}
				cardHeight={cardHeight}
				blockColor={color}
				blockHalfWidth={hw}
				blockHalfDepth={hd}
				activeCardKey={activeCardKey}
				onCardSelect={(type, key) => {
					selectCardForBlock(blockFocusId, type, key);
					handleBlockSelect();
				}}
			/>
		</group>
	);
}
