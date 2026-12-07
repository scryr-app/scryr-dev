import { useContext } from "react";
import { CardType, HealthCategory, HealthCheckStatus } from "@/graphql/schema.generated";
import styles from "./CardContent.module.css";
import {
	CardCloseButton,
	CardContentFocusedContext,
	CardContentInteractiveContext,
	CardTitle,
} from "./CardTitle";
import { cardTypes, matchesDiagramCommit, type HealthCardData } from "./cardTypes";
import { PerformanceResults } from "./PerformanceResults";
import {
	getTestOutcomeScale,
	type TestOutcomeScale,
	TestOutcomeChart,
	TestOutcomeTotals,
	TestResults,
} from "./TestResults";

const { label, icon: TestsIcon } = cardTypes[CardType.Health];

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
	const outcomeScale = testOutcomeScale ?? getTestOutcomeScale(health, diagramCommitSha);
	const checks = health.flatMap((entry) => entry.checks);
	const performance = health.flatMap((entry) => (entry.performance ? [entry.performance] : []));
	const commit = diagramCommitSha?.toLowerCase() ?? "";
	const currentChecks = checks.filter((report) => matchesDiagramCommit(report.commitSha, commit));
	const missing = new Set([
		...health.flatMap((entry) => entry.missingCollectors),
		...checks
			.filter((report) => !matchesDiagramCommit(report.commitSha, commit))
			.map((report) => report.name),
	]);
	const hasDetails = checks.length > 0 || missing.size > 0 || performance.length > 0;

	return (
		<article className={styles.card} aria-label={label}>
			<header className={styles.header}>
				<CardTitle icon={<TestsIcon aria-hidden="true" />}>{label}</CardTitle>
				<CardCloseButton />
			</header>
			<TestOutcomeTotals verifications={verifications} diagramCommitSha={diagramCommitSha} />
			{verifications.length > 1 ? (
				<TestOutcomeChart
					verifications={verifications}
					diagramCommitSha={diagramCommitSha}
					scale={outcomeScale}
				/>
			) : verifications.length === 0 ? (
				<p className={styles.empty} hidden={focused}>
					{hasDetails ? "Enlarge to view test evidence." : "No JUnit reports to chart."}
				</p>
			) : null}
			<div hidden={!focused && verifications.length !== 1} inert={!interactive}>
				<div className={styles.sections}>
					{verifications.length === 0 && !hasDetails && (
						<p className={styles.empty} role="status">
							No test evidence collected yet.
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
								scale={outcomeScale}
								diagramCommitSha={diagramCommitSha}
								showReporterCounts={verifications.length > 1}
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
