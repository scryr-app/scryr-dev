// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vite-plus/test";
import { SecuritySeverity } from "@/graphql/schema.generated";
import { VulnerabilitiesCard } from "./VulnerabilitiesCard";

afterEach(cleanup);

const observation = {
	rawReportId: null,
	commitSha: "a".repeat(40),
	observedAt: "2026-11-29T15:00:00Z",
	reportUrl: "https://example.test/runs/123",
	target: "example/service:v1",
	imageDigest: `sha256:${"a".repeat(64)}`,
	findings: [
		{
			id: "CVE-2026-1000",
			target: "package-lock.json",
			packageName: "example-low",
			installedVersion: "1.0.0",
			fixedVersion: null,
			affectedVersions: null,
			message: null,
			severity: SecuritySeverity.Low,
		},
		{
			id: "CVE-2026-1001",
			target: "Cargo.lock",
			packageName: "example-critical",
			installedVersion: "1.0.0",
			fixedVersion: "1.1.0",
			affectedVersions: null,
			message: null,
			severity: SecuritySeverity.Critical,
		},
	],
};

it("distinguishes a missing report from a scan without findings", () => {
	const { rerender } = render(
		<VulnerabilitiesCard reports={[{ name: "dependency-scan", source: "trivy", result: null }]} />,
	);
	expect(screen.getByRole("status").textContent).toBe("No scan collected");
	rerender(
		<VulnerabilitiesCard
			reports={[
				{ name: "dependency-scan", source: "trivy", result: { ...observation, findings: [] } },
			]}
			diagramCommitSha={observation.commitSha}
		/>,
	);
	expect(screen.getByRole("status").textContent).toBe("No vulnerabilities reported");
	expect(screen.getByText(observation.target)).toBeDefined();
	expect(screen.getByText(observation.imageDigest)).toBeDefined();
});

it("shows the scanned revision and prioritizes higher severity findings", async () => {
	render(
		<VulnerabilitiesCard
			reports={[{ name: "dependency-scan", source: "trivy", result: observation }]}
		/>,
	);
	expect(screen.queryByText("Vulnerabilities reported")).toBeNull();
	expect(screen.getByText(observation.commitSha)).toBeDefined();
	expect(screen.getByText("Diagram commit unavailable.")).toBeDefined();
	const disclosure = screen.getByText("Individual findings (2)");
	expect(disclosure.closest("details")?.open).toBe(false);
	fireEvent.click(disclosure);
	const findings = within(screen.getByRole("table", { name: "Vulnerabilities" }));
	const rows = findings.getAllByRole("row").slice(1);
	expect(rows).toHaveLength(2);
	expect(rows[0].textContent).toContain("CVE-2026-1001");
	const writeText = vi.fn().mockResolvedValue(undefined);
	Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
	for (const [index, finding] of [...observation.findings].reverse().entries()) {
		for (const value of [
			finding.id,
			finding.severity.toLowerCase(),
			finding.packageName,
			finding.target,
			finding.installedVersion,
		]) {
			fireEvent.click(within(rows[index]).getByRole("button", { name: `Copy ${value}` }));
			await within(rows[index]).findByRole("button", { name: `Copied ${value}` });
			expect(writeText).toHaveBeenLastCalledWith(value);
		}
	}
	expect(screen.getByText("1.1.0")).toBeDefined();
	expect(screen.getByRole("link", { name: "Open scan run" }).getAttribute("href")).toBe(
		observation.reportUrl,
	);
});

it("withholds findings for a different commit while preserving the evidence link", () => {
	render(
		<VulnerabilitiesCard
			reports={[{ name: "dependency-scan", source: "trivy", result: observation }]}
			diagramCommitSha={"b".repeat(40)}
		/>,
	);
	expect(screen.getByRole("status").textContent).toBe("No scan for this commit");
	expect(screen.queryByRole("table", { name: "Vulnerabilities" })).toBeNull();
	expect(screen.getByRole("link", { name: "Open scan run" })).toBeDefined();
});

it("groups scanner and repository alerts in one card without assigning alerts a commit", () => {
	render(
		<VulnerabilitiesCard
			reports={[
				{ name: "image", source: "trivy", result: observation },
				{ name: "repo", source: "github-dependabot", result: { ...observation, commitSha: null } },
			]}
			diagramCommitSha={"b".repeat(40)}
		/>,
	);
	const card = screen.getByRole("article", { name: "Vulnerabilities" });
	const scan = within(card).getByRole("region", { name: "image" });
	const github = within(card).getByRole("region", { name: "repo" });
	expect(within(scan).getByRole("status").textContent).toBe("No scan for this commit");
	expect(screen.getByText("2 findings across 1 report")).toBeDefined();
	expect(within(github).queryByText("Scanned commit")).toBeNull();
});

it("combines current scans in one severity summary above the provider details", () => {
	render(
		<VulnerabilitiesCard
			reports={["image", "lockfile"].map((name) => ({
				name,
				source: "trivy",
				result: {
					...observation,
					findings: observation.findings.map((finding) =>
						name === "image" ? { ...finding, target: "Cargo.lock" } : finding,
					),
				},
			}))}
		/>,
	);
	expect(screen.getByText("4 findings across 2 reports")).toBeDefined();
	const summary = screen.getByRole("table", { name: "Findings by target and severity" });
	const row = within(summary).getByRole("row", { name: /Cargo.lock/ });
	const target = within(row).getByRole("button", { name: "Cargo.lock" });
	fireEvent.pointerEnter(target);
	expect(screen.getByRole("tooltip").textContent).toBe("image · 2 findingslockfile · 1 finding");
	fireEvent.pointerLeave(target);
	expect(screen.queryByRole("tooltip")).toBeNull();
	const critical = within(row).getByRole("button", { name: "Cargo.lock, critical, 2" });
	fireEvent.focus(critical);
	expect(screen.getByRole("tooltip").textContent).toBe("image · 1 findinglockfile · 1 finding");
	fireEvent.keyDown(critical, { key: "Escape" });
	expect(screen.queryByRole("tooltip")).toBeNull();
	expect(screen.getAllByText("Report name")).toHaveLength(2);
});
