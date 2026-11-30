// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vite-plus/test";
import { VerificationCard } from "./VerificationCard";

afterEach(cleanup);

const verification = {
	name: "billing-contracts",
	connection: "Checkout API",
	result: null,
};

const observation = {
	commitSha: "a".repeat(40),
	observedAt: "2026-11-29T15:00:00Z",
	reportUrl: "https://example.test/runs/123",
	passing: 12,
	failing: 0,
	errors: 0,
	skipped: 1,
};

it("reports missing evidence without a failure action", () => {
	render(<VerificationCard verification={verification} onShowConnection={vi.fn()} />);
	expect(screen.getByRole("status").textContent).toBe("Missing");
	expect(screen.queryByRole("button", { name: "Show failing connection" })).toBeNull();
});

it("attributes failing checks to the tested commit and lets reviewers reveal their connection", () => {
	const showConnection = vi.fn();
	render(
		<VerificationCard
			verification={{ ...verification, result: { ...observation, errors: 1 } }}
			onShowConnection={showConnection}
		/>,
	);
	expect(screen.getByRole("status").textContent).toBe("Failed");
	expect(screen.getByText(observation.commitSha)).toBeDefined();
	expect(screen.getByText("Commit match unknown")).toBeDefined();
	expect(screen.getByRole("link", { name: "Open run" }).getAttribute("href")).toBe(
		observation.reportUrl,
	);
	fireEvent.click(screen.getByRole("button", { name: "Show failing connection" }));
	expect(showConnection).toHaveBeenCalledOnce();
});

it("keeps a passing result for another commit distinct from the diagram revision", () => {
	render(
		<VerificationCard
			verification={{ ...verification, result: observation }}
			diagramCommitSha={"b".repeat(40)}
		/>,
	);
	expect(screen.getByRole("status").textContent).toBe("Passed");
	expect(screen.getByText("Different commit from diagram")).toBeDefined();
});

it.each([
	[observation, "Passed"],
	[{ ...observation, passing: 0 }, "No tests executed"],
] as const)("describes a healthy report as %s without a failure action", (result, expected) => {
	render(
		<VerificationCard verification={{ ...verification, result }} onShowConnection={vi.fn()} />,
	);
	expect(screen.getByRole("status").textContent).toBe(expected);
	expect(screen.queryByRole("button", { name: "Show failing connection" })).toBeNull();
});
