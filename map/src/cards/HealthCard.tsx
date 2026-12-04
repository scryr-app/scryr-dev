import { ClipboardCheck } from "lucide-react";
import { useContext } from "react";
import { HealthCategory, HealthCheckStatus } from "@/graphql/schema.generated";
import styles from "./CardContent.module.css";
import {
	CardCloseButton,
	CardContentFocusedContext,
	CardContentInteractiveContext,
	CardTitle,
} from "./CardTitle";
import { isFullCommitSha, matchesDiagramCommit, type HealthCardData } from "./cardTypes";
import { PerformanceResults } from "./PerformanceResults";
import {
	getTestOutcomeScale,
	type TestOutcomeScale,
	TestOutcomeChart,
	TestResults,
} from "./TestResults";

const categoryLabels = {
	[HealthCategory.Lint]: "Lint",
	[HealthCategory.TypeCheck]: "Type check",
	[HealthCategory.Test]: "Test",
} satisfies Record<HealthCategory, string>;
const statusLabels = {
	[HealthCheckStatus.Passed]: "Passed",
	[HealthCheckStatus.Failed]: "Failed",
	[HealthCheckStatus.Skipped]: "Skipped",
} satisfies Record<HealthCheckStatus, string>;

interface HealthCardProps {
	health: readonly HealthCardData[];
	diagramCommitSha?: string | null;
	testOutcomeScale?: TestOutcomeScale;
	verificationConnections?: ReadonlySet<string>;
	onShowConnection?: (target: string) => void;
}

export function HealthCard({
	health,
	diagramCommitSha,
	testOutcomeScale,
	verificationConnections,
	onShowConnection,
}: HealthCardProps) {
	const interactive = useContext(CardContentInteractiveContext);
	const focused = useContext(CardContentFocusedContext);
	const verifications = health.flatMap(({ verification }) => (verification ? [verification] : []));
	const checks = health.flatMap((entry) => entry.checks);
	const performance = health.flatMap((entry) => (entry.performance ? [entry.performance] : []));
	const commit = diagramCommitSha?.toLowerCase() ?? "";
	const hasDiagramCommit = isFullCommitSha(commit);
	const currentChecks = checks.filter((report) => matchesDiagramCommit(report.commitSha, commit));
	const missing = new Set([
		...health.flatMap((entry) => entry.missingCollectors),
		...checks
			.filter((report) => !matchesDiagramCommit(report.commitSha, commit))
			.map((report) => report.name),
	]);
	const hasDetails = checks.length > 0 || missing.size > 0 || performance.length > 0;

	return (
		<article className={styles.card} aria-label="Health">
			<header className={styles.header}>
				<CardTitle>
					<ClipboardCheck aria-hidden="true" />
					Health
				</CardTitle>
				<small className={styles.caption} hidden={!focused}>
					{hasDiagramCommit ? (
						<code title={commit}>{commit.slice(0, 8)}</code>
					) : (
						"Diagram commit unavailable"
					)}
				</small>
				<CardCloseButton />
			</header>
			{verifications.length > 0 ? (
				<TestOutcomeChart
					verifications={verifications}
					diagramCommitSha={diagramCommitSha}
					scale={testOutcomeScale ?? getTestOutcomeScale(health, diagramCommitSha)}
				/>
			) : (
				<p className={styles.empty} hidden={focused}>
					{hasDetails ? "Enlarge to view health evidence." : "No JUnit reports to chart."}
				</p>
			)}
			<div hidden={!focused} inert={!interactive}>
				<div className={styles.sections}>
					{verifications.length === 0 && !hasDetails && (
						<p className={styles.empty} role="status">
							No health evidence collected yet.
						</p>
					)}
					{currentChecks.map((report) => (
						<section key={report.name} className={styles.panel} aria-label={report.name}>
							<h3>{report.name}</h3>
							<ul className={styles.evidenceList}>
								{report.checks.map((check) => (
									<li key={JSON.stringify([check.category, check.name])}>
										<strong>{check.name}</strong> · {categoryLabels[check.category]} ·{" "}
										{statusLabels[check.status]}
									</li>
								))}
							</ul>
							<p className={styles.evidenceDetails}>
								<time dateTime={report.observedAt}>{report.observedAt}</time>
							</p>
						</section>
					))}
					{Array.from(missing).map((name) => (
						<section key={name} className={styles.panel} aria-label={name}>
							<h3>{name}</h3>
							<p role="status">No results for this commit.</p>
						</section>
					))}
					{verifications.map((verification, index) => {
						const target = verification.connection;
						return (
							<TestResults
								key={`${verification.name}:${index}`}
								verification={verification}
								diagramCommitSha={diagramCommitSha}
								onShowConnection={
									target && onShowConnection && verificationConnections?.has(target)
										? () => onShowConnection(target)
										: undefined
								}
							/>
						);
					})}
					{performance.map((report, index) => (
						<PerformanceResults
							key={index}
							performance={report}
							diagramCommitSha={diagramCommitSha}
						/>
					))}
				</div>
			</div>
		</article>
	);
}
