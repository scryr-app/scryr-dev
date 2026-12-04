// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it } from "vite-plus/test";
import {
	DeliveryArtifactKind,
	DeliveryDigestIdentity,
	DeliveryConclusion,
	DeliveryProvider,
	DeliveryDeploymentStatus,
	DeliveryEligibility,
	DeliveryEvidenceState,
	DeliveryRunStatus,
	DeliverySourceCategory,
	DeliveryVerification,
	type GetBlocksQuery,
} from "@/graphql/generated";
import { ArtifactsCard, DeploymentsCard } from "./DeliveryCards";

type Block = GetBlocksQuery["blocks"][number];
const delivery: NonNullable<Block["delivery"]> = {
	kind: DeliveryProvider.Github,
	tasks: {
		collect: { limit: 20, verifyAttestations: false },
		verify: { limit: 20, verifyAttestations: true },
	},
	repository: { host: "github.com", owner: "example", name: "payments" },
	builds: { workflow: ".github/workflows/build.yml", artifactNames: [] },
	releases: { includeDrafts: false, includePrereleases: false },
	environments: [
		{
			name: "production",
			deployments: { environment: "production", task: "deploy" },
			runtime: null,
			compatibility: null,
			rollback: {
				requireArtifactAvailable: true,
				requireCompatibilityEvidence: true,
				requireVerifiedProvenance: true,
			},
		},
	],
};
const snapshot: NonNullable<Block["deliverySnapshot"]> = {
	host: "github.com",
	repository: "example/payments",
	observedAt: "2026-11-04T12:00:00Z",
	sources: [],
	builds: [],
	artifacts: [],
	releases: [],
	links: [],
	runtime: [],
	compatibility: [],
	deployments: [
		{
			id: "184",
			environment: "production",
			commitSha: "a".repeat(40),
			status: DeliveryDeploymentStatus.Success,
			statuses: [],
			createdAt: "2026-11-04T11:59:00Z",
			updatedAt: "2026-11-04T12:00:00Z",
			url: "https://github.com/example/payments/deployments",
		},
	],
};

afterEach(cleanup);

it("shows an uncollected state without inventing delivery results", () => {
	render(<DeploymentsCard delivery={delivery} assessments={[]} />);
	const card = screen.getByRole("article", { name: "Deployments" });
	expect(within(card).getByText("Deployments")).toBeDefined();
	expect(card.querySelector(".lucide-rocket")).toBeDefined();
	const provider = screen.getByLabelText("Provided by GitHub");
	expect(provider.textContent).toBe("GitHub");
	expect(provider.querySelector("[aria-hidden='true']")).toBeDefined();
	expect(screen.getByRole("status").textContent).toContain(
		"No delivery observations collected yet",
	);
	expect(screen.queryByText("Eligible under policy")).toBeNull();
});

it("does not turn a successful deployment into running-version or rollback proof", () => {
	render(<DeploymentsCard delivery={delivery} snapshot={snapshot} assessments={[]} />);
	const environment = screen.getByRole("region", { name: "production deployments" });
	expect(environment.textContent).toContain("success reported");
	expect(environment.textContent).toContain("Not verified");
	expect(environment.textContent).toContain("No deployment artifact link");
	expect(within(environment).getByText("Rollback").nextElementSibling?.textContent).toBe("Unknown");
});

it("retains mixed runtime observations while marking stale evidence as unverified", () => {
	const runtime = {
		schema: "scryr.runtime.v1",
		manifestId: "payments",
		environment: "production",
		deploymentId: "184",
		configurationRevision: "config-1",
		schemaRevision: "schema-9",
		observedAt: "2026-11-03T12:00:00Z",
		workloads: [
			{ name: "api", artifactDigest: `sha256:${"a".repeat(64)}`, replicas: 3, readyReplicas: 3 },
			{ name: "api", artifactDigest: `sha256:${"b".repeat(64)}`, replicas: 2, readyReplicas: 1 },
		],
	};
	render(
		<DeploymentsCard
			delivery={delivery}
			snapshot={{ ...snapshot, runtime: [runtime] }}
			assessments={[
				{
					environment: "production",
					runtimeState: DeliveryEvidenceState.Stale,
					runningMatchesDeployment: null,
					candidateDeploymentId: null,
					candidateDigest: null,
					eligibility: DeliveryEligibility.Unknown,
					checks: [],
				},
			]}
		/>,
	);
	expect(screen.getByText("Not verified · stale")).toBeDefined();
	expect(screen.getByText("Runtime evidence (not current)")).toBeDefined();
	expect(screen.getByText(runtime.workloads[0].artifactDigest)).toBeDefined();
	expect(screen.getByText(runtime.workloads[1].artifactDigest)).toBeDefined();
});

it("keeps a probe of the earlier successful deployment separate from the latest failed attempt", () => {
	render(
		<DeploymentsCard
			delivery={delivery}
			snapshot={{
				...snapshot,
				deployments: [
					...snapshot.deployments,
					{
						...snapshot.deployments[0],
						id: "185",
						createdAt: "2026-11-04T12:01:00Z",
						status: DeliveryDeploymentStatus.Failure,
					},
				],
				runtime: [
					{
						schema: "scryr.runtime.v1",
						manifestId: "payments",
						environment: "production",
						deploymentId: "184",
						configurationRevision: "config-1",
						schemaRevision: "schema-9",
						observedAt: "2026-11-04T12:10:00Z",
						workloads: [],
					},
				],
			}}
			assessments={[
				{
					environment: "production",
					runtimeState: DeliveryEvidenceState.Available,
					runningMatchesDeployment: true,
					candidateDeploymentId: null,
					candidateDigest: null,
					eligibility: DeliveryEligibility.Unknown,
					checks: [],
				},
			]}
		/>,
	);
	const flow = within(screen.getByLabelText("Delivery evidence flow"));
	expect(flow.getByText("#185")).toBeDefined();
	expect(flow.getByText("Unverified")).toBeDefined();
	expect(screen.getByText("Observed artifacts match successful deployment #184")).toBeDefined();
});

it("shows source failures and rejects unsafe evidence URLs", () => {
	render(
		<DeploymentsCard
			delivery={delivery}
			snapshot={{
				...snapshot,
				sources: [
					{
						category: DeliverySourceCategory.Deployments,
						environment: null,
						state: DeliveryEvidenceState.AccessDenied,
						message: "Actions read permission is missing",
					},
				],
				deployments: [{ ...snapshot.deployments[0], url: "javascript:alert(1)" }],
			}}
			assessments={[]}
		/>,
	);
	expect(screen.getByText("Actions read permission is missing")).toBeDefined();
	expect(screen.getByRole("region", { name: "Evidence source status" }).textContent).toContain(
		"access denied",
	);
	for (const link of screen.getAllByRole("link"))
		expect(link.getAttribute("href")).toMatch(/^https?:/);
});

it("shows archive checksums and keeps them distinct from deployment output digests", () => {
	const digest = `sha256:${"a".repeat(64)}`;
	const build = {
		id: "91",
		attempt: 1,
		workflow: ".github/workflows/build.yml",
		name: "Build",
		commitSha: "a".repeat(40),
		status: DeliveryRunStatus.Completed,
		conclusion: DeliveryConclusion.Success,
		createdAt: "2026-11-04T11:00:00Z",
		updatedAt: "2026-11-04T11:05:00Z",
		url: "https://github.com/example/payments/actions/runs/91",
		jobs: [],
	};
	const observed = {
		...snapshot,
		builds: [build],
		artifacts: [
			{
				id: "42",
				kind: DeliveryArtifactKind.ActionsArtifact,
				digestIdentity: DeliveryDigestIdentity.Archive,
				name: "package",
				digest,
				runId: "91",
				releaseId: null,
				expired: false,
				url: null,
				provenance: DeliveryVerification.Unknown,
			},
			{
				id: "43",
				kind: DeliveryArtifactKind.ReleaseAsset,
				digestIdentity: DeliveryDigestIdentity.Archive,
				name: "app.tar.gz",
				digest,
				runId: null,
				releaseId: "7",
				expired: false,
				url: "https://github.com/example/payments/releases/download/v1.0.0/app.tar.gz",
				provenance: DeliveryVerification.Unknown,
			},
			{
				id: "44",
				kind: DeliveryArtifactKind.ReleaseAsset,
				digestIdentity: DeliveryDigestIdentity.Unknown,
				name: "app.custom",
				digest,
				runId: null,
				releaseId: "7",
				expired: false,
				url: null,
				provenance: DeliveryVerification.Unknown,
			},
		],
		releases: [
			{
				id: "7",
				tag: "v1.0.0",
				name: null,
				publishedAt: "2026-11-04T11:30:00Z",
				draft: false,
				prerelease: false,
				url: "https://github.com/example/payments/releases/tag/v1.0.0",
				assetIds: [],
			},
		],
	};
	const { rerender } = render(<ArtifactsCard delivery={delivery} snapshot={observed} />);
	expect(screen.getByRole("listitem", { name: "Build 91, attempt 1: success" })).toBeDefined();
	expect(screen.getByText("1/1 passed")).toBeDefined();
	expect(screen.getAllByText("v1.0.0").length).toBeGreaterThan(0);
	expect(screen.getAllByText("Archive checksum:")).toHaveLength(2);
	expect(screen.getByText("Checksum (content type unknown):")).toBeDefined();
	expect(screen.getAllByText("Contained output digest: unavailable")).toHaveLength(2);
	expect(screen.queryByLabelText("Delivery evidence flow")).toBeNull();
	rerender(
		<DeploymentsCard
			delivery={delivery}
			snapshot={{
				...observed,
				links: [
					{
						schema: "scryr.delivery.v1",
						manifestId: "payments",
						environment: "production",
						deploymentId: "184",
						buildRunId: "91",
						buildAttempt: 1,
						sourceRevision: build.commitSha,
						artifactDigest: digest,
						releaseId: "7",
						configurationRevision: "config-1",
					},
				],
			}}
			assessments={[]}
		/>,
	);
	expect(
		screen.getByLabelText("Delivery evidence flow").querySelectorAll('[class*="connected"]').length,
	).toBe(0);
});
