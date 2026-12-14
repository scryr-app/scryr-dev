import { PerspectiveCamera, Vector3 } from "three";
import { describe, expect, it } from "vite-plus/test";
import { BLOCK_DIMENSIONS } from "@/block/dimensions";
import type { Block } from "@/graphql/generated";
import * as appearances from "@/theme/appearance";
import {
	calculateRegionCorners,
	getBlockHeight,
	getRegionSurfaces,
	getConnectionHeight,
	FLOOR_SIGN_THICKNESS,
	LAYOUT_SCALE,
	type LayoutResult,
	layoutBlocks,
} from "./layout";
import {
	getLayoutOverview,
	type LayoutView,
	layoutBlocksForView,
	measureLayoutOverlap,
} from "./layoutOverview";

function block(name: string, connections: string[] = [], tags: string[] = []): Block {
	return {
		name,
		connections,
		connectionDetails: [],
		tags,
		docs: [],
		frameworks: [],
		languages: [],
		deployments: [],
		metricTools: [],
		website: [],
		rawJsonString: "{}",
		deliveryAssessments: [],
		cards: [],
	};
}

const view: LayoutView = {
	...appearances.industrialAppearance.view,
	aspect: 16 / 9,
};
const fanout = [
	block("root", ["a", "b", "c", "d", "e"]),
	...["a", "b", "c", "d", "e"].map((name) => block(name)),
];
const fixtures = {
	chain: Array.from({ length: 6 }, (_, i) => block(`chain-${i}`, i < 5 ? [`chain-${i + 1}`] : [])),
	fanout,
	dense: [
		block("a", ["d", "e", "f"]),
		block("b", ["d", "e", "f"]),
		block("c", ["d", "e", "f"]),
		block("d"),
		block("e"),
		block("f"),
	],
	disconnected: Array.from({ length: 8 }, (_, i) => block(`island-${i}`)),
	regions: [
		block("a", ["b", "c"], ["outer"]),
		block("b", ["d"], ["outer", "inner"]),
		block("c", ["d"], ["outer"]),
		block("d", [], ["inner"]),
	],
};

function expectAttachedRoutes(layout: LayoutResult) {
	for (const edge of layout.edges) {
		const source = layout.nodes.find((node) => node.id === edge.source);
		const target = layout.nodes.find((node) => node.id === edge.target);
		expect(source).toBeDefined();
		expect(target).toBeDefined();
		expect(edge.sections?.length).toBeGreaterThan(0);
		for (const section of edge.sections ?? []) {
			for (const [point, node] of [
				[section.startPoint, source],
				[section.endPoint, target],
			] as const) {
				if (!node) throw new Error("Missing edge endpoint");
				expect(point.x).toBeGreaterThanOrEqual(node.x - 1e-6);
				expect(point.x).toBeLessThanOrEqual(node.x + node.width + 1e-6);
				expect(point.y).toBeGreaterThanOrEqual(node.y - 1e-6);
				expect(point.y).toBeLessThanOrEqual(node.y + node.height + 1e-6);
				expect(
					Math.min(
						Math.abs(point.x - node.x),
						Math.abs(point.x - node.x - node.width),
						Math.abs(point.y - node.y),
						Math.abs(point.y - node.y - node.height),
					),
				).toBeLessThan(1e-6);
			}
			const points = [section.startPoint, ...(section.bendPoints ?? []), section.endPoint];
			for (let i = 1; i < points.length; i++) {
				expect(
					Math.min(
						Math.abs(points[i].x - points[i - 1].x),
						Math.abs(points[i].y - points[i - 1].y),
					),
				).toBeLessThan(1e-6);
			}
		}
	}
}

function expectVisibleInFrame(layout: LayoutResult, view: LayoutView) {
	const overview = getLayoutOverview(layout, view);
	// Reconstruct independently, as the rendered camera does.
	const camera = new PerspectiveCamera(view.fov, view.aspect, 0.1, overview.camera.far);
	camera.position.copy(overview.camera.position);
	camera.lookAt(overview.target);
	camera.updateMatrixWorld(true);
	for (const node of layout.nodes) {
		const height = getBlockHeight(node.id, layout);
		for (const x of [node.x, node.x + node.width]) {
			for (const z of [node.y, node.y + node.height]) {
				for (const y of [
					height - BLOCK_DIMENSIONS.height / 2,
					height + BLOCK_DIMENSIONS.height / 2 + 0.01,
				]) {
					const point = new Vector3(x * LAYOUT_SCALE, y, z * LAYOUT_SCALE).project(camera);
					expect(Math.abs(point.x)).toBeLessThan(0.87);
					expect(Math.abs(point.y)).toBeLessThan(0.87);
					expect(point.z).toBeGreaterThan(-1);
					expect(point.z).toBeLessThan(1);
				}
			}
		}
	}
}

describe("camera-aware ELK layout", () => {
	it.each(Object.entries(fixtures))(
		"reduces overlap and preserves routes for %s",
		async (_name, blocks) => {
			const baseline = await layoutBlocks(blocks);
			const selected = await layoutBlocksForView(blocks, view);
			const before = measureLayoutOverlap(baseline, view);
			const after = measureLayoutOverlap(selected, view);
			expect(after).toBeLessThanOrEqual(before + 1e-6);
			if (before > 0.01) expect(after).toBeLessThan(before * 0.5);
			expectAttachedRoutes(selected);
			expectVisibleInFrame(selected, view);
			for (const group of selected.groups) {
				const members = selected.nodes.filter((node) => group.nodeIds.includes(node.id));
				expect(group.boundingBox).toEqual({
					minX: Math.min(...members.map((node) => node.x)),
					maxX: Math.max(...members.map((node) => node.x + node.width)),
					minY: Math.min(...members.map((node) => node.y)),
					maxY: Math.max(...members.map((node) => node.y + node.height)),
				});
			}
		},
		20000,
	);

	it.each(Object.entries(appearances))(
		"fits and improves %s in landscape and portrait",
		async (_name, appearance) => {
			const baseline = await layoutBlocks(fanout);
			for (const aspect of [16 / 9, 9 / 16]) {
				const themeView = { ...appearance.view, aspect };
				const selected = await layoutBlocksForView(fanout, themeView);
				expect(measureLayoutOverlap(selected, themeView)).toBeLessThanOrEqual(
					measureLayoutOverlap(baseline, themeView) + 1e-6,
				);
				expectVisibleInFrame(selected, themeView);
			}
		},
		20000,
	);

	it("compacts the previous coarse spacing without hiding cards", async () => {
		const previous = await layoutBlocks(fanout, {
			nodeSpacing: 120,
			layerSpacing: 240,
			componentSpacing: 120,
		});
		const compact = await layoutBlocksForView(fanout, view);
		expect(compact.width * compact.height).toBeLessThan(previous.width * previous.height * 0.95);
		expect(measureLayoutOverlap(compact, view)).toBeLessThanOrEqual(
			measureLayoutOverlap(previous, view) + 1e-6,
		);
		expectAttachedRoutes(compact);
	});

	it("is deterministic and preserves compact layouts that are already clear", async () => {
		const first = await layoutBlocksForView(fanout, view);
		expect(await layoutBlocksForView(fanout, view)).toEqual(first);
		for (const blocks of [[], [block("alone")]]) {
			expect(await layoutBlocksForView(blocks, view)).toEqual(await layoutBlocks(blocks));
		}
	});

	it("stops searching when the request becomes stale", async () => {
		const baseline = await layoutBlocks(fanout);
		expect(await layoutBlocksForView(fanout, view, () => false)).toEqual(baseline);
	});
});

it("layers regions that overlap only through their floor padding", () => {
	const groups = [
		{
			id: "small",
			tag: "small",
			nodeIds: ["a", "b"],
			boundingBox: { minX: 0, maxX: 150, minY: 0, maxY: 50 },
			signPosition: { x: 75, y: 50 },
		},
		{
			id: "large",
			tag: "large",
			nodeIds: ["c", "d"],
			boundingBox: { minX: 0, maxX: 300, minY: 80, maxY: 130 },
			signPosition: { x: 150, y: 130 },
		},
	];
	const small = calculateRegionCorners(groups[0], groups);
	const large = calculateRegionCorners(groups[1], groups);
	expect(small.p3[2]).toBeGreaterThan(large.p1[2]);
	expect(small.p1[1]).toBeGreaterThan(large.p1[1]);
});

it("renders one compact region with all single-block labels above a shared region", async () => {
	const layout = await layoutBlocksForView(
		[block("a", ["b"], ["shared", "one", "two", "one"]), block("b", [], ["shared", "three"])],
		view,
	);
	const regions = getRegionSurfaces(layout);
	const [shared, first, second] = regions;
	expect(regions.map(({ singleBlock, labels }) => ({ singleBlock, labels }))).toEqual([
		{ singleBlock: false, labels: ["shared"] },
		{ singleBlock: true, labels: ["one", "two"] },
		{ singleBlock: true, labels: ["three"] },
	]);
	for (const [index, surface] of [first, second].entries()) {
		const { p1, p3 } = surface.corners;
		const node = layout.nodes[index];
		expect(p1[0]).toBeCloseTo(node.x * LAYOUT_SCALE - 0.125);
		expect(p1[2]).toBeCloseTo(node.y * LAYOUT_SCALE - 0.125);
		expect(p3[0]).toBeCloseTo((node.x + node.width) * LAYOUT_SCALE + 0.125);
		expect(p3[2]).toBeCloseTo((node.y + node.height) * LAYOUT_SCALE + 0.125);
		expect(p1[1]).toBeGreaterThan(shared.corners.p1[1]);
	}
	expect(first.corners.p3[2]).toBeLessThan(second.corners.p1[2]);
});

it("includes an isolated single-block region in overview framing", async () => {
	const layout = await layoutBlocks([block("a", [], ["single"])]);
	const { camera } = getLayoutOverview(layout, { ...view, aspect: 0.2 });
	for (const corner of Object.values(getRegionSurfaces(layout)[0].corners)) {
		const projected = new Vector3(...corner).project(camera);
		expect(Math.abs(projected.x)).toBeLessThan(0.87);
		expect(Math.abs(projected.y)).toBeLessThan(0.87);
	}
});

it("wraps floor labels below the cards and keeps them in the overview", async () => {
	const tags = [
		"frontend",
		"react",
		"vite",
		"b2b-storefront",
		"a very long tag that needs fitting",
	];
	const layout = await layoutBlocks([
		block("a", ["b"], [...tags, "shared"]),
		block("b", [], ["shared"]),
	]);
	const { camera } = getLayoutOverview(layout, { ...view, aspect: 0.5 });
	const regions = getRegionSurfaces(layout);
	const single = regions.find((region) => region.singleBlock)!;
	expect(single.signs.map((sign) => sign.label)).toEqual(tags);
	expect(new Set(single.signs.map(({ position }) => position[2])).size).toBeGreaterThan(1);
	const cardBottom = getBlockHeight("a", layout) - BLOCK_DIMENSIONS.height / 2;
	for (const { signs, corners } of regions) {
		for (const {
			position: [x, y, z],
			width,
			depth,
		} of signs) {
			expect(y + FLOOR_SIGN_THICKNESS / 2).toBeLessThan(cardBottom);
			expect(y - FLOOR_SIGN_THICKNESS / 2).toBeGreaterThan(getConnectionHeight(regions) + 0.0425);
			expect(x - width / 2).toBeGreaterThanOrEqual(corners.p4[0] - 1e-6);
			expect(x + width / 2).toBeLessThanOrEqual(corners.p3[0] + 1e-6);
			expect(z - depth / 2).toBeGreaterThan(corners.p3[2]);
			expect(z + depth / 2).toBeLessThanOrEqual(corners.p3[2] + 1.2);
			const projected = new Vector3(x + width / 2, y, z + depth / 2).project(camera);
			expect(Math.max(Math.abs(projected.x), Math.abs(projected.y))).toBeLessThan(0.87);
		}
	}
});
