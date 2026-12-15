import { expect, it } from "vite-plus/test";
import type { DiagramOption } from "./diagramNavigation";
import { environmentComparison } from "./diagramEnvironment";

function diagram(
	scryIdentifier: string,
	clerkOrgId = "owner",
	isChildDiagram = false,
): DiagramOption {
	return {
		id: scryIdentifier,
		key: scryIdentifier,
		name: "Catalog",
		theme: null,
		scryIdentifier,
		clerkOrgId,
		isChildDiagram,
		orgSlug: null,
		folderPath: "",
		fileName: "index.scry",
		gitCommitSha: null,
		updatedAt: "",
	};
}

it("matches published variants by binding and organization, including child diagrams", () => {
	const active = diagram("catalog@dev", "owner", true);
	const staging = diagram("catalog@staging", "owner", true);
	expect(
		environmentComparison(active, [
			active,
			staging,
			diagram("storefront@prod", "owner"),
			diagram("catalog@prod", "other", true),
		]),
	).toEqual({ environment: "dev", options: [{ environment: "staging", map: staging }] });
});

it("compares Local with Dev while keeping their source identities separate", () => {
	const local = diagram("catalog@local");
	const dev = diagram("catalog@dev");
	const maps = [diagram("catalog"), dev, local];
	expect(environmentComparison(local, maps)).toEqual({
		environment: "local",
		options: [{ environment: "dev", map: dev }],
	});
	expect(environmentComparison(dev, maps)?.options).toEqual([{ environment: "local", map: local }]);
});

it("uses a matching legacy map as dev until the explicit dev variant exists", () => {
	const legacy = diagram("catalog");
	const dev = diagram("catalog@dev");
	const staging = diagram("catalog@staging");
	expect(environmentComparison(legacy, [legacy])).toBeUndefined();
	expect(environmentComparison(legacy, [legacy, staging])?.options[0].map).toBe(staging);
	expect(environmentComparison(staging, [legacy, staging])?.options[0].map).toBe(legacy);
	expect(environmentComparison(staging, [legacy, dev, staging])?.options[0].map).toBe(dev);
	expect(environmentComparison(legacy, [legacy, dev, staging])).toBeUndefined();
});
