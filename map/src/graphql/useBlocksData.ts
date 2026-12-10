import { useMemo } from "react";
import {
	ConnectionType,
	type GetBlocksQuery,
	type GetBlocksQueryVariables,
	useGetBlocksQuery,
} from "@/graphql/generated";
import { useRuntimePreviewBlocks } from "@/graphql/runtimePreviewStore";

type Block = GetBlocksQuery["blocks"][number];
type RawRecord = Record<string, unknown>;

function asRecord(value: unknown): RawRecord | undefined {
	return value && typeof value === "object" && !Array.isArray(value)
		? (value as RawRecord)
		: undefined;
}

function parseRawJsonString(rawJsonString?: string | null): RawRecord | undefined {
	if (!rawJsonString) {
		return undefined;
	}

	try {
		return asRecord(JSON.parse(rawJsonString));
	} catch {
		return undefined;
	}
}

function getValue(source: RawRecord | undefined, path: string[]): unknown {
	let current: unknown = source;

	for (const part of path) {
		const record = asRecord(current);
		if (!record) {
			return undefined;
		}
		current = record[part];
	}

	return current;
}

function firstString(source: RawRecord | undefined, paths: string[][]): string | null {
	for (const path of paths) {
		const value = getValue(source, path);
		if (typeof value === "string" && value.length > 0) {
			return value;
		}
	}

	return null;
}

function nonEmptyString(value: unknown): string | null {
	return typeof value === "string" && value.trim().length > 0 ? value : null;
}

function firstStringArray(source: RawRecord | undefined, paths: string[][]): string[] {
	for (const path of paths) {
		const value = getValue(source, path);
		const strings = asStringArray(value);
		if (strings.length > 0) {
			return strings;
		}
	}

	return [];
}

function asStringArray(value: unknown): string[] {
	if (!Array.isArray(value)) {
		return [];
	}

	return value.filter((item): item is string => typeof item === "string");
}

function normalizeLinks(value: unknown): Block["docs"] {
	if (!Array.isArray(value)) {
		return [];
	}

	return value.flatMap((value) => {
		const link = asRecord(value);
		if (!link) {
			return [];
		}
		return [
			{
				siteName: nonEmptyString(link.siteName) ?? nonEmptyString(link.site_name),
				httpUrl: nonEmptyString(link.httpUrl) ?? nonEmptyString(link.http_url),
			},
		];
	});
}

function normalizeDiagramGlyphs(value: string): string {
	return value.replaceAll("…", "...").replaceAll("—", "-");
}

export function normalizeBlock({ connectionDetails, ...block }: Block): Block {
	// The 3D text font does not include these Unicode punctuation glyphs.
	// Normalize them at the data boundary so labels and metadata cards are safe.
	const sanitizedBlock = JSON.parse(normalizeDiagramGlyphs(JSON.stringify(block))) as Block;
	const raw = parseRawJsonString(sanitizedBlock.rawJsonString);
	const rawDocs = getValue(raw, ["info", "docs"]) ?? getValue(raw, ["docs"]);
	const rawWebsite = getValue(raw, ["info", "website"]) ?? getValue(raw, ["website"]);

	return {
		...sanitizedBlock,
		connections: asStringArray(sanitizedBlock.connections),
		connectionDetails: (connectionDetails ?? []).map((connection) => ({
			...connection,
			target:
				connection.kind === ConnectionType.ContainsDiagram
					? connection.target
					: normalizeDiagramGlyphs(connection.target),
		})),
		description:
			nonEmptyString(sanitizedBlock.description) ??
			firstString(raw, [["info", "description"], ["description"]]),
		version: sanitizedBlock.version ?? firstString(raw, [["info", "version"], ["version"]]),
		languages: Array.isArray(sanitizedBlock.languages)
			? asStringArray(sanitizedBlock.languages)
			: firstStringArray(raw, [["info", "languages"], ["languages"]]),
		frameworks:
			asStringArray(sanitizedBlock.frameworks).length > 0
				? asStringArray(sanitizedBlock.frameworks)
				: firstStringArray(raw, [["info", "frameworks"], ["frameworks"]]),
		docs: normalizeLinks(sanitizedBlock.docs?.length ? sanitizedBlock.docs : rawDocs),
		owners: sanitizedBlock.owners ?? firstString(raw, [["info", "owners"], ["owners"]]),
		metricTools: Array.isArray(sanitizedBlock.metricTools)
			? asStringArray(sanitizedBlock.metricTools)
			: firstStringArray(raw, [
					["info", "metricTools"],
					["info", "metric_tools"],
					["metricTools"],
					["metric_tools"],
				]),
		website: normalizeLinks(sanitizedBlock.website?.length ? sanitizedBlock.website : rawWebsite),
		tags: asStringArray(sanitizedBlock.tags),
	};
}

function normalizeBlocksData(data?: GetBlocksQuery): Block[] {
	if (!data || !Array.isArray(data.blocks)) {
		return [];
	}

	return data.blocks.filter(Boolean).map(normalizeBlock);
}

export function useBlocksData(
	variables?: GetBlocksQueryVariables,
	enabled = true,
	acceptRuntimePreview = true,
) {
	const preview = useRuntimePreviewBlocks();
	const runtimePreviewBlocks = acceptRuntimePreview ? preview : null;
	const query = useGetBlocksQuery(variables, {
		enabled: runtimePreviewBlocks === null && enabled,
		refetchInterval: 30_000,
	});
	const normalized = useMemo(
		() => normalizeBlocksData(enabled ? query.data : undefined),
		[query.data, enabled],
	);
	return {
		...query,
		blocks: runtimePreviewBlocks ?? normalized,
		error: runtimePreviewBlocks ? null : query.error,
		isLoading: runtimePreviewBlocks ? false : query.isLoading,
	};
}
