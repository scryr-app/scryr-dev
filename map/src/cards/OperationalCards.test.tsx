// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it } from "vite-plus/test";
import {
	CardType,
	HealthCategory,
	HealthCheckStatus,
	SecretStatus,
} from "@/graphql/schema.generated";
import { HealthCard } from "./HealthCard";
import { SecretsCard } from "./SecretsCard";

afterEach(cleanup);

it("shows a missing health state and identifies stale evidence by collection", () => {
	const health = {
		__typename: "HealthCard" as const,
		type: CardType.Health,
		verification: null,
		performance: null,
		checks: [],
		missingCollections: [],
	};
	const { rerender } = render(<HealthCard health={health} />);
	expect(screen.getByRole("status").textContent).toContain("No health evidence");

	const commit = "a".repeat(40);
	rerender(
		<HealthCard
			diagramCommitSha={commit}
			health={{
				...health,
				missingCollections: ["tests"],
				checks: [
					{
						name: "lint",
						commitSha: commit,
						observedAt: "2026-12-01T09:00:00Z",
						checks: [
							{ name: "ruff", category: HealthCategory.Lint, status: HealthCheckStatus.Passed },
						],
					},
					{
						name: "types",
						commitSha: "b".repeat(40),
						observedAt: "2026-12-01T08:00:00Z",
						checks: [
							{ name: "ty", category: HealthCategory.TypeCheck, status: HealthCheckStatus.Failed },
						],
					},
				],
			}}
		/>,
	);
	expect(screen.getByRole("region", { name: "lint" }).textContent).toContain("Passed");
	const stale = within(screen.getByRole("region", { name: "types" }));
	expect(stale.getByRole("status").textContent).toContain("No checks for this commit");
	expect(stale.getByRole("listitem").textContent).toContain("ty");
	const missing = within(screen.getByRole("region", { name: "tests" }));
	expect(missing.getByRole("status").textContent).toBe("No report collected.");
});

it("shows required secret availability by environment and distinguishes uncollected evidence", () => {
	render(
		<SecretsCard
			requirements={[
				{
					name: "API_TOKEN",
					environment: "staging",
					status: SecretStatus.Available,
					observedAt: "2026-12-01T09:00:00Z",
				},
				{
					name: "API_TOKEN",
					environment: "production",
					status: SecretStatus.Unknown,
					observedAt: null,
				},
			]}
		/>,
	);
	const entries = within(screen.getByRole("region", { name: "Required secrets" })).getAllByRole(
		"listitem",
	);
	expect(entries[0].textContent).toContain("staging · Available");
	expect(entries[1].textContent).toContain("production · Unknown");
	expect(entries[1].textContent).toContain("No observation collected");
});
