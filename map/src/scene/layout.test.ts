import { readFileSync } from "node:fs";
import { expect, it } from "vite-plus/test";
import {
	LAYOUT_SCALE,
	calculateRegionCorners,
	getRegionSurfaces,
	getConnectionHeight,
	FLOOR_SIGN_THICKNESS,
	getEdgeWorldPath,
	layoutBlocks,
} from "./layout";

it("keeps the Dokku App Builder connection clear of the TLS region", async () => {
	const sampleFile = new URL(
		"../../../crystal/crystal-server/src/samples.generated.json",
		import.meta.url,
	);
	const samples = JSON.parse(readFileSync(sampleFile, "utf8")) as {
		dokku: {
			diagrams: {
				manifests: { name: string; tags: string[]; connections: { target: string }[] }[];
			}[];
		};
	};
	const layout = await layoutBlocks(
		samples.dokku.diagrams[0].manifests.map(({ name, tags, connections }) => ({
			name,
			tags,
			connections: connections.map(({ target }) => target),
		})),
	);
	const tlsRegion = layout.groups.find(({ tag }) => tag === "tls");
	const edge = layout.edges.find(
		({ source, target }) => source === "App Builder" && target === "Docker Scheduler",
	);
	if (!tlsRegion || !edge) throw new Error("Missing Dokku region or edge");

	const { p1, p3 } = calculateRegionCorners(tlsRegion, layout.groups);
	const path = getEdgeWorldPath(edge, getConnectionHeight(getRegionSurfaces(layout)));
	if (!path) throw new Error("Missing Dokku connection path");

	const [x, , z] = path[path.length - 1];
	expect(x).toBeGreaterThan(p1[0]);
	expect(x).toBeLessThan(p3[0]);
	expect(z).toBeGreaterThan(p1[2]);
	expect(z).toBeLessThan(p3[2]);
	expect(Math.min(...path.map(([, height]) => height))).toBeGreaterThan(p1[1] + 0.0425);
	expect(Math.max(...path.map(([, height]) => height))).toBeLessThan(p1[1] + 0.2);
});

it("keeps bends above the floor and below the labels even when highlighted", async () => {
	const layout = await layoutBlocks([{ name: "API", tags: ["service"], connections: [] }]);
	const surfaces = getRegionSurfaces(layout);
	const [x, y, z] = surfaces[0].signs[0].position;
	const edge = {
		id: "connection",
		source: "left",
		target: "right",
		sections: [
			{
				startPoint: { x: (x - 3) / LAYOUT_SCALE, y: z / LAYOUT_SCALE },
				bendPoints: [{ x: (x + 3) / LAYOUT_SCALE, y: z / LAYOUT_SCALE }],
				endPoint: { x: (x + 3) / LAYOUT_SCALE, y: (z + 2) / LAYOUT_SCALE },
			},
		],
	};
	const path = getEdgeWorldPath(edge, getConnectionHeight(surfaces))!;
	expect(path.map(([px, , pz]) => [px, pz])).toEqual([
		[x - 3, expect.closeTo(z)],
		[x + 3, expect.closeTo(z)],
		[x + 3, expect.closeTo(z + 2)],
	]);
	for (const [, height] of path) {
		expect(height - 0.0425).toBeGreaterThan(surfaces[0].corners.p1[1]);
		expect(height + 0.0425).toBeLessThan(y - FLOOR_SIGN_THICKNESS / 2);
		expect(height).toBeLessThan(0.2);
	}
	const bare = getEdgeWorldPath(edge, getConnectionHeight([]))!;
	expect(bare[0][1]).toBeGreaterThan(0.0425);
	expect(bare[0][1]).toBeLessThan(path[0][1]);
});
