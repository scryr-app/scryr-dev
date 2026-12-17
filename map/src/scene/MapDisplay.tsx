import { SceneText } from "@/scene/SceneText";
import { useThree } from "@react-three/fiber";
import { useContext, useEffect, useMemo, useState } from "react";
import { trackDemo } from "@/demoAnalytics";
import { Block } from "@/block";
import { CameraController } from "@/camera";
import { identifyCards, matchesDiagramCommit } from "@/cards/cardTypes";
import { getFocusCardId, useCardFocus } from "@/cards/CardFocusContext";
import { getTestOutcomeScale } from "@/cards/TestResults";
import {
	type DiagramOption,
	selectedMapEquals,
	selectedMapFromScryrMap,
} from "@/graphql/diagramNavigation";
import { diagramEnvironment, environmentLabels } from "@/graphql/diagramEnvironment";
import {
	ConnectionType,
	type GetBlocksQuery,
	useGetActiveCollectorManifestIdsQuery,
	useGetScryrMapsQuery,
} from "@/graphql/generated";
import type { SelectedMap } from "@/graphql/sampleStore";
import { useBlocksData } from "@/graphql/useBlocksData";
import { EditorScope } from "@/graphql/useManifestEditor";
import { currentTheme } from "@/theme/theme";
import {
	getBlockHeight,
	getConnectionHeight,
	getEdgeWorldPath,
	getRegionSurfaces,
	type LayoutEdge,
	type LayoutResult,
	toWorldCoordinates,
} from "./layout";
import { MapConnection, useReducedConnectionMotion } from "./MapConnection";
import { MapFloor } from "./MapFloor";
import { MapOverview } from "./MapOverview";
import { useMapPane } from "./mapPane";
import { getRegionColor } from "./mapColors";
import { Region, Sign } from "./Region";
import { useConnectionHover } from "./useConnectionHover";
import { useMapLayout } from "./useMapLayout";
import type { LayoutView } from "./layoutOverview";

interface MapStatusTextProps {
	children: string;
	fontSize?: number;
}

function MapStatusText({ children, fontSize = 0.4 }: MapStatusTextProps) {
	return (
		<SceneText color={currentTheme.errorColor} fontSize={fontSize}>
			{children}
		</SceneText>
	);
}

type RegionSurfaces = ReturnType<typeof getRegionSurfaces>;

function MapRegions({ surfaces }: { surfaces: RegionSurfaces }) {
	return surfaces.map(({ id, singleBlock, labels, corners, signs }, index) => (
		<group key={id}>
			<Region {...corners} color={getRegionColor(labels[0])} zIndex={index} outline={singleBlock} />
			{signs.map(({ position, label, ...size }) => (
				<group key={label} position={position} rotation={[-Math.PI / 2, 0, 0]}>
					<Sign label={label} color={getRegionColor(label)} {...size} />
				</group>
			))}
		</group>
	));
}

type Connection = Pick<LayoutEdge, "source" | "target">;

function MapConnections({
	layout,
	surfaces,
	blocks,
	highlightedConnection,
}: {
	layout: LayoutResult;
	surfaces: RegionSurfaces;
	blocks: GetBlocksQuery["blocks"];
	highlightedConnection?: Connection;
}) {
	const scope = useContext(EditorScope);
	const reducedMotion = useReducedConnectionMotion();
	const blockByName = useMemo(
		() => new Map(blocks.map((block) => [block.name?.trim(), block])),
		[blocks],
	);
	const connectionHeight = getConnectionHeight(surfaces);
	const routes = useMemo(
		() =>
			layout.edges.flatMap((edge) => {
				const points = getEdgeWorldPath(edge, connectionHeight);
				return points ? [{ edge, points }] : [];
			}),
		[layout, connectionHeight],
	);
	const hover = useConnectionHover(routes, surfaces);
	const activity = useGetActiveCollectorManifestIdsQuery(undefined, {
		queryKey: ["GetActiveCollectorManifestIds", scope],
		enabled: routes.some(({ edge }) =>
			Boolean(blockByName.get(edge.source)?.manifestId || blockByName.get(edge.target)?.manifestId),
		),
		refetchInterval: 1_000,
		retry: false,
	});
	const activeIds = new Set(activity.isError ? [] : activity.data?.activeCollectorManifestIds);

	return routes.map(({ edge, points }, index) => {
		const sourceBlock = blockByName.get(edge.source);
		const targetBlock = blockByName.get(edge.target);
		return (
			<MapConnection
				key={edge.id}
				source={edge.source}
				target={edge.target}
				points={points}
				details={(sourceBlock?.connectionDetails ?? []).filter(
					(connection) =>
						connection.kind !== ConnectionType.ContainsDiagram &&
						connection.target.trim() === edge.target,
				)}
				index={index}
				active={
					activeIds.has(sourceBlock?.manifestId ?? "") ||
					activeIds.has(targetBlock?.manifestId ?? "")
				}
				highlighted={
					edge.source === highlightedConnection?.source &&
					edge.target === highlightedConnection.target
				}
				reducedMotion={reducedMotion}
				hover={hover?.id === edge.id ? hover : undefined}
			/>
		);
	});
}

interface MapBlocksProps {
	view: LayoutView;
	diagrams: DiagramOption[] | undefined;
	currentDiagram: DiagramOption | undefined;
	blocks: GetBlocksQuery["blocks"];
	layout: LayoutResult;
	diagramCommitSha?: string | null;
	onShowVerificationConnection: (connection: Connection) => void;
	onBlockSelect: () => void;
}

function MapBlocks({
	view,
	diagrams,
	currentDiagram,
	blocks,
	layout,
	diagramCommitSha,
	onShowVerificationConnection,
	onBlockSelect,
}: MapBlocksProps) {
	const nodeById = useMemo(
		() => new Map(layout.nodes.map((node) => [node.id, node])),
		[layout.nodes],
	);
	const testOutcomeScale = useMemo(
		() =>
			getTestOutcomeScale(
				blocks.flatMap((block) => (nodeById.has(block.name ?? "") ? block.cards : [])),
				diagramCommitSha,
			),
		[blocks, nodeById, diagramCommitSha],
	);

	const { registerCards } = useCardFocus();
	const { id: pane, navigation, camera } = useMapPane();
	const environment = diagramEnvironment(currentDiagram?.scryIdentifier ?? null);
	const focusCards = useMemo(
		() =>
			blocks.flatMap((block, index) => {
				const blockId = block.name ?? "";
				if (!nodeById.has(blockId)) return [];
				const color = currentTheme.getBlockColorByIndex(index);
				return identifyCards(block.cards, block.connectionDetails).map(({ key, label }) => ({
					id: getFocusCardId(blockId, key, pane),
					blockId,
					label,
					color,
					pane,
					environment: environment && environmentLabels[environment],
				}));
			}),
		[blocks, nodeById, pane, environment],
	);
	useEffect(() => registerCards(focusCards, pane), [focusCards, registerCards, pane]);
	useEffect(() => () => registerCards([], pane), [registerCards, pane]);

	return (
		<>
			{blocks.map((block, index) => {
				const blockName = block.name ?? "";
				const layoutNode = nodeById.get(blockName);
				if (!layoutNode) {
					return null;
				}

				const worldPos = toWorldCoordinates(
					layoutNode.x + layoutNode.width / 2,
					layoutNode.y + layoutNode.height / 2,
				);
				const blockHeight = getBlockHeight(blockName, layout);
				const verificationConnections = new Set(
					layout.edges
						.filter((edge) => edge.source === blockName && edge.sections?.length)
						.map((edge) => edge.target),
				);

				return (
					<Block
						key={blockName || `building-${layoutNode.x}-${layoutNode.y}`}
						position={[worldPos[0], blockHeight, worldPos[2]]}
						color={currentTheme.getBlockColorByIndex(index)}
						name={blockName}
						icon={block.icon || ""}
						classification={block.consumerType || undefined}
						description={block.description || undefined}
						version={block.version || undefined}
						languages={block.languages}
						frameworks={block.frameworks}
						owners={block.owners || undefined}
						metricTools={block.metricTools}
						docs={block.docs}
						website={block.website}
						blockData={block}
						diagramCommitSha={diagramCommitSha}
						testOutcomeScale={testOutcomeScale}
						onBlockSelect={onBlockSelect}
						verificationConnections={verificationConnections}
						onShowVerificationConnection={(target) =>
							onShowVerificationConnection({ source: blockName, target })
						}
						diagramCatalog={
							currentDiagram && diagrams
								? { parent: currentDiagram, diagrams, view, navigation, camera }
								: undefined
						}
					/>
				);
			})}
		</>
	);
}

export function MapDisplay({
	selected: requestedMap,
	onLoadingChange,
	onDiagramReady,
}: {
	selected: SelectedMap;
	onLoadingChange: (loading: boolean) => void;
	onDiagramReady: (map: SelectedMap) => void;
}) {
	const { id: pane, navigation } = useMapPane();
	const [selection, setSelection] = useState<{
		map: typeof requestedMap;
		connection: Connection;
	}>();
	// The diagram picker fetches the catalog for this organization.
	const { data, error: catalogError } = useGetScryrMapsQuery(undefined, { enabled: false });
	const diagrams = data?.scryrMaps;
	const {
		blocks: requestedBlocks,
		error,
		isLoading,
	} = useBlocksData(
		requestedMap.id
			? { scryIdentifier: requestedMap.id }
			: { sample: requestedMap.key || undefined },
		Boolean(
			requestedMap.id ||
			requestedMap.key ||
			(diagrams && !diagrams.some((map) => map.isChildDiagram)),
		),
		!pane,
	);
	const requestedDiagram = diagrams?.find((map) =>
		selectedMapEquals(selectedMapFromScryrMap(map), requestedMap),
	);

	const size = useThree((state) => state.size);
	const aspect = size.width / Math.max(1, size.height);
	const view = useMemo(() => ({ ...currentTheme.appearance.view, aspect }), [aspect]);
	const pending = useMapLayout(requestedBlocks, view);
	const { layoutError } = pending;
	const [ready, setReady] = useState<{
		map: typeof requestedMap;
		blocks: typeof requestedBlocks;
		diagram: typeof requestedDiagram;
		layout: LayoutResult;
		view: NonNullable<typeof pending.layoutView>;
	}>();
	if (
		pending.layout &&
		pending.layoutView &&
		!isLoading &&
		(ready?.map !== requestedMap ||
			ready.blocks !== requestedBlocks ||
			ready.layout !== pending.layout ||
			ready.diagram !== requestedDiagram)
	) {
		setReady({
			map: requestedMap,
			blocks: requestedBlocks,
			diagram: requestedDiagram,
			layout: pending.layout,
			view: pending.layoutView,
		});
	}
	const selectedMap = ready?.map ?? requestedMap;
	const blocks = ready?.blocks ?? requestedBlocks;
	const currentDiagram = ready?.diagram;
	const diagramCommitSha = currentDiagram?.gitCommitSha;
	const layout = ready?.layout;
	const surfaces = useMemo(() => (layout ? getRegionSurfaces(layout) : []), [layout]);
	const layoutView = ready?.view;
	const { registerCards, closeFocus } = useCardFocus();
	useEffect(() => {
		const events = navigation?.events ?? window;
		events.addEventListener("scryr-enter-child", closeFocus);
		return () => events.removeEventListener("scryr-enter-child", closeFocus);
	}, [navigation, closeFocus]);
	useEffect(() => {
		if (error || layoutError || (!isLoading && blocks.length === 0)) registerCards([], pane);
	}, [error, layoutError, isLoading, blocks.length, registerCards, pane]);

	const loading =
		!error &&
		!layoutError &&
		(isLoading || (requestedBlocks.length > 0 && (!layout || !layoutView)));
	useEffect(() => onLoadingChange(loading), [loading, onLoadingChange]);

	const empty = !isLoading && requestedBlocks.length === 0;
	useEffect(() => {
		if (catalogError || error || layoutError) {
			trackDemo("demo_map_failed");
		} else if (!isLoading && !empty && ready?.map === requestedMap) {
			trackDemo("demo_map_ready");
			if (ready.diagram?.isChildDiagram) trackDemo("demo_child_opened");
		}
	}, [catalogError, error, layoutError, isLoading, empty, ready, requestedMap]);
	useEffect(() => {
		if (ready?.map === requestedMap || error || layoutError || empty) {
			onDiagramReady(requestedMap);
		}
	}, [ready, requestedMap, error, layoutError, empty, onDiagramReady]);

	if (error) {
		console.error("Error fetching blocks:", error);
		const message = error instanceof Error ? error.message : "Failed to load map data.";
		return <MapStatusText>{message}</MapStatusText>;
	}

	if (layoutError) {
		return <MapStatusText fontSize={0.5}>{`Layout Error: ${layoutError.message}`}</MapStatusText>;
	}

	if (empty && requestedMap.id)
		return <MapStatusText>No components in this diagram.</MapStatusText>;
	if (!layout || !layoutView) return null;

	const connection = selection?.map === selectedMap ? selection.connection : undefined;
	const hasFailedSuite = blocks
		.find((block) => block.name === connection?.source)
		?.cards.some((card) => {
			if (card.__typename !== "HealthCard" || card.verification?.connection !== connection?.target)
				return false;
			const result = card.verification?.result;
			return (
				result &&
				matchesDiagramCommit(result.commitSha, diagramCommitSha) &&
				(result.failing > 0 || result.errors > 0)
			);
		});
	const highlightedConnection = hasFailedSuite ? connection : undefined;

	return (
		<>
			<CameraController />
			<MapOverview
				key={selectedMap.id ?? selectedMap.key}
				layout={layout}
				view={layoutView}
				returnFromBlock={selectedMap.returnFromBlock}
			/>
			<MapFloor />
			<MapRegions surfaces={surfaces} />
			<MapConnections
				surfaces={surfaces}
				layout={layout}
				blocks={blocks}
				highlightedConnection={highlightedConnection}
			/>
			<MapBlocks
				view={view}
				diagrams={diagrams}
				currentDiagram={currentDiagram}
				blocks={blocks}
				layout={layout}
				diagramCommitSha={diagramCommitSha}
				onBlockSelect={() => setSelection(undefined)}
				onShowVerificationConnection={(connection) => {
					setSelection({ map: selectedMap, connection });
					closeFocus();
				}}
			/>
		</>
	);
}
