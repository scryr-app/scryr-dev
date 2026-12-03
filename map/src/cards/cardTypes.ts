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

export function getBlockVerification(block: Block | undefined) {
	return block?.cards.find((card) => card.__typename === "HealthCard")?.verification;
}
