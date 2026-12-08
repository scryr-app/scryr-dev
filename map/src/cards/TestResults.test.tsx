// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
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
		{
			name: "Browse products",
			suite: "Catalog",
			sourcePath: null,
			output: null,
			durationSeconds: 0.03,
			status: "passed",
		},
		{
			name: "Submit order",
			suite: "Checkout",
			sourcePath: "web/e2e/storefront.spec.ts",
			output: null,
			durationSeconds: 1.15,
			status: "failed",
		},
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

it("uses the suite label and shows failures and the failing connection", () => {
	const onShowConnection = vi.fn();
	render(
		<TestResults
			verification={{ ...verification, result: observation }}
			diagramCommitSha={commitSha.toUpperCase()}
			onShowConnection={onShowConnection}
		/>,
	);
	expect(screen.getByRole("heading", { name: `${verification.name} JUnit` })).toBeDefined();
	expect(screen.getByRole("status").textContent).toBe("Failed");
	expect(screen.queryByText("Slowest tests")).toBeNull();
	const disclosure = screen.getAllByText("Submit order")[0].closest("summary");
	const details = disclosure?.closest("details");
	expect(disclosure?.querySelector('[aria-hidden="true"]')?.textContent).toBe("+−");
	expect(details?.open).toBe(false);
	if (!disclosure) throw new Error("Missing native test disclosure");
	fireEvent.click(disclosure);
	expect(details?.open).toBe(true);
	fireEvent.click(disclosure);
	expect(details?.open).toBe(false);
	expect(screen.queryByRole("link", { name: "Open run" })).toBeNull();
	expect(screen.getAllByText("web/e2e/storefront.spec.ts")).not.toHaveLength(0);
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

it("copies a test path without opening its file section", async () => {
	const writeText = vi.fn().mockResolvedValue(undefined);
	Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
	render(
		<TestResults
			verification={{ ...verification, result: observation }}
			diagramCommitSha={commitSha}
		/>,
	);
	const copy = screen.getByRole("button", { name: "Copy Catalog" });
	fireEvent.click(copy);
	await waitFor(() => expect(screen.getByRole("button", { name: "Copied Catalog" })).toBeDefined());
	expect(writeText).toHaveBeenCalledWith("Catalog");
	expect(copy.closest("details")?.open).toBe(false);
});

it("counts file segments in tens and moves the count with the pointer", () => {
	const cases = Array.from({ length: 25 }, (_, index) => ({
		name: `test ${index}`,
		suite: "tests/catalog.ts",
		sourcePath: null,
		status: "passed",
		durationSeconds: null,
		output: null,
	}));
	render(
		<TestResults
			verification={{ ...verification, result: { ...observation, passing: 25, failing: 0, cases } }}
			diagramCommitSha={commitSha}
		/>,
	);
	const bar = screen.getByRole("img", { name: "tests/catalog.ts: 25 tests, 10 tests per block" });
	Object.defineProperty(bar, "clientWidth", { value: 250 });
	const move = (x: number) => {
		const event = new Event("pointermove", { bubbles: true });
		Object.defineProperties(event, { offsetX: { value: x }, offsetY: { value: 2 } });
		fireEvent(bar, event);
	};
	move(50);
	expect(screen.getByRole("tooltip").textContent).toBe("10");
	expect(screen.getByRole("tooltip").style.left).toBe("50px");
	move(150);
	expect(screen.getByRole("tooltip").textContent).toBe("20");
	expect(screen.getByRole("tooltip").style.left).toBe("150px");
	move(240);
	expect(screen.getByRole("tooltip").textContent).toBe("25");
	fireEvent.pointerLeave(bar);
	expect(screen.queryByRole("tooltip")).toBeNull();
});

it("orders test details by failure, error, pass, and skip", () => {
	const statuses = ["passed", "skipped", "error", "failed", "failed"];
	const cases = statuses.map((status, index) => ({
		...observation.cases[0],
		name: `${status} case ${index}`,
		status,
	}));
	render(
		<TestResults
			verification={{
				...verification,
				result: { ...observation, cases, failing: 2, errors: 1, skipped: 1 },
			}}
			diagramCommitSha={commitSha}
		/>,
	);
	const names = (list: Element | null | undefined) =>
		Array.from(
			list?.querySelectorAll("summary") ?? [],
			(summary) => summary.querySelector(":scope > span:last-of-type")?.textContent,
		);
	expect(names(screen.getByText("Needs attention").nextElementSibling)).toEqual([
		"failed case 3",
		"failed case 4",
		"error case 2",
	]);
	const suite = screen.getAllByText("Catalog").at(-1)?.closest("details");
	expect(names(suite?.querySelector("ul"))).toEqual([
		"failed case 3",
		"failed case 4",
		"error case 2",
		"passed case 0",
		"skipped case 1",
	]);
});

it("copies an individual subtest name", async () => {
	const writeText = vi.fn().mockResolvedValue(undefined);
	Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
	render(
		<TestResults
			verification={{ ...verification, result: observation }}
			diagramCommitSha={commitSha}
		/>,
	);
	fireEvent.click(screen.getByText("Catalog"));
	fireEvent.click(screen.getByRole("button", { name: "Copy Browse products" }));
	await waitFor(() => expect(writeText).toHaveBeenCalledWith("Browse products"));
});

it("uses the shared summary scale for individual report blocks and hover counts", () => {
	render(
		<TestResults
			verification={{ ...verification, result: { ...observation, passing: 249, failing: 1 } }}
			diagramCommitSha={commitSha}
			scale={{ testsPerBlock: 100, axisBlocks: 10 }}
		/>,
	);
	expect(screen.queryByText(/1 block =/)).toBeNull();
	const bar = screen.getByRole("img", { name: "250 tests, 100 tests per block" });
	Object.defineProperty(bar, "clientWidth", { value: 250 });
	for (const [x, count] of [
		[50, "100"],
		[150, "200"],
		[240, "250"],
	] as const) {
		const event = new Event("pointermove", { bubbles: true });
		Object.defineProperties(event, { offsetX: { value: x }, offsetY: { value: 2 } });
		fireEvent(bar, event);
		expect(screen.getByRole("tooltip").textContent).toBe(count);
	}
});

it("copies the Needs attention file path", async () => {
	const writeText = vi.fn().mockResolvedValue(undefined);
	Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
	render(
		<TestResults
			verification={{ ...verification, result: observation }}
			diagramCommitSha={commitSha}
		/>,
	);
	fireEvent.click(screen.getAllByRole("button", { name: "Copy web/e2e/storefront.spec.ts" })[0]);
	await waitFor(() => expect(writeText).toHaveBeenCalledWith("web/e2e/storefront.spec.ts"));
});

it("expands individual tests and attention entries to show recorded result excerpts", () => {
	const output = "Expected status 200\nReceived status 500\nat tests/orders.ts:42";
	render(
		<TestResults
			verification={{
				...verification,
				result: { ...observation, cases: [{ ...observation.cases[1], output }] },
			}}
			diagramCommitSha={commitSha}
		/>,
	);
	const names = screen.getAllByText("Submit order");
	const attention = names[0].closest("details")!;
	expect(attention.open).toBe(false);
	fireEvent.click(names[0]);
	expect(attention.open).toBe(true);
	expect(attention.textContent).toContain(output);
	expect(attention.textContent).toContain("Duration: 1.15 s");
	const individual = names[1].closest("details")!;
	fireEvent.click(names[1]);
	expect(individual.open).toBe(true);
	expect(individual.textContent).toContain(output);
});

it("explains missing output for older reports without inventing result text", () => {
	render(
		<TestResults
			verification={{ ...verification, result: observation }}
			diagramCommitSha={commitSha}
		/>,
	);
	const name = screen.getByText("Browse products");
	fireEvent.click(name);
	const details = name.closest("details")!;
	expect(details.open).toBe(true);
	expect(details.textContent).toContain("No result output was recorded for this test.");
	expect(details.textContent).toContain("Duration: 0.03 s");
});

it("shows the runner's skip reason when a skipped test is expanded", () => {
	const reason = "Requires a PostgreSQL service\nDATABASE_URL is not configured";
	render(
		<TestResults
			verification={{
				...verification,
				result: {
					...observation,
					passing: 0,
					failing: 0,
					skipped: 1,
					cases: [{ ...observation.cases[0], status: "skipped", output: reason }],
				},
			}}
			diagramCommitSha={commitSha}
		/>,
	);
	fireEvent.click(screen.getByText("Browse products"));
	expect(screen.getByLabelText("Skip reason").textContent).toBe(reason);
});

it("copies the result excerpt with its line breaks", async () => {
	const writeText = vi.fn().mockResolvedValue(undefined);
	Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
	const output = "Expected 200\nReceived 500";
	render(
		<TestResults
			verification={{
				...verification,
				result: { ...observation, cases: [{ ...observation.cases[1], output }] },
			}}
			diagramCommitSha={commitSha}
		/>,
	);
	fireEvent.click(screen.getAllByText("Submit order")[0]);
	fireEvent.click(screen.getAllByRole("button", { name: "Copy result output" })[0]);
	await waitFor(() => expect(writeText).toHaveBeenCalledWith(output));
	expect(screen.getByRole("button", { name: "Copied result output" })).toBeDefined();
});
