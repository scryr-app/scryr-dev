import { expect, it } from "vite-plus/test";
import type { GetBlocksQuery } from "./generated";
import { normalizeBlock } from "./useBlocksData";

function block(
	overrides: Partial<GetBlocksQuery["blocks"][number]> = {},
): GetBlocksQuery["blocks"][number] {
	return {
		name: "API",
		manifestId: null,
		cards: [],
		description: null,
		version: null,
		lineNumber: null,
		consumerType: null,
		icon: null,
		sourceCodeUrl: null,
		owners: null,
		cicdTool: null,
		connections: [],
		connectionDetails: [],
		languages: [],
		frameworks: [],
		metricTools: [],
		docs: [],
		tags: [],
		website: [],
		rawJsonString: "{}",
		...overrides,
	};
}

it("preserves plural enum arrays supplied by GraphQL", () => {
	const normalized = normalizeBlock(
		block({
			languages: ["typescript", "python"],
			metricTools: ["datadog", "loki", "jaeger"],
		}),
	);
	expect(normalized.languages).toEqual(["typescript", "python"]);
	expect(normalized.metricTools).toEqual(["datadog", "loki", "jaeger"]);
});

it("preserves named documentation and website links", () => {
	const docs = [{ siteName: "API guide", httpUrl: "https://example.com/docs" }];
	const website = [{ siteName: "Status page", httpUrl: "https://example.com/status" }];
	const normalized = normalizeBlock(block({ docs, website }));
	expect(normalized.docs).toEqual(docs);
	expect(normalized.website).toEqual(website);
});

it("does not repopulate explicitly empty lists from raw JSON", () => {
	const normalized = normalizeBlock(
		block({
			rawJsonString: JSON.stringify({
				info: {
					languages: ["python"],
					metricTools: ["datadog"],
					language: "javascript",
					deployment: "lambda",
					authType: "jwt",
				},
			}),
		}),
	);
	expect(normalized.languages).toEqual([]);
	expect(normalized.metricTools).toEqual([]);
	expect(normalized).not.toHaveProperty("authType");
});
