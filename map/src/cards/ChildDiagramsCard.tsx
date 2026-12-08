import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowDownRight, Box, Network } from "lucide-react";
import { useContext, useState } from "react";
import { diagramDisplayName, type DiagramOption, selectDiagram } from "@/graphql/diagramNavigation";
import {
	type GetChildDiagramBlocksQuery,
	useGetChildDiagramBlocksQuery,
} from "@/graphql/generated";
import { cameraStore } from "@/camera";
import { graphqlFetcher } from "@/graphql/client";
import { GetBlocksDocument, type GetBlocksQuery } from "@/graphql/generated";
import { mapSelectionStore } from "@/graphql/sampleStore";
import { layoutBlocks } from "@/scene/layout";
import cardStyles from "./CardContent.module.css";
import { CardCloseButton, CardContentInteractiveContext, CardTitle } from "./CardTitle";
import styles from "./ChildDiagramsCard.module.css";
import type { ChildDiagramConnection } from "./cardTypes";
import { getClassificationMetadata } from "./ClassificationIcons";

export interface ChildDiagramCatalog {
	parent: DiagramOption;
	diagrams: DiagramOption[];
}

type ChildBlock = GetChildDiagramBlocksQuery["blocks"][number];

function DiagramPreview({ blocks, parentName }: { blocks: ChildBlock[]; parentName: string }) {
	const topology = blocks.map(({ name, connections }) => ({ name, connections, tags: [] }));
	const { data: layout } = useQuery({
		queryKey: ["ChildDiagramPreview", topology],
		queryFn: () =>
			layoutBlocks(topology, {
				direction: "RIGHT",
				nodeSpacing: 22,
				layerSpacing: 44,
				componentSpacing: 22,
				nodeWidth: 42,
				nodeHeight: 26,
			}),
		staleTime: Infinity,
		retry: false,
	});
	if (!layout) return null;

	const { width, height } = layout;
	const project = (x: number, y: number, z = 0) => `${(x - y) * 0.86},${(x + y) * 0.43 - z}`;
	const polygon = (points: number[][]) => points.map(([x, y, z]) => project(x, y, z)).join(" ");
	const left = -width / 2 - 16;
	const right = width / 2 + 16;
	const back = -height / 2 - 16;
	const front = height / 2 + 16;
	const extent = width + height + 64;
	return (
		<figure className={styles.cutaway}>
			<figcaption>
				Inside <strong>{parentName}</strong>
			</figcaption>
			<svg
				className={styles.preview}
				viewBox={`${-extent * 0.43 - 8} ${-extent * 0.215 - 35} ${extent * 0.86 + 16} ${extent * 0.43 + 60}`}
				role="img"
				aria-label="Child component connections"
			>
				<title>{`Components contained within ${parentName}`}</title>
				<polygon
					className={styles.wall}
					points={polygon([
						[left, back, 0],
						[right, back, 0],
						[right, back, 25],
						[left, back, 25],
					])}
				/>
				<polygon
					className={styles.wall}
					points={polygon([
						[left, back, 0],
						[left, front, 0],
						[left, front, 25],
						[left, back, 25],
					])}
				/>
				<polygon
					className={styles.floor}
					points={polygon([
						[left, back, 0],
						[right, back, 0],
						[right, front, 0],
						[left, front, 0],
					])}
				/>
				{layout.edges.map((edge) => (
					<g key={edge.id}>
						{edge.sections?.map(({ startPoint, bendPoints, endPoint }, index) => (
							<polyline
								key={index}
								points={[startPoint, ...(bendPoints ?? []), endPoint]
									.map(({ x, y }) => project(x, y))
									.join(" ")}
								vectorEffect="non-scaling-stroke"
							/>
						))}
					</g>
				))}
				{[...layout.nodes]
					.sort((a, b) => a.x + a.y - b.x - b.y)
					.map((node) => {
						const x = node.x;
						const y = node.y;
						const r = x + node.width;
						const f = y + node.height;
						return (
							<g key={node.id} className={styles.component}>
								<title>{node.id}</title>
								<polygon
									className={styles.front}
									points={polygon([
										[x, f, 0],
										[r, f, 0],
										[r, f, 14],
										[x, f, 14],
									])}
								/>
								<polygon
									className={styles.side}
									points={polygon([
										[r, y, 0],
										[r, f, 0],
										[r, f, 14],
										[r, y, 14],
									])}
								/>
								<polygon
									className={styles.top}
									points={polygon([
										[x, y, 14],
										[r, y, 14],
										[r, f, 14],
										[x, f, 14],
									])}
								/>
							</g>
						);
					})}
				<polyline
					className={styles.rim}
					points={polygon([
						[left, front, 0],
						[right, front, 0],
						[right, back, 0],
					])}
				/>
			</svg>
		</figure>
	);
}

function ChildComponents({ diagram, parentName }: { diagram: DiagramOption; parentName: string }) {
	const scryIdentifier = diagram.scryIdentifier || diagram.id;
	const query = useGetChildDiagramBlocksQuery(
		{ scryIdentifier },
		{
			queryKey: ["GetBlocks", "child-components", diagram.clerkOrgId, scryIdentifier],
			staleTime: 30_000,
		},
	);
	const components = query.data?.blocks.filter((block) => block.name);
	if (query.isLoading) return <p role="status">Loading components…</p>;
	if (query.isError) return <p role="status">Couldn’t load components.</p>;
	if (!components?.length) return <p>No components in this diagram.</p>;

	return (
		<div className={styles.componentDetails}>
			<DiagramPreview blocks={components} parentName={parentName} />
			<ul className={styles.components} aria-label={`Components in ${diagramDisplayName(diagram)}`}>
				{components.map(({ name, icon, consumerType }) => (
					<li key={name}>
						{icon ? <span aria-hidden="true">{icon}</span> : <Box size={15} aria-hidden="true" />}
						<strong>{name}</strong>
						{consumerType && <small>{getClassificationMetadata(consumerType).label}</small>}
					</li>
				))}
			</ul>
		</div>
	);
}

export function ChildDiagramsCard({
	blockName,
	catalog,
	targets,
	onHighlightChange,
}: {
	blockName: string;
	catalog?: ChildDiagramCatalog;
	targets: ChildDiagramConnection[];
	onHighlightChange: (highlighted: boolean) => void;
}) {
	const interactive = useContext(CardContentInteractiveContext);
	const queryClient = useQueryClient();
	const [opening, setOpening] = useState(false);
	const [navigationError, setNavigationError] = useState(false);
	async function enter(diagram: DiagramOption) {
		if (!catalog || opening) return;
		setOpening(true);
		setNavigationError(false);
		const origin = mapSelectionStore.get();
		const variables = { scryIdentifier: diagram.scryIdentifier || diagram.id };
		window.dispatchEvent(new Event("scryr-enter-child"));
		try {
			await Promise.all([
				cameraStore.enterBlock(blockName),
				queryClient.fetchQuery({
					queryKey: ["GetBlocks", variables],
					queryFn: graphqlFetcher<GetBlocksQuery, typeof variables>(GetBlocksDocument, variables),
					staleTime: 30_000,
				}),
			]);
			if (mapSelectionStore.get() !== origin) return;
			onHighlightChange(false);
			selectDiagram(diagram, { map: catalog.parent, block: blockName });
		} catch {
			setNavigationError(true);
		} finally {
			setOpening(false);
		}
	}
	return (
		<article
			className={cardStyles.card}
			aria-label="Child diagrams"
			onPointerEnter={() => onHighlightChange(true)}
			onPointerLeave={(event) => onHighlightChange(event.currentTarget.matches(":focus-within"))}
			onFocus={() => onHighlightChange(true)}
			onBlur={(event) => {
				if (!event.currentTarget.contains(event.relatedTarget)) {
					onHighlightChange(event.currentTarget.matches(":hover"));
				}
			}}
		>
			<header className={cardStyles.header}>
				<CardTitle icon={<Network aria-hidden="true" />}>Child Diagrams</CardTitle>
				<CardCloseButton />
			</header>
			<div className={cardStyles.sections} inert={!interactive}>
				{navigationError && <p role="alert">Couldn’t open the diagram. Try again.</p>}
				{targets.map(({ target, description }) => {
					const diagram = catalog?.diagrams.find(
						(map) => map.id !== catalog.parent.id && (map.scryIdentifier || map.id) === target,
					);
					const label = diagram ? diagramDisplayName(diagram) : target;
					return (
						<section
							key={target}
							className={`${cardStyles.panel} ${styles.diagram}`}
							aria-label={label}
						>
							<div className={styles.diagramHeader}>
								<h3>{label}</h3>
								{diagram && catalog && (
									<button
										type="button"
										className={`${cardStyles.cardAction} ${styles.open}`}
										aria-label={`Open ${label}`}
										disabled={opening}
										onClick={() => void enter(diagram)}
									>
										{opening ? "Entering…" : "Enter diagram"}{" "}
										<ArrowDownRight size={15} aria-hidden="true" />
									</button>
								)}
							</div>
							{description && <p className={styles.description}>{description}</p>}
							{diagram ? (
								<ChildComponents diagram={diagram} parentName={blockName} />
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
