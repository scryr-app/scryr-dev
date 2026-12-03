// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it } from "vite-plus/test";
import { SecuritySeverity } from "@/graphql/schema.generated";
import { VulnerabilitiesCard } from "./VulnerabilitiesCard";

afterEach(cleanup);

const observation = {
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
			severity: SecuritySeverity.Low,
		},
		{
			id: "CVE-2026-1001",
			target: "Cargo.lock",
			packageName: "example-critical",
			installedVersion: "1.0.0",
			fixedVersion: "1.1.0",
			severity: SecuritySeverity.Critical,
		},
	],
};

it("distinguishes a missing report from a scan without findings", () => {
	const { rerender } = render(
		<VulnerabilitiesCard security={{ name: "dependency-scan", result: null }} />,
	);
	expect(screen.getByRole("status").textContent).toBe("No scan collected");
	rerender(
		<VulnerabilitiesCard
			security={{ name: "dependency-scan", result: { ...observation, findings: [] } }}
			diagramCommitSha={observation.commitSha}
		/>,
	);
	expect(screen.getByRole("status").textContent).toBe("No vulnerabilities reported");
	expect(screen.getByText(observation.target)).toBeDefined();
	expect(screen.getByText(observation.imageDigest)).toBeDefined();
});

it("shows the scanned revision and prioritizes higher severity findings", () => {
	render(
		<VulnerabilitiesCard
			security={{ name: "dependency-scan", result: observation }}
			owner="Scryr"
		/>,
	);
	expect(screen.getByRole("status").textContent).toBe("Vulnerabilities reported");
	expect(screen.getByText(observation.commitSha)).toBeDefined();
	expect(screen.getByText("Diagram commit unavailable.")).toBeDefined();
	expect(screen.getByText("Scryr")).toBeDefined();
	const findings = within(screen.getByRole("list", { name: "Vulnerabilities" }));
	expect(findings.getAllByRole("listitem")[0].textContent).toContain("CVE-2026-1001");
	expect(screen.getByText("1.1.0")).toBeDefined();
	expect(screen.getByRole("link", { name: "Open scan run" }).getAttribute("href")).toBe(
		observation.reportUrl,
	);
});

it("withholds findings for a different commit while preserving the evidence link", () => {
	render(
		<VulnerabilitiesCard
			security={{ name: "dependency-scan", result: observation }}
			diagramCommitSha={"b".repeat(40)}
		/>,
	);
	expect(screen.getByRole("status").textContent).toBe("No scan for this commit");
	expect(screen.queryByRole("list", { name: "Vulnerabilities" })).toBeNull();
	expect(screen.getByRole("link", { name: "Open scan run" })).toBeDefined();
});
