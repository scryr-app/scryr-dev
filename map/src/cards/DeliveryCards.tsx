import { Package, Rocket } from "lucide-react";
import { type ReactNode, useContext } from "react";
import { DeliveryDigestIdentity, type GetBlocksQuery } from "@/graphql/generated";
import { CardCloseButton, CardContentInteractiveContext, CardTitle } from "./CardTitle";
import { EvidenceLink } from "./EvidenceLink";
import styles from "./DeliveryCards.module.css";

type DeliveryBlock = GetBlocksQuery["blocks"][number];
type Snapshot = NonNullable<DeliveryBlock["deliverySnapshot"]>;
type Assessment = DeliveryBlock["deliveryAssessments"][number];

interface DeliveryCardProps {
	delivery?: DeliveryBlock["delivery"];
	snapshot?: DeliveryBlock["deliverySnapshot"];
	assessments: DeliveryBlock["deliveryAssessments"];
}

function label(value: string) {
	return value.toLowerCase().replaceAll("_", " ");
}

function time(value: string) {
	const date = new Date(value);
	return Number.isNaN(date.getTime())
		? value
		: date.toISOString().replace("T", " ").replace(".000Z", " UTC");
}

function newest<T>(values: readonly T[], timestamp: (value: T) => string): T[] {
	return [...values].sort((a, b) => timestamp(b).localeCompare(timestamp(a)));
}

function outcomeTone(value: string | null | undefined) {
	switch (value) {
		case "SUCCESS":
		case "success":
			return styles.good;
		case "FAILURE":
		case "failure":
		case "CANCELLED":
		case "cancelled":
			return styles.bad;
		default:
			return styles.pending;
	}
}

function BuildActivity({ builds }: { builds: Snapshot["builds"] }) {
	const recent = newest(builds, (entry) => entry.createdAt)
		.slice(0, 12)
		.reverse();
	const passed = recent.filter((entry) => entry.conclusion === "SUCCESS").length;
	return (
		<div
			className={styles.activity}
			aria-label={`Recent builds: ${passed} successful of ${recent.length} shown`}
		>
			<div className={styles.activityHeading}>
				<span>Recent runs</span>
				<strong>{recent.length ? `${passed}/${recent.length} passed` : "No runs collected"}</strong>
			</div>
			{recent.length > 0 && (
				<div className={styles.runLine} role="list" aria-label="Build outcomes, oldest to newest">
					{recent.map((entry) => (
						<div
							key={`${entry.id}:${entry.attempt}`}
							className={`${styles.run} ${outcomeTone(entry.conclusion ?? entry.status)}`}
							role="listitem"
							aria-label={`Build ${entry.id}, attempt ${entry.attempt}: ${label(entry.conclusion ?? entry.status)}`}
							title={`${entry.name} #${entry.id} · ${label(entry.conclusion ?? entry.status)} · ${time(entry.createdAt)}`}
						/>
					))}
				</div>
			)}
			{recent.length > 0 && (
				<div className={styles.activityAxis}>
					<span>Older</span>
					<span>Newest</span>
				</div>
			)}
		</div>
	);
}

function ReleaseRail({ releases }: { releases: Snapshot["releases"] }) {
	const recent = releases.slice(0, 4).reverse();
	return (
		<div className={styles.releaseRail} aria-label="Recent releases, oldest to newest">
			<div className={styles.activityHeading}>
				<span>Recent releases</span>
				<strong>{recent.length ? `${recent.length} shown` : "None collected"}</strong>
			</div>
			{recent.length > 0 && (
				<div className={styles.releaseLine}>
					{recent.map((release) => (
						<div className={styles.releaseStop} key={release.id}>
							<span aria-hidden="true" />
							<EvidenceLink url={release.url}>{release.tag}</EvidenceLink>
						</div>
					))}
				</div>
			)}
		</div>
	);
}

function EnvironmentFlow({
	deployment,
	link,
	build,
	artifact,
	runtimeVerified,
}: {
	deployment?: Snapshot["deployments"][number];
	link?: Snapshot["links"][number];
	build?: Snapshot["builds"][number];
	artifact?: Snapshot["artifacts"][number];
	runtimeVerified: boolean;
}) {
	const stages = [
		{
			name: "Build",
			value: build ? `#${build.id}` : link ? `#${link.buildRunId}` : "Unknown",
			verified: Boolean(link && build),
			connected: false,
		},
		{
			name: "Artifact",
			value: artifact?.name ?? (link ? "Digest linked" : "Unlinked"),
			verified: Boolean(link && artifact),
			connected: Boolean(link && build && artifact),
		},
		{
			name: "Deploy",
			value: deployment ? `#${deployment.id}` : "None",
			verified: Boolean(link && deployment),
			connected: Boolean(link && artifact && deployment),
		},
		{
			name: "Runtime",
			value: runtimeVerified ? "Matched" : "Unverified",
			verified: runtimeVerified,
			connected: Boolean(link && deployment && runtimeVerified),
		},
	];
	return (
		<div className={styles.flow} aria-label="Delivery evidence flow">
			{stages.map((stage, index) => (
				<div className={styles.flowStep} key={stage.name}>
					{index > 0 && (
						<span
							className={`${styles.connector} ${stage.connected ? styles.connected : ""}`}
							aria-hidden="true"
						/>
					)}
					<span
						className={`${styles.flowNode} ${stage.verified ? styles.good : styles.pending}`}
						aria-hidden="true"
					/>
					<span className={styles.flowName}>{stage.name}</span>
					<strong title={stage.value}>{stage.value}</strong>
				</div>
			))}
			<p className={styles.flowCaption}>
				Solid lines show supported connections. Gaps need more evidence.
			</p>
		</div>
	);
}

function Artifact({
	artifact,
	snapshot,
}: {
	artifact: Snapshot["artifacts"][number];
	snapshot: Snapshot;
}) {
	const digestLabels = {
		[DeliveryDigestIdentity.Archive]: "Archive checksum",
		[DeliveryDigestIdentity.Runnable]: "Content digest",
		[DeliveryDigestIdentity.Unknown]: "Checksum (content type unknown)",
	} satisfies Record<DeliveryDigestIdentity, string>;
	const release = snapshot.releases.find((entry) => entry.id === artifact.releaseId);
	return (
		<li>
			<EvidenceLink url={artifact.url}>{artifact.name}</EvidenceLink>
			<div className={styles.state}>
				{label(artifact.kind)} · {artifact.expired ? "Expired" : "Listed in snapshot"}
			</div>
			<div>
				{digestLabels[artifact.digestIdentity]}:{" "}
				{artifact.digest ? <code>{artifact.digest}</code> : "Unavailable"}
			</div>
			{artifact.digestIdentity === DeliveryDigestIdentity.Archive && (
				<div className={styles.state}>Contained output digest: unavailable</div>
			)}
			{!artifact.url && <div className={styles.state}>Location unavailable</div>}
			{artifact.runId && <div className={styles.state}>Build #{artifact.runId}</div>}
			{artifact.releaseId && (
				<div className={styles.state}>
					Release{" "}
					<EvidenceLink url={release?.url}>{release?.tag ?? `#${artifact.releaseId}`}</EvidenceLink>
				</div>
			)}
			<div className={styles.state}>Provenance: {label(artifact.provenance)}</div>
		</li>
	);
}

function Environment({
	name,
	snapshot,
	assessment,
}: {
	name: string;
	snapshot: Snapshot;
	assessment?: Assessment;
}) {
	const deployments = newest(
		snapshot.deployments.filter((entry) => entry.environment === name),
		(entry) => entry.createdAt,
	);
	const current = deployments[0];
	const link = snapshot.links.find(
		(entry) => entry.environment === name && entry.deploymentId === current?.id,
	);
	const linkedBuild = snapshot.builds.find(
		(entry) => entry.id === link?.buildRunId && entry.attempt === link.buildAttempt,
	);
	const linkedArtifact =
		link &&
		snapshot.artifacts.find(
			(entry) =>
				entry.digestIdentity === DeliveryDigestIdentity.Runnable &&
				entry.digest === link.artifactDigest &&
				!entry.expired,
		);
	const runtime = newest(
		snapshot.runtime.filter((entry) => entry.environment === name),
		(entry) => entry.observedAt,
	)[0];
	const runtimeAvailable = runtime && assessment?.runtimeState === "AVAILABLE";
	const runtimeLabel = !runtimeAvailable
		? `Not verified${assessment ? ` · ${label(assessment.runtimeState)}` : ""}`
		: assessment.runningMatchesDeployment === true
			? `Observed artifacts match successful deployment #${runtime.deploymentId}`
			: assessment.runningMatchesDeployment === false
				? `Observed artifacts differ from successful deployment #${runtime.deploymentId}`
				: "Observed · deployment match unknown";
	const rollbackLabel =
		assessment?.eligibility === "ELIGIBLE"
			? "Eligible under policy"
			: assessment?.eligibility === "BLOCKED"
				? "Blocked"
				: "Unknown";
	return (
		<section className={styles.panel} aria-label={`${name} deployments`}>
			<h3>{name}</h3>
			<EnvironmentFlow
				deployment={current}
				link={link}
				build={linkedBuild}
				artifact={linkedArtifact}
				runtimeVerified={
					Boolean(runtimeAvailable && runtime.deploymentId === current?.id) &&
					assessment?.runningMatchesDeployment === true
				}
			/>
			<dl className={styles.facts}>
				<dt>Latest deployment</dt>
				<dd>
					{current ? (
						<EvidenceLink url={current.url}>
							#{current.id} · {label(current.status)} reported
						</EvidenceLink>
					) : (
						"No recorded deployment"
					)}
				</dd>
				<dt>Requested commit</dt>
				<dd>{current ? <code>{current.commitSha}</code> : "Unknown"}</dd>
				<dt>Artifact</dt>
				<dd>{link ? <code>{link.artifactDigest}</code> : "No deployment artifact link"}</dd>
				<dt>Running code</dt>
				<dd>{runtimeLabel}</dd>
				<dt>Rollback</dt>
				<dd>
					{rollbackLabel}
					{assessment?.candidateDeploymentId &&
						` → deployment #${assessment.candidateDeploymentId}`}
				</dd>
			</dl>
			{link && (
				<details>
					<summary>Delivery chain</summary>
					<p>
						Source <code>{link.sourceRevision}</code> → build #{link.buildRunId}, attempt{" "}
						{link.buildAttempt} → artifact <code>{link.artifactDigest}</code> → deployment #
						{link.deploymentId}
					</p>
					<p>
						Configuration <code>{link.configurationRevision}</code>
					</p>
					{link.releaseId && <p>Linked release #{link.releaseId}</p>}
				</details>
			)}
			{runtime && (
				<details>
					<summary>Runtime evidence{runtimeAvailable ? "" : " (not current)"}</summary>
					<p className={styles.muted}>
						Deployment #{runtime.deploymentId} · observed {time(runtime.observedAt)}
					</p>
					<ul className={styles.history}>
						{runtime.workloads.map((workload) => (
							<li key={`${workload.name}:${workload.artifactDigest}`}>
								{workload.name}: {workload.readyReplicas}/{workload.replicas} ready ·{" "}
								<code>{workload.artifactDigest}</code>
							</li>
						))}
					</ul>
					<p>
						Schema <code>{runtime.schemaRevision}</code> · configuration{" "}
						<code>{runtime.configurationRevision}</code>
					</p>
				</details>
			)}
			{assessment && (
				<details>
					<summary>Rollback checks</summary>
					{assessment.candidateDigest && (
						<p>
							Candidate <code>{assessment.candidateDigest}</code>
						</p>
					)}
					<ul className={styles.history}>
						{assessment.checks.map((check, index) => (
							<li key={`${check.name}:${index}`}>
								{check.name}: {label(check.outcome)}
								{check.message && ` — ${check.message}`}
							</li>
						))}
					</ul>
					<p className={styles.muted}>Eligibility reflects the configured evidence checks.</p>
				</details>
			)}
			{deployments.length > 0 && (
				<details>
					<summary>Deployment history ({deployments.length})</summary>
					<ol className={styles.history}>
						{deployments.map((deployment) => (
							<li key={deployment.id}>
								<EvidenceLink url={deployment.url}>
									#{deployment.id} · {label(deployment.status)} reported
								</EvidenceLink>
								<div>
									<code>{deployment.commitSha}</code>
								</div>
								<div className={styles.state}>
									Created {time(deployment.createdAt)} · status {time(deployment.updatedAt)}
								</div>
								<ul>
									{deployment.statuses.map((event, index) => (
										<li key={`${event.createdAt}:${index}`}>
											<EvidenceLink url={event.url}>
												{label(event.status)} · {time(event.createdAt)}
											</EvidenceLink>
										</li>
									))}
								</ul>
							</li>
						))}
					</ol>
				</details>
			)}
		</section>
	);
}

function DeliveryCard({
	title,
	delivery,
	snapshot,
	children,
}: Pick<DeliveryCardProps, "delivery" | "snapshot"> & {
	title: "Artifacts" | "Deployments";
	children: ReactNode;
}) {
	const interactive = useContext(CardContentInteractiveContext);
	const Icon = title === "Artifacts" ? Package : Rocket;
	const repository = delivery && `${delivery.repository.owner}/${delivery.repository.name}`;
	return (
		<article className={styles.card} aria-label={title}>
			<header className={styles.header}>
				<CardTitle>
					<Icon aria-hidden="true" />
					{title}
				</CardTitle>
				<div className={styles.headerActions}>
					{delivery && (
						<span className={styles.provider} aria-label="Provided by GitHub">
							<span className={styles.providerLogo} aria-hidden="true" />
							GitHub
						</span>
					)}
					<CardCloseButton />
				</div>
			</header>
			<div inert={!interactive}>
				{delivery && (
					<p className={styles.muted}>
						<EvidenceLink url={`https://${delivery.repository.host}/${repository}`}>
							{repository}
						</EvidenceLink>
						{snapshot && ` · Collected ${time(snapshot.observedAt)}`}
					</p>
				)}
				{snapshot ? (
					<div className={styles.sections}>{children}</div>
				) : (
					<p role="status">No delivery observations collected yet.</p>
				)}
			</div>
		</article>
	);
}

function EvidenceSourceStatus({ sources }: { sources: Snapshot["sources"] }) {
	return (
		<section className={styles.panel} aria-label="Evidence source status">
			<h3>Evidence sources</h3>
			{sources.length === 0 ? (
				<p>No source status reported.</p>
			) : (
				<ul className={styles.history}>
					{sources.map((source, index) => (
						<li key={`${source.category}:${source.environment}:${index}`}>
							{label(source.category)}
							{source.environment && ` (${source.environment})`}: {label(source.state)}
							{source.message && <div className={styles.state}>{source.message}</div>}
						</li>
					))}
				</ul>
			)}
		</section>
	);
}

function ArtifactEvidence({ snapshot }: { snapshot: Snapshot }) {
	const build = newest(snapshot.builds, (entry) => entry.createdAt)[0];
	const releases = newest(snapshot.releases, (entry) => entry.publishedAt ?? "");
	const linkedOutputs = Array.from(
		new Map(
			snapshot.links.map((entry) => [
				JSON.stringify([entry.buildRunId, entry.buildAttempt, entry.artifactDigest]),
				entry,
			]),
		).values(),
	).filter(
		(entry) =>
			!snapshot.artifacts.some(
				(artifact) =>
					artifact.digestIdentity === DeliveryDigestIdentity.Runnable &&
					artifact.digest === entry.artifactDigest,
			),
	);
	return (
		<section className={styles.panel} aria-label="Artifact evidence">
			<h3>Build & publication</h3>
			<div className={styles.overview} aria-label="Collected delivery totals">
				<div>
					<strong>{snapshot.builds.length}</strong>
					<span>Builds</span>
				</div>
				<div>
					<strong>{releases.length}</strong>
					<span>Releases</span>
				</div>
				<div>
					<strong>{snapshot.artifacts.length}</strong>
					<span>Artifacts</span>
				</div>
			</div>
			<BuildActivity builds={snapshot.builds} />
			<ReleaseRail releases={releases} />
			<dl className={styles.facts}>
				<dt>Latest build</dt>
				<dd>
					{build ? (
						<EvidenceLink url={build.url}>
							#{build.id} · {label(build.conclusion ?? build.status)} · attempt {build.attempt}
						</EvidenceLink>
					) : (
						"No build collected"
					)}
				</dd>
				<dt>Workflow commit</dt>
				<dd>{build ? <code>{build.commitSha}</code> : "Unknown"}</dd>
				<dt>Published release</dt>
				<dd>
					{releases[0] ? (
						<EvidenceLink url={releases[0].url}>
							{releases[0].tag}
							{releases[0].draft ? " (draft)" : releases[0].prerelease ? " (prerelease)" : ""}
						</EvidenceLink>
					) : (
						"No release collected"
					)}
				</dd>
				<dt>Reproducibility</dt>
				<dd>Not tested</dd>
			</dl>

			{snapshot.builds.length > 0 && (
				<details>
					<summary>Build history ({snapshot.builds.length})</summary>
					<ol className={styles.history}>
						{newest(snapshot.builds, (entry) => entry.createdAt).map((entry) => (
							<li key={`${entry.id}:${entry.attempt}`}>
								<EvidenceLink url={entry.url}>
									{entry.name} · #{entry.id} · attempt {entry.attempt} ·{" "}
									{label(entry.conclusion ?? entry.status)}
								</EvidenceLink>
								<div className={styles.state}>{time(entry.createdAt)}</div>
								<ul>
									{entry.jobs.map((job) => (
										<li key={job.id}>
											<EvidenceLink url={job.url}>
												{job.name}: {label(job.conclusion ?? job.status)}
											</EvidenceLink>
										</li>
									))}
								</ul>
							</li>
						))}
					</ol>
				</details>
			)}
			<h3>Collected outputs</h3>
			{snapshot.artifacts.length === 0 && linkedOutputs.length === 0 ? (
				<p role="status">No artifacts collected yet.</p>
			) : (
				<ul className={styles.history}>
					{snapshot.artifacts.map((artifact) => (
						<Artifact
							key={`${artifact.kind}:${artifact.id}`}
							artifact={artifact}
							snapshot={snapshot}
						/>
					))}
					{linkedOutputs.map((entry) => (
						<li key={JSON.stringify([entry.buildRunId, entry.buildAttempt, entry.artifactDigest])}>
							<strong>Linked deployment output</strong>
							<div>
								Content digest: <code>{entry.artifactDigest}</code>
							</div>
							<div className={styles.state}>
								Build #{entry.buildRunId} · attempt {entry.buildAttempt}
								{entry.releaseId && ` · release #${entry.releaseId}`}
							</div>
							<div className={styles.state}>Location unavailable</div>
						</li>
					))}
				</ul>
			)}
			{releases.length > 0 && (
				<details>
					<summary>Release history ({releases.length})</summary>
					<ul className={styles.history}>
						{releases.map((release) => (
							<li key={release.id}>
								<EvidenceLink url={release.url}>{release.name || release.tag}</EvidenceLink> ·{" "}
								{release.draft ? "Draft" : release.prerelease ? "Prerelease" : "Published"}
								{release.publishedAt && (
									<div className={styles.state}>{time(release.publishedAt)}</div>
								)}
							</li>
						))}
					</ul>
				</details>
			)}
		</section>
	);
}

export function ArtifactsCard({ delivery, snapshot }: Omit<DeliveryCardProps, "assessments">) {
	return (
		<DeliveryCard title="Artifacts" delivery={delivery} snapshot={snapshot}>
			{snapshot && (
				<>
					<ArtifactEvidence snapshot={snapshot} />
					<EvidenceSourceStatus
						sources={snapshot.sources.filter(
							({ category }) =>
								category === "BUILDS" ||
								category === "ARTIFACTS" ||
								category === "RELEASES" ||
								category === "PROVENANCE",
						)}
					/>
				</>
			)}
		</DeliveryCard>
	);
}

export function DeploymentsCard({ delivery, snapshot, assessments }: DeliveryCardProps) {
	const environments = [
		...new Set([
			...(delivery?.environments.map(({ name }) => name) ?? []),
			...(snapshot?.deployments.map(({ environment }) => environment) ?? []),
		]),
	];
	return (
		<DeliveryCard title="Deployments" delivery={delivery} snapshot={snapshot}>
			{snapshot && (
				<>
					{environments.length === 0 && <p role="status">No recorded deployment.</p>}
					{environments.map((name) => (
						<Environment
							key={name}
							name={name}
							snapshot={snapshot}
							assessment={assessments.find((entry) => entry.environment === name)}
						/>
					))}
					<EvidenceSourceStatus
						sources={snapshot.sources.filter(
							({ category }) =>
								category === "DEPLOYMENTS" ||
								category === "RUNTIME" ||
								category === "COMPATIBILITY",
						)}
					/>
				</>
			)}
		</DeliveryCard>
	);
}
