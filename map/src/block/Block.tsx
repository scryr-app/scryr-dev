import { useEffect } from "react";
import { cameraStore } from "@/camera";
import {
	BuildsReleasesCard,
	InfoCard,
	OtherDiagramCard,
	PerformanceCard,
	SecurityCard,
	VerificationCard,
} from "@/cards";
import { useMapTray } from "@/cards/MapTrayContext";
import type { GetBlocksQuery } from "@/graphql/generated";
import { currentTheme } from "@/theme/theme";
import { CardSlots } from "./CardSlots";
import { BLOCK_DIMENSIONS } from "./dimensions";
import { TopLabel } from "./TopLabel";
import { Walls } from "./Walls";

export interface BlockLink {
	siteName?: string | null;
	httpUrl?: string | null;
}

export interface BlockProps {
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
	deployments?: string[];
	owners?: string;
	metricTools?: string[];
	docs?: string[];
	links?: BlockLink[];
	diagrams?: string[];
	blockData?: GetBlocksQuery["blocks"][number];
	diagramCommitSha?: string | null;
	onShowVerificationConnection?: () => void;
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
	position = [0, 0, 0],
	color = currentTheme.surface,
	name = "",
	icon = "",
	fontColor = currentTheme.fontColor,
	width = BLOCK_DIMENSIONS.width,
	height = BLOCK_DIMENSIONS.height,
	depth = BLOCK_DIMENSIONS.depth,
	description,
	classification,
	version,
	languages = [],
	frameworks = [],
	deployments = [],
	owners,
	metricTools = [],
	docs = [],
	links = [],
	diagrams = [],
	blockData,
	diagramCommitSha,
	onShowVerificationConnection,
	onBlockSelect,
}: BlockProps) {
	const hw = width / 2;
	const hh = height / 2;
	const hd = depth / 2;
	const blockFocusId = blockData?.name ?? name;

	/** Individual card choices override the shared toolbar selection. */
	const { getActiveCardIndex, selectCardForBlock, selectBlock } = useMapTray();
	const activeCardIndex = getActiveCardIndex(blockFocusId);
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
			deployments={deployments}
			owners={owners}
			metricTools={metricTools}
			docs={docs}
			links={links}
		/>
	);

	const otherDiagramCard = <OtherDiagramCard key="other-diagram-card" diagrams={diagrams} />;

	const allCards = [
		{ components: [overviewCard] },
		{ components: diagrams.length > 0 ? [otherDiagramCard] : [] },
		{
			components: blockData?.delivery
				? [
						<BuildsReleasesCard
							key="builds-releases-card"
							delivery={blockData.delivery}
							snapshot={blockData.deliverySnapshot}
							assessments={blockData.deliveryAssessments}
						/>,
					]
				: [],
		},
		{
			components: blockData?.verification
				? [
						<VerificationCard
							key="verification-card"
							verification={blockData.verification}
							diagramCommitSha={diagramCommitSha}
							onShowConnection={onShowVerificationConnection}
						/>,
					]
				: [],
		},
		{
			components: blockData?.security
				? [
						<SecurityCard
							key="security-card"
							security={blockData.security}
							diagramCommitSha={diagramCommitSha}
							owner={owners}
						/>,
					]
				: [],
		},
		{
			components: blockData?.performance
				? [
						<PerformanceCard
							key="performance-card"
							performance={blockData.performance}
							diagramCommitSha={diagramCommitSha}
						/>,
					]
				: [],
		},
	];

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

			{/* Outer and inner walls */}
			<Walls color={color} hw={hw} hh={hh} hd={hd} />

			{/* Card slots — OverviewCard is always first */}
			<CardSlots
				blockId={blockFocusId}
				cards={allCards}
				cardWidth={cardWidth}
				cardHeight={cardHeight}
				blockColor={color}
				blockHalfWidth={hw}
				blockHalfDepth={hd}
				activeCardIndex={activeCardIndex}
				onCardSelect={(index) => {
					selectCardForBlock(blockFocusId, index);
					handleBlockSelect();
				}}
			/>
		</group>
	);
}
