import { queryOptions, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowDownRight, Network } from "lucide-react";
import { useContext, useId, useMemo, useState } from "react";
import { diagramDisplayName, type DiagramOption, selectDiagram } from "@/graphql/diagramNavigation";
import {
	type GetChildDiagramBlocksQuery,
	useGetChildDiagramBlocksQuery,
} from "@/graphql/generated";
import { cameraStore } from "@/camera";
import type { SceneCamera } from "@/camera/cameraStore";
import { graphqlFetcher } from "@/graphql/client";
import { GetBlocksDocument, type GetBlocksQuery } from "@/graphql/generated";
import { normalizeBlock } from "@/graphql/useBlocksData";
import { mapLayoutQuery } from "@/scene/useMapLayout";
import type { LayoutView } from "@/scene/layoutOverview";
import type { MapPaneNavigation } from "@/scene/mapPane";
import { mapSelectionStore } from "@/graphql/sampleStore";
import { blockWallColor, sceneLabelColor } from "@/theme/sceneColors";
import { useTheme } from "@/theme/theme";
import { layoutBlocks } from "@/scene/layout";
import cardStyles from "./CardContent.module.css";
import { CardCloseButton, CardContentInteractiveContext, CardTitle } from "./CardTitle";
import styles from "./ChildDiagramsCard.module.css";
import type { ChildDiagramConnection } from "./cardTypes";

export interface ChildDiagramCatalog {
	view: LayoutView;
	parent: DiagramOption;
	diagrams: DiagramOption[];
	navigation?: MapPaneNavigation;
	camera?: SceneCamera;
}

type ChildBlock = GetChildDiagramBlocksQuery["blocks"][number];

function DiagramPreview({ blocks, title }: { blocks: ChildBlock[]; title: string }) {
	const arrowId = useId();
	const theme = useTheme();
	const topology = blocks.map(({ name, connections }) => ({ name, connections, tags: [] }));
	const { data: layout } = useQuery({
		queryKey: ["ChildDiagramPlan", topology],
		queryFn: () =>
			layoutBlocks(topology, {
				direction: "DOWN",
				nodeSpacing: 22,
				layerSpacing: 44,
				componentSpacing: 22,
				nodeWidth: 144,
				nodeHeight: 44,
			}),
		staleTime: Infinity,
		retry: false,
	});
	if (!layout) return null;

	const { width, height } = layout;
	const fills = new Map(
		blocks.map((block, index) => [block.name?.trim(), theme.getBlockColorByIndex(index)]),
	);
	const { wallBrightness } = theme.appearance.textures;
	return (
		<svg
			className={styles.preview}
			viewBox={`${-width / 2} ${-height / 2} ${width} ${height}`}
			role="img"
			aria-label={`Preview of ${title}`}
		>
			<title>{`Top-down view of ${title}`}</title>
			<defs>
				<marker
					id={arrowId}
					viewBox="0 0 8 8"
					refX="8"
					refY="4"
					markerWidth="6"
					markerHeight="6"
					orient="auto"
				>
					<path d="M0 0 L8 4 L0 8 Z" className={styles.arrow} />
				</marker>
			</defs>
			{layout.edges.map((edge) => (
				<g key={edge.id}>
					{edge.sections?.map(({ startPoint, bendPoints, endPoint }, index) => (
						<polyline
							key={index}
							points={[startPoint, ...(bendPoints ?? []), endPoint]
								.map(({ x, y }) => `${x},${y}`)
								.join(" ")}
							markerEnd={`url(#${arrowId})`}
						/>
					))}
				</g>
			))}
			{layout.nodes.map(({ id, x, y, width, height }) => {
				const fill = fills.get(id) ?? theme.surface;
				const ink = sceneLabelColor(theme.scene, theme.fontColor, fill, wallBrightness);
				return (
					<g key={id} transform={`translate(${x} ${y})`} color={ink}>
						<title>{id}</title>
						<rect
							width={width}
							height={height}
							rx="5"
							fill={blockWallColor(fill, wallBrightness)}
						/>
						<foreignObject width={width} height={height}>
							<div className={styles.nodeLabel}>{id}</div>
						</foreignObject>
					</g>
				);
			})}
		</svg>
	);
}

function childBlocksQuery(scryIdentifier: string) {
	const variables = { scryIdentifier };
	return queryOptions({
		queryKey: ["GetBlocks", variables],
		queryFn: ({ signal }) =>
			graphqlFetcher<GetBlocksQuery, typeof variables>(GetBlocksDocument, variables, signal)(),
		staleTime: 30_000,
		retry: false,
	});
}

function ChildPreview({ diagram, view }: { diagram: DiagramOption; view: LayoutView }) {
	const scryIdentifier = diagram.scryIdentifier || diagram.id;
	// Subscribe while this card is mounted. React Query deduplicates shared children
	// and aborts obsolete layout searches when a preview disappears or the view changes.
	const scene = useQuery(childBlocksQuery(scryIdentifier));
	const blocks = useMemo(() => scene.data?.blocks.map(normalizeBlock) ?? [], [scene.data]);
	useQuery(mapLayoutQuery(blocks, view));
	const query = useGetChildDiagramBlocksQuery(
		{ scryIdentifier },
		{
			queryKey: ["GetBlocks", "child-components", diagram.clerkOrgId, scryIdentifier],
			enabled: !scene.data,
			staleTime: 30_000,
		},
	);
	const components = scene.data ? blocks : query.data?.blocks;
	if (!components && query.isLoading) return <p role="status">Loading components…</p>;
	if (!components && query.isError) return <p role="status">Couldn’t load components.</p>;
	if (!components?.some((block) => block.name)) return <p>No components in this diagram.</p>;

	return <DiagramPreview blocks={components} title={diagramDisplayName(diagram)} />;
}

export function ChildDiagramsCard({
	blockName,
	catalog,
	targets,
}: {
	blockName: string;
	catalog?: ChildDiagramCatalog;
	targets: ChildDiagramConnection[];
}) {
	const interactive = useContext(CardContentInteractiveContext);
	const queryClient = useQueryClient();
	const [opening, setOpening] = useState<string | null>(null);
	const [navigationError, setNavigationError] = useState(false);
	async function enter(diagram: DiagramOption) {
		if (!catalog || opening) return;
		setOpening(diagram.id);
		setNavigationError(false);
		const { navigation, camera = cameraStore } = catalog;
		const store = navigation?.store ?? mapSelectionStore;
		const events = navigation?.events ?? window;
		const origin = store.get();
		const variables = { scryIdentifier: diagram.scryIdentifier || diagram.id };
		const motion = new AbortController();
		const cover = (target: string | null) =>
			events.dispatchEvent(new CustomEvent("scryr-child-loading", { detail: target }));
		const unsubscribe = store.subscribe(() => {
			if (store.get() !== origin) {
				motion.abort();
				cover(null);
			}
		});
		events.dispatchEvent(new Event("scryr-enter-child"));
		try {
			await Promise.all([
				camera.enterBlock(blockName, motion.signal, () => cover(variables.scryIdentifier)),
				queryClient.ensureQueryData({
					...childBlocksQuery(variables.scryIdentifier),
					revalidateIfStale: true,
				}),
			]);
			if (store.get() !== origin) return;
			unsubscribe();
			if (navigation) navigation.open(diagram, blockName);
			else selectDiagram(diagram, { map: catalog.parent, block: blockName });
		} catch {
			motion.abort();
			cover(null);
			setNavigationError(true);
		} finally {
			unsubscribe();
			setOpening(null);
		}
	}
	return (
		<article className={cardStyles.card} aria-label="Child diagrams">
			<header className={cardStyles.header}>
				<CardTitle icon={<Network aria-hidden="true" />}>Child Diagrams</CardTitle>
				<CardCloseButton />
			</header>
			<div className={styles.previews} inert={!interactive}>
				{navigationError && <p role="alert">Couldn’t open the diagram. Try again.</p>}
				{targets.map(({ target, description }) => {
					const diagram = catalog?.diagrams.find(
						(map) => map.id !== catalog.parent.id && (map.scryIdentifier || map.id) === target,
					);
					const label = diagram ? diagramDisplayName(diagram) : target;
					return (
						<section key={target} className={styles.diagram} aria-label={label}>
							<div className={styles.diagramHeader}>
								<h3>{label}</h3>
								{diagram && catalog && (
									<button
										type="button"
										className={`${cardStyles.cardAction} ${styles.open}`}
										aria-label={`Enter the Diagram: ${label}`}
										disabled={Boolean(opening)}
										onClick={() => void enter(diagram)}
									>
										{opening === diagram.id ? "Entering…" : "Enter the Diagram"}{" "}
										<ArrowDownRight size={15} aria-hidden="true" />
									</button>
								)}
							</div>
							{description && <p className={styles.description}>{description}</p>}
							{diagram && catalog ? (
								<button
									type="button"
									className={styles.previewButton}
									aria-label={`Enter diagram from preview: ${label}`}
									disabled={Boolean(opening)}
									onClick={() => void enter(diagram)}
								>
									<ChildPreview diagram={diagram} view={catalog.view} />
								</button>
							) : (
								<p>Diagram unavailable.</p>
							)}
						</section>
					);
				})}
			</div>
		</article>
	);
}
