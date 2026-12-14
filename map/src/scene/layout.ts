import * as ELK from "elkjs";
import { BLOCK_CENTER_HEIGHT, BLOCK_DIMENSIONS } from "@/block/dimensions";
import type { Block } from "@/graphql/generated.ts";

const elk = new ELK.default();

export const LAYOUT_SCALE = 1 / 50;

interface ElkLayoutNode {
	id: string;
	x?: number;
	y?: number;
	width?: number;
	height?: number;
}

interface ElkLayoutSection {
	startPoint: { x: number; y: number };
	endPoint: { x: number; y: number };
	bendPoints?: Array<{ x: number; y: number }>;
}

interface ElkLayoutEdge {
	id: string;
	sources?: string[];
	targets?: string[];
	sections?: ElkLayoutSection[];
}

interface ElkLayoutGraph {
	children?: ElkLayoutNode[];
	edges?: ElkLayoutEdge[];
	width?: number;
	height?: number;
}

export interface LayoutNode {
	id: string;
	x: number;
	y: number;
	width: number;
	height: number;
}

export interface LayoutEdge {
	id: string;
	source: string;
	target: string;
	sections?: Array<{
		startPoint: { x: number; y: number };
		endPoint: { x: number; y: number };
		bendPoints?: Array<{ x: number; y: number }>;
	}>;
}

export interface LayoutGroup {
	id: string;
	tag: string;
	nodeIds: string[];
	boundingBox: {
		minX: number;
		minY: number;
		maxX: number;
		maxY: number;
	};
	/**
	 * ELK-coordinate position for the region label sign.
	 * Placed at the front edge of the region facing the camera
	 * (camera is at world [13,12,13] → max ELK-Y = max world-Z edge).
	 */
	signPosition: { x: number; y: number };
}

export interface LayoutResult {
	nodes: LayoutNode[];
	edges: LayoutEdge[];
	groups: LayoutGroup[];
	width: number;
	height: number;
}

export type LayoutBlock = Pick<Block, "name" | "connections" | "tags">;

export interface LayoutOptions {
	algorithm?: "layered" | "force" | "stress" | "mrtree" | "radial";
	direction?: "RIGHT" | "LEFT" | "DOWN" | "UP";
	nodeSpacing?: number;
	layerSpacing?: number;
	componentSpacing?: number;
	nodeWidth?: number;
	nodeHeight?: number;
}

function normalizeGraphId(value: string | null | undefined): string | null {
	if (typeof value !== "string") {
		return null;
	}

	const normalized = value.trim();
	return normalized.length > 0 ? normalized : null;
}

/**
 * Layout blocks using ELK (Eclipse Layout Kernel)
 * Automatically positions nodes and routes edges based on connections
 * Maintains flat layout with tag information in node metadata
 */
export async function layoutBlocks(
	blocks: LayoutBlock[],
	options: LayoutOptions = {},
): Promise<LayoutResult> {
	const {
		algorithm = "layered",
		direction = "DOWN",
		nodeSpacing = 80,
		layerSpacing = 100,
		// ELK works on the ground footprint; visibility also accounts for height.
		nodeWidth = BLOCK_DIMENSIONS.width / LAYOUT_SCALE,
		nodeHeight = BLOCK_DIMENSIONS.depth / LAYOUT_SCALE,
	} = options;

	const layoutBlocks = blocks
		.map((block) => {
			const name = normalizeGraphId(block.name);
			if (!name) {
				return null;
			}

			return {
				...block,
				name,
				connections: block.connections
					.map((connection) => normalizeGraphId(connection))
					.filter((connection): connection is string => connection !== null),
				tags: block.tags
					.map((tag) => normalizeGraphId(tag))
					.filter((tag): tag is string => tag !== null),
			};
		})
		.filter((block) => block !== null);

	const nodeIds = new Set(layoutBlocks.map((block) => block.name));
	const invalidConnections: string[] = [];

	// Build flat ELK graph (no nesting to avoid overlaps)
	// Blocks are positioned based on connections, not grouping
	const graph = {
		id: "root",
		layoutOptions: {
			"elk.algorithm": algorithm,
			"elk.direction": direction,
			"elk.spacing.nodeNode": nodeSpacing.toString(),
			...(options.componentSpacing === undefined
				? {}
				: {
						"elk.spacing.componentComponent": options.componentSpacing.toString(),
					}),
			"elk.layered.spacing.nodeNodeBetweenLayers": layerSpacing.toString(),
			"elk.edgeRouting": "ORTHOGONAL",
			"elk.spacing.edgeNode": "50",
			"elk.spacing.edgeEdge": "30",
			"elk.aspectRatio": "1.0", // Aim for square-like layout (1:1 ratio)
			"elk.layered.nodePlacement.strategy": "NETWORK_SIMPLEX", // Better distribution
		},
		children: layoutBlocks.map((block) => ({
			id: block.name,
			width: nodeWidth,
			height: nodeHeight,
			labels: [{ text: block.name }],
			properties: {
				tags: block.tags.join(","),
			},
		})),
		edges: layoutBlocks.flatMap((block) =>
			[...new Set(block.connections)].flatMap((target) => {
				if (!nodeIds.has(target)) {
					invalidConnections.push(`${block.name} -> ${target}`);
					return [];
				}

				return [
					{
						id: JSON.stringify([block.name, target]),
						sources: [block.name],
						targets: [target],
					},
				];
			}),
		),
	};

	if (invalidConnections.length > 0) {
		console.warn(
			`Skipping ${invalidConnections.length} invalid graph connection(s):`,
			invalidConnections,
		);
	}

	// Run ELK layout
	const layouted = (await elk.layout(graph)) as ElkLayoutGraph;

	// Extract positioned nodes
	const nodes: LayoutNode[] =
		layouted.children?.map((node) => ({
			id: node.id,
			x: node.x ?? 0,
			y: node.y ?? 0,
			width: node.width ?? nodeWidth,
			height: node.height ?? nodeHeight,
		})) ?? [];

	// Calculate center of all nodes to center layout around (0,0)
	if (nodes.length > 0) {
		const minX = Math.min(...nodes.map((n) => n.x));
		const maxX = Math.max(...nodes.map((n) => n.x + n.width));
		const minY = Math.min(...nodes.map((n) => n.y));
		const maxY = Math.max(...nodes.map((n) => n.y + n.height));

		const centerX = (minX + maxX) / 2;
		const centerY = (minY + maxY) / 2;

		// Offset all nodes to center them at (0,0)
		nodes.forEach((node) => {
			node.x -= centerX;
			node.y -= centerY;
		});
	}

	// Extract routed edges
	const edges: LayoutEdge[] =
		layouted.edges?.map((edge) => ({
			id: edge.id,
			source: edge.sources?.[0] ?? "",
			target: edge.targets?.[0] ?? "",
			sections: edge.sections?.map((section) => ({
				startPoint: section.startPoint,
				endPoint: section.endPoint,
				bendPoints: section.bendPoints,
			})),
		})) ?? [];

	// Offset edge points to match node centering
	if (nodes.length > 0) {
		const allNodePositions =
			layouted.children?.map((node) => ({
				x: node.x ?? 0,
				y: node.y ?? 0,
			})) ?? [];

		const minX = Math.min(...allNodePositions.map((n) => n.x));
		const maxX = Math.max(
			...allNodePositions.map((n) => n.x + (layouted.children?.[0]?.width ?? nodeWidth)),
		);
		const minY = Math.min(...allNodePositions.map((n) => n.y));
		const maxY = Math.max(
			...allNodePositions.map((n) => n.y + (layouted.children?.[0]?.height ?? nodeHeight)),
		);

		const centerX = (minX + maxX) / 2;
		const centerY = (minY + maxY) / 2;

		edges.forEach((edge) => {
			if (edge.sections) {
				edge.sections.forEach((section) => {
					section.startPoint.x -= centerX;
					section.startPoint.y -= centerY;
					section.endPoint.x -= centerX;
					section.endPoint.y -= centerY;
					if (section.bendPoints) {
						section.bendPoints.forEach((bendPoint) => {
							bendPoint.x -= centerX;
							bendPoint.y -= centerY;
						});
					}
				});
			}
		});
	}

	// Calculate tag-based groups with bounding boxes
	const tagGroups = new Map<string, string[]>();
	layoutBlocks.forEach((block) => {
		const { name } = block;
		new Set(block.tags).forEach((tag) => {
			if (!tagGroups.has(tag)) {
				tagGroups.set(tag, []);
			}
			tagGroups.get(tag)?.push(name);
		});
	});

	const groups: LayoutGroup[] = Array.from(tagGroups.entries())
		.map(([tag, nodeIds]) => {
			// Find bounding box for all nodes in this group
			const groupNodes = nodes.filter((n) => nodeIds.includes(n.id));
			if (groupNodes.length === 0) {
				return null;
			}
			const minX = Math.min(...groupNodes.map((n) => n.x));
			const maxX = Math.max(...groupNodes.map((n) => n.x + n.width));
			const minY = Math.min(...groupNodes.map((n) => n.y));
			const maxY = Math.max(...groupNodes.map((n) => n.y + n.height));

			// Sign sits at the front edge of the region facing the camera.
			// Camera is at world [13,12,13] → positive world-Z = maximum ELK-Y.
			// Place horizontally centred on the region, at the max-Y (front) edge.
			const signPosition = {
				x: (minX + maxX) / 2,
				y: maxY,
			};

			return {
				id: `tag-${tag}`,
				tag,
				nodeIds,
				boundingBox: { minX, maxX, minY, maxY },
				signPosition,
			};
		})
		.filter((g) => g !== null) as LayoutGroup[];

	return {
		nodes,
		edges,
		groups,
		width: layouted.width ?? 0,
		height: layouted.height ?? 0,
	};
}

/**
 * Convert layout positions to 3D world coordinates
 * Scales down the layout to fit in the 3D scene
 */
export function toWorldCoordinates(
	x: number,
	y: number,
	scale = LAYOUT_SCALE,
	height: number = 0,
): [number, number, number] {
	return [x * scale, 0 + height, y * scale];
}

/**
 * Get node position in world coordinates
 */
export function getNodeWorldPosition(
	nodeId: string,
	layout: LayoutResult,
	scale = LAYOUT_SCALE,
): [number, number, number] | null {
	const node = layout.nodes.find((n) => n.id === nodeId);
	if (!node) return null;

	// Use center of node
	return toWorldCoordinates(node.x + node.width / 2, node.y + node.height / 2, scale);
}

export const FLOOR_SIGN_THICKNESS = 0.02;

// Use one plane for all connections so a route crossing several raised regions
// never rises through a lower region's labels. Highlighted wires have radius 0.0425.
export function getConnectionHeight(
	surfaces: readonly { corners: ReturnType<typeof calculateRegionCorners> }[],
) {
	return surfaces.reduce((top, { corners }) => Math.max(top, corners.p1[1]), 0) + 0.05;
}

export function getEdgeWorldPath(
	edge: LayoutEdge,
	height: number,
): Array<[number, number, number]> | null {
	const section = edge.sections?.[0];
	if (!section) return null;
	const points = [section.startPoint, ...(section.bendPoints ?? []), section.endPoint];
	if (points.every(({ x, y }) => x === points[0].x && y === points[0].y)) return null;
	return points.map(({ x, y }) => toWorldCoordinates(x, y, LAYOUT_SCALE, height));
}

/**
 * Calculate the area of a group including its margin
 */
function calculateGroupArea(group: LayoutGroup, marginPercent = 0.1): number {
	const { minX, maxX, minY, maxY } = calculateGroupBounds(group, marginPercent);
	return (maxX - minX) * (maxY - minY);
}

/**
 * Calculate expanded bounds for a group including margin
 */
function calculateGroupBounds(
	group: LayoutGroup,
	marginPercent = 0.1,
): { minX: number; maxX: number; minY: number; maxY: number } {
	const { minX, maxX, minY, maxY } = group.boundingBox;
	const width = maxX - minX;
	const height = maxY - minY;
	// A single block needs only a narrow rim. A percentage margin makes
	// wider blocks look like shared regions and eats into adjacent gaps.
	const singleBlock = group.nodeIds.length === 1;
	const minimumMargin = (singleBlock ? 0.125 : 0.4) / LAYOUT_SCALE;
	const marginX = singleBlock ? minimumMargin : Math.max(minimumMargin, width * marginPercent);
	const marginY = singleBlock ? minimumMargin : Math.max(minimumMargin, height * marginPercent);

	return {
		minX: minX - marginX,
		maxX: maxX + marginX,
		minY: minY - marginY,
		maxY: maxY + marginY,
	};
}

/**
 * Check if two bounding boxes overlap
 */
function boundsOverlap(
	bounds1: { minX: number; maxX: number; minY: number; maxY: number },
	bounds2: { minX: number; maxX: number; minY: number; maxY: number },
): boolean {
	return !(
		bounds1.maxX < bounds2.minX ||
		bounds2.maxX < bounds1.minX ||
		bounds1.maxY < bounds2.minY ||
		bounds2.maxY < bounds1.minY
	);
}

/**
 * Calculate z-offset for a group based on overlaps with larger groups
 * Smaller groups that overlap with larger groups are lifted higher
 */
export function calculateGroupZOffset(group: LayoutGroup, allGroups: LayoutGroup[]): number {
	const thisBounds = calculateGroupBounds(group);
	if (group.nodeIds.length === 1) {
		let offset = 0;
		for (const otherGroup of allGroups) {
			if (
				otherGroup.nodeIds.length > 1 &&
				boundsOverlap(thisBounds, calculateExpandedGroupBounds(otherGroup, allGroups))
			) {
				offset = Math.max(offset, calculateSharedGroupZOffset(otherGroup, allGroups) + 0.05);
			}
		}
		return offset;
	}

	return calculateSharedGroupZOffset(group, allGroups);
}

function calculateSharedGroupZOffset(group: LayoutGroup, allGroups: LayoutGroup[]): number {
	const thisArea = calculateGroupArea(group);
	const thisBounds = calculateGroupBounds(group);
	let largerOverlapCount = 0;

	allGroups.forEach((otherGroup) => {
		if (group.id === otherGroup.id) return;

		const otherArea = calculateGroupArea(otherGroup);
		const otherBounds = calculateGroupBounds(otherGroup);

		// If this group overlaps with a larger group, increment counter
		if (boundsOverlap(thisBounds, otherBounds) && otherArea > thisArea) {
			largerOverlapCount++;
		}
	});

	// Each overlap level adds 0.05 units of height
	return largerOverlapCount * 0.05;
}

/**
 * Calculate the maximum z-offset for all groups containing a block
 * This determines how high the block should be positioned
 */
export function calculateBlockZOffset(blockName: string, layout: LayoutResult): number {
	let maxZOffset = 0;

	layout.groups.forEach((group) => {
		if (group.nodeIds.includes(blockName)) {
			const zOffset = calculateGroupZOffset(group, layout.groups);
			maxZOffset = Math.max(maxZOffset, zOffset);
		}
	});

	return maxZOffset;
}

/**
 * Get the Y-axis height for a block (above its region)
 */
export function getBlockHeight(blockName: string, layout: LayoutResult): number {
	const regionZOffset = calculateBlockZOffset(blockName, layout);
	return regionZOffset + BLOCK_CENTER_HEIGHT; // 1.2 units above the region
}

/**
 * Calculate expand factor for a group based on overlaps
 * Larger groups that overlap with smaller groups are expanded
 */
export function calculateGroupExpandFactor(group: LayoutGroup, allGroups: LayoutGroup[]): number {
	if (group.nodeIds.length === 1) return 1;

	const thisArea = calculateGroupArea(group);
	const thisBounds = calculateGroupBounds(group);
	let hasOverlap = false;

	allGroups.forEach((otherGroup) => {
		if (group.id === otherGroup.id) return;

		const otherArea = calculateGroupArea(otherGroup);
		const otherBounds = calculateGroupBounds(otherGroup);

		// If this group overlaps with a smaller group, it should expand
		if (boundsOverlap(thisBounds, otherBounds) && otherArea < thisArea) {
			hasOverlap = true;
		}
	});

	return hasOverlap ? 1.15 : 1; // Expand by 15% if overlapping
}

function calculateExpandedGroupBounds(
	group: LayoutGroup,
	allGroups: LayoutGroup[],
	marginPercent = 0.1,
) {
	const { minX, maxX, minY, maxY } = calculateGroupBounds(group, marginPercent);
	const extra = (calculateGroupExpandFactor(group, allGroups) - 1) / 2;
	const extraX = (maxX - minX) * extra;
	const extraY = (maxY - minY) * extra;
	return { minX: minX - extraX, maxX: maxX + extraX, minY: minY - extraY, maxY: maxY + extraY };
}

/** Calculate padded, layered region corners in world coordinates. */
export function calculateRegionCorners(
	group: LayoutGroup,
	allGroups: LayoutGroup[],
	marginPercent = 0.1,
) {
	const { minX, maxX, minY, maxY } = calculateExpandedGroupBounds(group, allGroups, marginPercent);
	const height = calculateGroupZOffset(group, allGroups) + 0.03;
	return {
		p1: toWorldCoordinates(minX, minY, LAYOUT_SCALE, height),
		p2: toWorldCoordinates(maxX, minY, LAYOUT_SCALE, height),
		p3: toWorldCoordinates(maxX, maxY, LAYOUT_SCALE, height),
		p4: toWorldCoordinates(minX, maxY, LAYOUT_SCALE, height),
	};
}

/** Co-located single-block tags label the same physical surface. */
export function getRegionSurfaces(layout: LayoutResult) {
	const singleBlockLabels = new Map<string, string[]>();
	const surfaces = layout.groups.flatMap((group) => {
		const labels = [group.tag];
		const singleBlock = group.nodeIds.length === 1;
		if (singleBlock) {
			const block = group.nodeIds[0];
			const existing = singleBlockLabels.get(block);
			if (existing) {
				existing.push(group.tag);
				return [];
			}
			singleBlockLabels.set(block, labels);
		}
		const corners = calculateRegionCorners(group, layout.groups);
		return [{ id: group.id, singleBlock, labels, corners }];
	});
	const signHeight = getConnectionHeight(surfaces) + 0.065 + FLOOR_SIGN_THICKNESS / 2;
	return surfaces.map((surface) => ({ ...surface, signs: floorSigns(surface, signHeight) }));
}

/** Lay tags flat in centered rows along the front edge, below the docked card. */
function floorSigns(
	{
		labels,
		corners,
		singleBlock,
	}: {
		labels: string[];
		corners: ReturnType<typeof calculateRegionCorners>;
		singleBlock: boolean;
	},
	signHeight: number,
) {
	const { p3, p4 } = corners;
	const width = p3[0] - p4[0];
	const gap = 0.05;
	const fontSize = singleBlock ? 0.28 : 0.36;
	const rows: { width: number; items: { label: string; width: number }[] }[] = [];
	for (const label of labels) {
		const itemWidth = Math.min(width, Math.max(1, label.length) * 0.55 * fontSize + 0.16);
		let row = rows.at(-1);
		if (!row || row.width + gap + itemWidth > width) {
			row = { width: 0, items: [] };
			rows.push(row);
		}
		row.width += (row.items.length ? gap : 0) + itemWidth;
		row.items.push({ label, width: itemWidth });
	}

	// Limit the footprint even when a block has many tags.
	const pitch = Math.min(fontSize + 0.16, 1.2 / rows.length);
	return rows.flatMap((row, index) => {
		let left = p4[0] + (width - row.width) / 2;
		return row.items.map(({ label, width }) => {
			const x = left + width / 2;
			left += width + gap;
			const position: [number, number, number] = [x, signHeight, p3[2] + (index + 0.5) * pitch];
			return {
				label,
				position,
				width,
				depth: pitch * 0.9,
				fontSize: Math.min(fontSize, pitch * 0.65),
			};
		});
	});
}
