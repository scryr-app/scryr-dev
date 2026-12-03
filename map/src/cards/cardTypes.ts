import { ClipboardCheck, Info, KeyRound, Package, Rocket, Shield } from "lucide-react";
import type { GetBlocksQuery } from "@/graphql/generated";
import { CardType } from "@/graphql/schema.generated";

export const cardTypes = {
	[CardType.Info]: { label: "Info", icon: Info },
	[CardType.Health]: { label: "Health", icon: ClipboardCheck },
	[CardType.Vulnerabilities]: { label: "Vulnerabilities", icon: Shield },
	[CardType.Secrets]: { label: "Secrets", icon: KeyRound },
	[CardType.Artifacts]: { label: "Artifacts", icon: Package },
	[CardType.Deployments]: { label: "Deployments", icon: Rocket },
} satisfies Record<CardType, { label: string; icon: typeof Info }>;

type Block = GetBlocksQuery["blocks"][number];
export type ManifestCard = Block["cards"][number];
export type HealthCardData = Extract<ManifestCard, { __typename: "HealthCard" }>;
export type VulnerabilitiesCardData = Extract<ManifestCard, { __typename: "VulnerabilitiesCard" }>;
export type SecretsCardData = Extract<ManifestCard, { __typename: "SecretsCard" }>;

/** Keep suite focus and slot selections attached to their labels across manifest reordering. */
export function identifyCards(cards: ManifestCard[]) {
	const occurrences = new Map<string, number>();
	return cards.map((card) => {
		const label = cardTypes[card.type].label;
		const subtitle = card.__typename === "HealthCard" && card.verification?.name;
		const base = subtitle ? JSON.stringify([card.type, subtitle]) : card.type;
		const ordinal = occurrences.get(base) ?? 0;
		occurrences.set(base, ordinal + 1);
		const key = ordinal ? `${base}:${ordinal + 1}` : base;
		return { card, key, label: subtitle ? `${label} · ${subtitle}` : label };
	});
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
