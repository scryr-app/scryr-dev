import { Text } from "@react-three/drei/core/Text";
import { Html } from "@react-three/drei/web/Html";
import { useThree } from "@react-three/fiber";
import { useEffect, useMemo, useState } from "react";
import { Block } from "@/block";
import { CameraController } from "@/camera";
import { getFocusCardId, useCardFocus } from "@/cards/CardFocusContext";
import { Loading } from "@/components/Loading";
import { type GetBlocksQuery, useGetScryrMapsQuery } from "@/graphql/generated";
import { useSelectedMap } from "@/graphql/sampleStore";
import { useBlocksData } from "@/graphql/useBlocksData";
import { currentTheme } from "@/theme/theme";
import { Line } from "./Line";
import {
	calculateRegionCorners,
	getBlockHeight,
	getEdgeHeight,
	getEdgeWorldPath,
	type LayoutEdge,
	type LayoutResult,
	toWorldCoordinates,
} from "./layout";
import { MapFloor } from "./MapFloor";
import { MapOverview } from "./MapOverview";
import { darkenHexColor, getRegionColor } from "./mapColors";
import { Region, Sign } from "./Region";
import { useMapLayout } from "./useMapLayout";

interface MapStatusTextProps {
	children: string;
	fontSize?: number;
}

function MapStatusText({ children, fontSize = 0.4 }: MapStatusTextProps) {
	return (
		<Text color={currentTheme.errorColor} fontSize={fontSize}>
			{children}
		</Text>
	);
}

function MapRegions({ layout }: { layout: LayoutResult }) {
	return (
		<>
			{layout.groups.map((group, groupIndex) => {
				if (group.nodeIds.length === 1) return null;

				const { p1, p2, p3, p4 } = calculateRegionCorners(group, layout.groups);
				const groupColor = getRegionColor(group.tag);

				return (
					<Region
						key={`group-${group.id}`}
						p1={p1}
						p2={p2}
						p3={p3}
						p4={p4}
						color={groupColor}
						labelColor={darkenHexColor(groupColor)}
						zIndex={groupIndex}
					/>
				);
			})}
		</>
	);
}

function MapRegionSigns({ layout }: { layout: LayoutResult }) {
	return (
		<>
			{layout.groups.map((group) => {
				if (group.nodeIds.length === 1) return null;

				const { p3, p4 } = calculateRegionCorners(group, layout.groups);
				const signColor = getRegionColor(group.tag);

				return (
					<group key={`sign-${group.id}`} position={[(p3[0] + p4[0]) / 2, p3[1] + 0.42, p3[2]]}>
						<Sign
							label={group.tag}
							color={signColor}
							labelColor={darkenHexColor(signColor)}
							fontSize={0.36}
							margin={0.2}
						/>
					</group>
				);
			})}
		</>
	);
}

type Connection = Pick<LayoutEdge, "source" | "target">;

function MapEdges({
	layout,
	highlightedConnection,
}: {
	layout: LayoutResult;
	highlightedConnection?: Connection;
}) {
	return (
		<>
			{layout.edges.map((edge) => {
				const pathPoints = getEdgeWorldPath(edge.id, layout);
				if (!pathPoints || pathPoints.length < 2) {
					return null;
				}

				const sourceHeight = edge.source ? getEdgeHeight(edge.source, layout) : 0.1;
				const targetHeight = edge.target ? getEdgeHeight(edge.target, layout) : 0.1;
				const highlighted =
					edge.source === highlightedConnection?.source &&
					edge.target === highlightedConnection.target;

				return pathPoints.slice(0, -1).map((start, index) => {
					const end = pathPoints[index + 1];
					if (!end) {
						return null;
					}

					const startLifted: [number, number, number] = [
						start[0],
						start[1] + sourceHeight,
						start[2],
					];
					const endLifted: [number, number, number] = [end[0], end[1] + targetHeight, end[2]];

					return (
						<Line
							key={`edge-${edge.id}-${start.join(",")}-${end.join(",")}`}
							start={startLifted}
							end={endLifted}
							color={highlighted ? currentTheme.errorColor : currentTheme.connectionColor}
							thickness={highlighted ? 0.1 : 0.04}
						/>
					);
				});
			})}
		</>
	);
}

interface MapBlocksProps {
	blocks: GetBlocksQuery["blocks"];
	layout: LayoutResult;
	diagramCommitSha?: string | null;
	onShowVerificationConnection: (connection: Connection) => void;
	onBlockSelect: () => void;
}

function MapBlocks({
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
	const diagramTagsByBlockName = useMemo(() => {
		const tagsByBlockName = new Map<string, string[]>();

		for (const group of layout.groups) {
			for (const nodeId of group.nodeIds) {
				const tags = tagsByBlockName.get(nodeId) ?? [];
				tags.push(group.tag);
				tagsByBlockName.set(nodeId, tags);
			}
		}

		return tagsByBlockName;
	}, [layout.groups]);

	const { registerCards } = useCardFocus();
	const focusCards = useMemo(
		() =>
			blocks.flatMap((block, index) => {
				const blockId = block.name ?? "";
				if (!nodeById.has(blockId)) return [];
				const diagrams = diagramTagsByBlockName.get(blockId) ?? [];
				const color = currentTheme.getColorByIndex(index);
				return [
					{
						id: getFocusCardId(blockId, 0),
						blockId,
						label: "Info",
						color,
					},
					...(diagrams.length
						? [
								{
									id: getFocusCardId(blockId, 1),
									blockId,
									label: "Diagrams",
									color,
								},
							]
						: []),
					...(block.delivery
						? [{ id: getFocusCardId(blockId, 2), blockId, label: "Builds", color }]
						: []),
					...(block.verification
						? [{ id: getFocusCardId(blockId, 3), blockId, label: "Verification", color }]
						: []),
					...(block.security
						? [{ id: getFocusCardId(blockId, 4), blockId, label: "Security", color }]
						: []),
					...(block.performance
						? [{ id: getFocusCardId(blockId, 5), blockId, label: "Performance", color }]
						: []),
				];
			}),
		[blocks, nodeById, diagramTagsByBlockName],
	);
	useEffect(() => registerCards(focusCards), [focusCards, registerCards]);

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
				const blockDiagrams = diagramTagsByBlockName.get(blockName) ?? [];
				const target = block.verification?.connection;
				const verificationEdge = target
					? layout.edges.find(
							(edge) =>
								edge.source === blockName && edge.target === target && edge.sections?.length,
						)
					: undefined;

				return (
					<Block
						key={blockName || `building-${layoutNode.x}-${layoutNode.y}`}
						position={[worldPos[0], blockHeight, worldPos[2]]}
						color={currentTheme.getColorByIndex(index)}
						name={blockName}
						icon={block.icon || ""}
						classification={block.consumerType || undefined}
						description={block.description || undefined}
						version={block.version || undefined}
						languages={block.languages}
						frameworks={block.frameworks}
						deployments={block.deployments}
						owners={block.owners || undefined}
						metricTools={block.metricTools}
						docs={block.docs}
						links={block.links}
						diagrams={blockDiagrams}
						blockData={block}
						diagramCommitSha={diagramCommitSha}
						onBlockSelect={onBlockSelect}
						onShowVerificationConnection={
							verificationEdge ? () => onShowVerificationConnection(verificationEdge) : undefined
						}
					/>
				);
			})}
		</>
	);
}

export function MapDisplay() {
	const selectedMap = useSelectedMap();
	const [selection, setSelection] = useState<{ map: typeof selectedMap; connection: Connection }>();
	const { blocks, error, isLoading } = useBlocksData(
		selectedMap.id ? { scryIdentifier: selectedMap.id } : { sample: selectedMap.key || undefined },
	);
	// The diagram picker already fetches this metadata. Observe its cache without a second request.
	const { data: diagramCommitSha } = useGetScryrMapsQuery(undefined, {
		enabled: false,
		select: (data) =>
			data.scryrMaps.find((map) => (map.scryIdentifier || map.id) === selectedMap.id)
				?.gitCommitSha ?? null,
	});
	const size = useThree((state) => state.size);
	const aspect = size.width / Math.max(1, size.height);
	const view = useMemo(() => ({ ...currentTheme.appearance.view, aspect }), [aspect]);
	const { layout, layoutError, layoutView } = useMapLayout(blocks, view);
	const { registerCards, closeFocus } = useCardFocus();
	useEffect(() => {
		if (error || layoutError || (!isLoading && blocks.length === 0)) registerCards([]);
	}, [error, layoutError, isLoading, blocks.length, registerCards]);

	if (error) {
		console.error("Error fetching blocks:", error);
		const message = error instanceof Error ? error.message : "Failed to load map data.";
		return <MapStatusText>{message}</MapStatusText>;
	}

	if (layoutError) {
		return <MapStatusText fontSize={0.5}>{`Layout Error: ${layoutError.message}`}</MapStatusText>;
	}

	if (isLoading || !layout || !layoutView) {
		return (
			<Html center style={{ color: currentTheme.fontColor, whiteSpace: "nowrap" }}>
				<Loading />
			</Html>
		);
	}

	const connection = selection?.map === selectedMap ? selection.connection : undefined;
	const verification = connection
		? blocks.find((block) => block.name === connection.source)?.verification
		: undefined;
	const result = verification?.result;
	const highlightedConnection =
		verification?.connection === connection?.target && result && (result.failing || result.errors)
			? connection
			: undefined;

	return (
		<>
			<CameraController />
			<MapOverview layout={layout} view={layoutView} />
			<MapFloor />
			<MapRegions layout={layout} />
			<MapRegionSigns layout={layout} />
			<MapEdges layout={layout} highlightedConnection={highlightedConnection} />
			<MapBlocks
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
