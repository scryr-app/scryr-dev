import { Activity, FlaskConical, Info, Power, Settings2, Shield } from "lucide-react";
import type { GetBlocksQuery } from "@/graphql/generated";
import { CardType } from "@/graphql/schema.generated";

export const cardTypes = {
	[CardType.Info]: { label: "Info", icon: Info },
	[CardType.Health]: { label: "Tests", icon: FlaskConical },
	[CardType.Vulnerabilities]: { label: "Vulnerabilities", icon: Shield },
	[CardType.Secrets]: { label: "Setting", icon: Settings2 },
	[CardType.Runtime]: { label: "Runtime", icon: Power },
	[CardType.Metrics]: { label: "Metrics", icon: Activity },
} satisfies Record<
	Exclude<CardType, CardType.Artifacts | CardType.Deployments>,
	{ label: string; icon: typeof Info }
>;

type Block = GetBlocksQuery["blocks"][number];
export type ManifestCard = Block["cards"][number];
export type HealthCardData = Extract<ManifestCard, { __typename: "HealthCard" }>;
export type MetricsCardData = Extract<ManifestCard, { __typename: "MetricsCard" }>;
export type VulnerabilitiesCardData = Extract<ManifestCard, { __typename: "VulnerabilitiesCard" }>;
export type SettingCardData = Extract<ManifestCard, { __typename: "SecretsCard" }>;

export type DisplayCard =
	| Exclude<ManifestCard, { __typename: "ArtifactsCard" | "DeploymentsCard" | "HealthCard" }>
	| { __typename: "HealthCard"; type: CardType.Health; evidence: HealthCardData[] };

/** Keep the slot and focus picker in sync when several reports feed one Tests card. */
export function identifyCards(cards: ManifestCard[]) {
	const evidence = cards.filter((card) => card.__typename === "HealthCard");
	const occurrences = new Map<string, number>();
	const identified: { card: DisplayCard; key: string; label: string }[] = [];
	for (const card of cards) {
		// Older manifests can still declare these card types.
		if (
			card.__typename === "ArtifactsCard" ||
			card.__typename === "DeploymentsCard" ||
			card.type === CardType.Artifacts ||
			card.type === CardType.Deployments
		)
			continue;
		const label = cardTypes[card.type].label;
		const ordinal = occurrences.get(card.type) ?? 0;
		if (card.__typename === "HealthCard" && ordinal) continue;
		occurrences.set(card.type, ordinal + 1);
		const key = ordinal ? `${card.type}:${ordinal + 1}` : card.type;
		identified.push({
			card:
				card.__typename === "HealthCard"
					? { __typename: "HealthCard", type: CardType.Health, evidence }
					: card,
			key,
			label,
		});
	}
	return identified;
}

export function isFullCommitSha(commit: string | null | undefined): commit is string {
	return !!commit && /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/i.test(commit);
}

export function matchesDiagramCommit(
	observed: string | null | undefined,
	diagram: string | null | undefined,
) {
	return isFullCommitSha(diagram) && diagram.toLowerCase() === observed?.toLowerCase();
}
