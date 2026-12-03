// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vite-plus/test";
import { PerformanceResults } from "./PerformanceResults";

afterEach(cleanup);

const observation = {
	commitSha: "a".repeat(40),
	observedAt: "2026-11-29T15:00:00Z",
	reportUrl: "https://example.test/runs/123",
	requestsPerSecond: 20,
	p95Ms: 680,
	p95LimitMs: 400,
	errorRate: 0.002,
	errorRateLimit: 0.01,
};
const performance = {
	name: "checkout-performance",
	scenario: "Checkout",
	environment: "staging",
	result: observation,
};

it("shows the failed threshold alongside the measured load and report", () => {
	render(<PerformanceResults performance={performance} diagramCommitSha={observation.commitSha} />);
	expect(screen.getByRole("status").textContent).toBe("Failed");
	expect(screen.getByText("Checkout")).toBeDefined();
	expect(screen.getByText("20 requests/sec")).toBeDefined();
	expect(screen.getByText("680 ms")).toBeDefined();
	expect(screen.getByText("(< 400 ms required)")).toBeDefined();
	expect(screen.getByText("0.2%")).toBeDefined();
	expect(screen.getByText("(< 1% required)")).toBeDefined();
	expect(screen.getByText(observation.commitSha)).toBeDefined();
	expect(screen.getByText(observation.observedAt).getAttribute("datetime")).toBe(
		observation.observedAt,
	);
	expect(screen.getByRole("link", { name: "Open report" }).getAttribute("href")).toBe(
		observation.reportUrl,
	);
});

it.each([
	[399, 0.002, "Passed"],
	[400, 0.002, "Failed"],
	[399, 0.01, "Failed"],
])("reports %s ms and error rate %s as %s", (p95Ms, errorRate, expected) => {
	render(
		<PerformanceResults
			performance={{ ...performance, result: { ...observation, p95Ms, errorRate } }}
			diagramCommitSha={observation.commitSha.toUpperCase()}
		/>,
	);
	expect(screen.getByRole("status").textContent).toBe(expected);
});

it("distinguishes missing and stale results", () => {
	const { rerender } = render(
		<PerformanceResults performance={{ ...performance, result: null }} />,
	);
	expect(screen.getByRole("status").textContent).toBe("No run collected");
	expect(screen.getByText("scryr collect checkout-performance")).toBeDefined();

	rerender(<PerformanceResults performance={performance} diagramCommitSha={"b".repeat(40)} />);
	expect(screen.getByRole("status").textContent).toBe("No run for this commit");
	expect(screen.queryByText("p95 latency")).toBeNull();
	expect(screen.getByText(observation.commitSha)).toBeDefined();
	expect(screen.getByRole("link", { name: "Open report" })).toBeDefined();

	rerender(<PerformanceResults performance={performance} />);
	expect(screen.getByRole("status").textContent).toBe("Failed");
	expect(screen.getByText("Diagram commit unavailable.")).toBeDefined();
});
