import { ClipboardCheck } from "lucide-react";
import { useContext } from "react";
import { HealthCategory, HealthCheckStatus } from "@/graphql/schema.generated";
import styles from "./CardContent.module.css";
import { CardCloseButton, CardContentInteractiveContext, CardTitle } from "./CardTitle";
import { isFullCommitSha, matchesDiagramCommit, type HealthCardData } from "./cardTypes";
import { PerformanceResults } from "./PerformanceResults";
import { TestResults } from "./TestResults";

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
	health: HealthCardData;
	diagramCommitSha?: string | null;
	onShowConnection?: () => void;
}

export function HealthCard({ health, diagramCommitSha, onShowConnection }: HealthCardProps) {
	const interactive = useContext(CardContentInteractiveContext);
	const { checks, missingCollections, verification, performance } = health;
	const commit = diagramCommitSha?.toLowerCase() ?? "";
	const hasDiagramCommit = isFullCommitSha(commit);
	const currentChecks = checks.filter((report) => matchesDiagramCommit(report.commitSha, commit));
	const missing = new Set([
		...missingCollections,
		...checks
			.filter((report) => !matchesDiagramCommit(report.commitSha, commit))
			.map((report) => report.name),
	]);

	return (
		<article className={styles.card} aria-label="Health">
			<header className={styles.header}>
				<CardTitle>
					<ClipboardCheck aria-hidden="true" />
					Health
				</CardTitle>
				<small className={styles.caption}>
					{hasDiagramCommit ? (
						<code title={commit}>{commit.slice(0, 8)}</code>
					) : (
						"Diagram commit unavailable"
					)}
				</small>
				<CardCloseButton />
			</header>
			<div className={styles.sections} inert={!interactive}>
				{checks.length === 0 &&
					missingCollections.length === 0 &&
					!verification &&
					!performance && (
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
				{verification && (
					<TestResults
						verification={verification}
						diagramCommitSha={diagramCommitSha}
						onShowConnection={onShowConnection}
					/>
				)}
				{performance && (
					<PerformanceResults performance={performance} diagramCommitSha={diagramCommitSha} />
				)}
			</div>
		</article>
	);
}
