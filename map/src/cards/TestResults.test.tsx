// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vite-plus/test";
import { CardType } from "@/graphql/schema.generated";
import { getTestOutcomeScale, TestResults } from "./TestResults";

afterEach(cleanup);

const verification = { name: "Browser journeys", connection: "Orders API", result: null };
const commitSha = "a".repeat(40);
const observation = {
	commitSha,
	observedAt: "2026-11-29T15:00:00Z",
	reportUrl: "https://example.test/runs/123",
	passing: 1,
	failing: 1,
	errors: 0,
	skipped: 0,
	cases: [
		{ name: "Browse products", suite: "Catalog", durationSeconds: 0.03, status: "passed" },
		{ name: "Submit order", suite: "Checkout", durationSeconds: 1.15, status: "failed" },
	],
};

it.each([
	[100, 10, 10],
	[101, 100, 10],
	[1_001, 1_000, 10],
	[10_001, 10_000, 10],
	[120_001, 10_000, 13],
])(
	"scales the shared axis for a largest current report of %s tests",
	(total, testsPerBlock, axisBlocks) => {
		const report = {
			__typename: "HealthCard" as const,
			type: CardType.Health,
			checks: [],
			missingCollectors: [],
			performance: null,
		};
		expect(
			getTestOutcomeScale(
				[
					{ ...report, verification: { ...verification, result: observation } },
					{
						...report,
						verification: {
							...verification,
							result: { ...observation, passing: total - 1 },
						},
					},
					{
						...report,
						verification: {
							...verification,
							result: { ...observation, passing: 1_000_000, commitSha: "b".repeat(40) },
						},
					},
				],
				commitSha,
			),
		).toEqual({ testsPerBlock, axisBlocks });
	},
);

it.each([null, "b".repeat(40), commitSha.slice(0, 7)])(
	"hides the report when the selected SHA is %s",
	(diagramCommitSha) => {
		render(
			<TestResults
				verification={{ ...verification, result: observation }}
				diagramCommitSha={diagramCommitSha}
				onShowConnection={vi.fn()}
			/>,
		);
		expect(screen.getByRole("status").textContent).toBe("No results for this commit.");
		expect(screen.queryByRole("link")).toBeNull();
		expect(screen.queryByRole("button")).toBeNull();
		expect(screen.queryByText("Slowest tests")).toBeNull();
	},
);

it("uses the suite label and shows measured durations, failures, and the failing connection", () => {
	const onShowConnection = vi.fn();
	render(
		<TestResults
			verification={{ ...verification, result: observation }}
			diagramCommitSha={commitSha.toUpperCase()}
			onShowConnection={onShowConnection}
		/>,
	);
	expect(screen.getByRole("heading", { name: verification.name })).toBeDefined();
	expect(screen.getByRole("status").textContent).toBe("Failed");
	const bars = within(screen.getByRole("figure")).getAllByRole("listitem");
	expect(bars[0].textContent).toContain("Submit order1.15 s");
	expect(bars[1].textContent).toContain("Browse products30 ms");
	expect(screen.getByText("Checkout · Submit order")).toBeDefined();
	expect(screen.getByRole("link", { name: "Open run" }).getAttribute("href")).toBe(
		observation.reportUrl,
	);
	fireEvent.click(screen.getByRole("button", { name: "Show failing connection" }));
	expect(onShowConnection).toHaveBeenCalledOnce();
});

it.each([
	[0, "No tests executed"],
	[2, "Passed"],
])(
	"distinguishes a collected report with %s passing tests from a missing report",
	(passing, expected) => {
		render(
			<TestResults
				verification={{
					...verification,
					result: { ...observation, passing, failing: 0, cases: [] },
				}}
				diagramCommitSha={commitSha}
			/>,
		);
		expect(screen.getByRole("status").textContent).toBe(expected);
		expect(screen.queryByRole("figure")).toBeNull();
	},
);
