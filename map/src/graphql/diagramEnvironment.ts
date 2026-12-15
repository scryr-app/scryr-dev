import type { DiagramOption } from "./diagramNavigation";

const environments = ["local", "dev", "staging", "qa", "prod"] as const;
export type DiagramEnvironment = (typeof environments)[number];

export const environmentLabels: Record<DiagramEnvironment, string> = {
	local: "Local",
	dev: "Dev",
	staging: "Staging",
	qa: "QA",
	prod: "Prod",
};

export function diagramEnvironment(identifier: string | null): DiagramEnvironment | undefined {
	return environments.find((environment) => identifier?.endsWith(`@${environment}`));
}

export function diagramFamily(identifier: string | null) {
	const environment = diagramEnvironment(identifier);
	return identifier && environment ? identifier.slice(0, -(environment.length + 1)) : undefined;
}
/** Match siblings by their declared diagram binding within the current organization. */
export function environmentComparison(active: DiagramOption | undefined, maps: DiagramOption[]) {
	if (!active?.scryIdentifier) return undefined;
	const configuredEnvironment = diagramEnvironment(active.scryIdentifier);
	const family = diagramFamily(active.scryIdentifier) ?? active.scryIdentifier;
	const sameOrganization = maps.filter((map) => map.clerkOrgId === active.clerkOrgId);
	const variants = new Map<DiagramEnvironment, DiagramOption>();
	for (const map of sameOrganization) {
		const environment = diagramEnvironment(map.scryIdentifier);
		if (environment && diagramFamily(map.scryIdentifier) === family) variants.set(environment, map);
	}
	const legacy = sameOrganization.find((map) => map.scryIdentifier === family);
	if (!configuredEnvironment && (variants.size === 0 || variants.has("dev"))) return undefined;
	if (legacy && !variants.has("dev")) variants.set("dev", legacy);
	const environment = configuredEnvironment ?? "dev";
	variants.delete(environment);
	return {
		environment,
		options: environments.flatMap((variant) => {
			const map = variants.get(variant);
			return map ? [{ environment: variant, map }] : [];
		}),
	};
}
