import { readFileSync } from "node:fs";
import { expect, it } from "vite-plus/test";
import { calculateRegionCorners, getBlockHeight, getEdgeWorldPath, layoutBlocks } from "./layout";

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
	const path = getEdgeWorldPath(edge, layout);
	if (!path) throw new Error("Missing Dokku connection path");

	const [x, , z] = path[path.length - 1];
	expect(x).toBeGreaterThan(p1[0]);
	expect(x).toBeLessThan(p3[0]);
	expect(z).toBeGreaterThan(p1[2]);
	expect(z).toBeLessThan(p3[2]);
	expect(Math.min(...path.map(([, height]) => height))).toBeGreaterThan(p1[1] + 0.1);
	expect(path[0][1]).toBe(getBlockHeight(edge.source, layout));
	expect(path[path.length - 1][1]).toBe(getBlockHeight(edge.target, layout));
});
