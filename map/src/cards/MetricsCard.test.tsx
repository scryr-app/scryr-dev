// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vite-plus/test";
import { MetricStatus } from "@/graphql/schema.generated";
import type { MetricsCardData } from "./cardTypes";
import { MetricsCard } from "./MetricsCard";

const collectedAt = new Date("2026-12-05T14:00:00Z");
const end = collectedAt.getTime() / 1000;
const report: MetricsCardData["reports"][number] = {
	name: "northwind",
	environment: "local",
	windowSeconds: 60,
	stepSeconds: 5,
	observation: {
		observedAt: collectedAt.toISOString(),
		runId: "sample-window",
		windowStart: end - 60,
		windowEnd: end,
		series: [
			{
				name: "HTTP errors",
				unit: "%",
				upperLimit: 0,
				status: MetricStatus.Available,
				points: [
					{ timestamp: end - 20, value: 6 },
					{ timestamp: end - 15, value: 1 },
					{ timestamp: end - 10, value: null },
					{ timestamp: end - 5, value: 2 },
					{ timestamp: end, value: 0 },
				],
			},
			{
				name: "Throughput",
				unit: "requests/s",
				upperLimit: null,
				status: MetricStatus.Missing,
				points: [],
			},
			{
				name: "Latency",
				unit: "ms",
				upperLimit: 300,
				status: MetricStatus.Failed,
				points: [],
			},
		],
	},
};

afterEach(() => {
	cleanup();
	vi.useRealTimers();
});

it("keeps zero distinct from missing or failed data and leaves gaps in the trend", () => {
	vi.setSystemTime(collectedAt);
	render(<MetricsCard reports={[report]} performance={null} />);
	expect(screen.getByText("0%", { exact: true })).toBeDefined();
	expect(screen.getByText("Within limit · ≤ 0%")).toBeDefined();
	expect(screen.getByText("No samples")).toBeDefined();
	expect(screen.getByText("Collection failed")).toBeDefined();
	const trend = screen.getByRole("img", { name: "HTTP errors trend over the displayed window" });
	expect(trend.querySelectorAll("polyline")).toHaveLength(2);
});

it("distinguishes an expired window from a collector that has never run", () => {
	vi.setSystemTime(new Date(collectedAt.getTime() + 61_000));
	render(
		<MetricsCard
			reports={[
				report,
				{ ...report, name: "northwind-staging", environment: "staging", observation: null },
			]}
			performance={null}
		/>,
	);
	const expired = screen.getByRole("region", { name: "northwind, local" });
	expect(within(expired).getByText("Stale ·")).toBeDefined();
	const uncollected = screen.getByRole("region", { name: "northwind-staging, staging" });
	expect(within(uncollected).getByText("No metrics collected yet.")).toBeDefined();
});
