// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it } from "vite-plus/test";
import { CardType, HealthCategory, HealthCheckStatus } from "@/graphql/schema.generated";
import { CardContentFocusedContext } from "./CardTitle";
import { HealthCard } from "./HealthCard";
import { SettingCard } from "./SettingCard";

afterEach(cleanup);

const emptyHealth = {
	__typename: "HealthCard" as const,
	type: CardType.Health,
	verification: null,
	performance: null,
	checks: [],
	missingCollectors: [],
};

it("shows a missing health state and hides stale evidence by collector", () => {
	const { rerender } = render(
		<CardContentFocusedContext.Provider value>
			<HealthCard health={[emptyHealth]} />
		</CardContentFocusedContext.Provider>,
	);
	expect(screen.getByRole("status").textContent).toContain("No test evidence");

	const commit = "a".repeat(40);
	const card = (
		<HealthCard
			diagramCommitSha={commit}
			health={[
				{
					...emptyHealth,
					missingCollectors: ["tests"],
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
								{
									name: "ty",
									category: HealthCategory.TypeCheck,
									status: HealthCheckStatus.Failed,
								},
							],
						},
					],
				},
			]}
		/>
	);
	rerender(
		<CardContentFocusedContext.Provider value={false}>{card}</CardContentFocusedContext.Provider>,
	);
	expect(screen.queryByRole("region", { name: "lint" })).toBeNull();

	rerender(<CardContentFocusedContext.Provider value>{card}</CardContentFocusedContext.Provider>);
	expect(screen.getByRole("region", { name: "lint" }).textContent).toContain("Passed");
	const stale = within(screen.getByRole("region", { name: "types" }));
	expect(stale.getByRole("status").textContent).toContain("No results for this commit");
	expect(stale.queryByRole("listitem")).toBeNull();
	const missing = within(screen.getByRole("region", { name: "tests" }));
	expect(missing.getByRole("status").textContent).toBe("No results for this commit.");
});

it("charts current JUnit reports and marks missing or stale reports", () => {
	const commit = "a".repeat(40);
	const result = {
		commitSha: commit,
		observedAt: "2026-12-01T09:00:00Z",
		reportUrl: null,
		passing: 3,
		failing: 1,
		errors: 0,
		skipped: 0,
		cases: [],
	};
	render(
		<HealthCard
			diagramCommitSha={commit}
			health={[
				{
					...emptyHealth,
					verification: { name: "Unit tests", connection: null, result },
				},
				{
					...emptyHealth,
					verification: {
						name: "Integration tests",
						connection: null,
						result: { ...result, passing: 5, failing: 0, errors: 2, skipped: 3 },
					},
				},
				{
					...emptyHealth,
					verification: {
						name: "Previous tests",
						connection: null,
						result: { ...result, commitSha: "b".repeat(40), passing: 100 },
					},
				},
				{
					...emptyHealth,
					verification: { name: "Browser journeys", connection: null, result: null },
				},
			]}
		/>,
	);
	const totals = within(screen.getByLabelText("Total test outcomes"));
	expect(totals.getByText("Total Passed").nextElementSibling?.textContent).toBe("8");
	expect(totals.getByText("Total Failed").nextElementSibling?.textContent).toBe("1");
	expect(screen.getByText("2 errors · 3 skipped")).toBeDefined();
	const chart = within(screen.getByRole("figure", { name: "JUnit Test Summaries" }));
	for (const name of ["Unit tests", "Integration tests", "Previous tests", "Browser journeys"]) {
		expect(chart.getByText(`${name} JUnit`)).toBeDefined();
	}
	expect(chart.getByText("3 passed · 1 failed")).toBeDefined();
	expect(chart.getByText("5 passed · 0 failed")).toBeDefined();
	expect(chart.getAllByLabelText("3 passed, 1 failed, 0 errors, 0 skipped")).toHaveLength(1);
	expect(chart.getAllByText("No results for this commit.")).toHaveLength(2);
});

it("shows layered values and only names in the Secrets section", () => {
	render(
		<SettingCard
			settings={{
				variables: [
					{
						name: "PORT",
						environment: "staging",
						sources: [
							{
								layer: "Docker",
								sourceName: "PORT",
								value: "8080",
								observedAt: "2026-12-01T09:00:00Z",
							},
							{
								layer: "Helm",
								sourceName: "HTTP_PORT",
								value: "9090",
								observedAt: "2026-12-01T09:00:00Z",
							},
							{
								layer: "Dockerfile",
								sourceName: "PORT",
								value: "",
								observedAt: "2026-12-01T09:00:00Z",
							},
						],
					},
				],
				secretNames: ["API_TOKEN"],
				uncollectedLayers: ["Kubernetes"],
			}}
		/>,
	);
	const variables = within(screen.getByRole("region", { name: "Env Vars" }));
	expect(variables.getByText("PORT")).toBeDefined();
	const sources = within(variables.getByRole("list", { name: "Sources setting PORT in staging" }));
	expect(sources.getAllByRole("listitem").map((source) => source.textContent)).toEqual([
		"Docker8080",
		"HelmHTTP_PORT9090",
		"DockerfileEmpty string",
	]);
	expect(variables.getByText(/Awaiting collection from Kubernetes/)).toBeDefined();
	const secrets = within(screen.getByRole("region", { name: "Secrets" }));
	expect(secrets.getByRole("listitem").textContent).toBe("API_TOKEN");
});

it.each([false, true])(
	"hides the single-reporter summary with focused=%s while retaining its results",
	(focused) => {
		render(
			<CardContentFocusedContext.Provider value={focused}>
				<HealthCard
					health={[
						{
							...emptyHealth,
							verification: { name: "Unit tests", connection: null, result: null },
						},
					]}
				/>
			</CardContentFocusedContext.Provider>,
		);
		expect(screen.queryByRole("figure", { name: "JUnit Test Summaries" })).toBeNull();
		expect(screen.getByRole("heading", { name: "Unit tests JUnit" })).toBeDefined();
	},
);
