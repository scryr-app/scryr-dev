import contentStyles from "./CardContent.module.css";
import { matchesDiagramCommit, type HealthCardData } from "./cardTypes";
import { EvidenceLink } from "./EvidenceLink";
import styles from "./PerformanceCard.module.css";

type Performance = NonNullable<HealthCardData["performance"]>;

interface PerformanceResultsProps {
	performance: Performance;
	diagramCommitSha?: string | null;
	runId?: string | null;
	title?: string;
}

const number = new Intl.NumberFormat(undefined, { maximumSignificantDigits: 6 });
const percent = new Intl.NumberFormat(undefined, {
	style: "percent",
	maximumSignificantDigits: 6,
});

export function PerformanceResults({
	performance,
	diagramCommitSha,
	runId,
	title = "Performance",
}: PerformanceResultsProps) {
	const { name, scenario, environment, result } = performance;
	const currentResult = matchesDiagramCommit(result?.commitSha, diagramCommitSha) ? result : null;

	let outcome = result ? "No run for this commit" : "No run collected";
	if (currentResult) {
		outcome =
			currentResult.p95Ms < currentResult.p95LimitMs &&
			currentResult.errorRate < currentResult.errorRateLimit
				? "Passed"
				: "Failed";
	}

	return (
		<section className={contentStyles.panel} aria-label={title}>
			<h3>{title}</h3>
			<p className={styles.summary}>
				<span>
					<strong>{scenario}</strong> · {environment}
				</span>
				<output>{outcome}</output>
			</p>
			{!result && (
				<p className={styles.note}>
					Collect the k6 summary with <code>scryr collect {name}</code>.
				</p>
			)}
			{currentResult && (
				<dl className={styles.facts}>
					<div className={styles.primaryFact}>
						<dt>Throughput</dt>
						<dd>{number.format(currentResult.requestsPerSecond)} requests/sec</dd>
					</div>
					<div className={styles.primaryFact}>
						<dt>p95 latency</dt>
						<dd>
							{number.format(currentResult.p95Ms)} ms{" "}
							<span className={styles.limit}>
								(&lt; {number.format(currentResult.p95LimitMs)} ms required)
							</span>
						</dd>
					</div>
					<div className={styles.primaryFact}>
						<dt>HTTP error rate</dt>
						<dd>
							{percent.format(currentResult.errorRate)}{" "}
							<span className={styles.limit}>
								(&lt; {percent.format(currentResult.errorRateLimit)} required)
							</span>
						</dd>
					</div>
					<div className={styles.runFact}>
						<dt>Tested commit</dt>
						<dd>
							<code>{currentResult.commitSha}</code>
						</dd>
					</div>
					{runId && (
						<div className={styles.runFact}>
							<dt>Run</dt>
							<dd>
								<code>{runId}</code>
							</dd>
						</div>
					)}
					<div className={styles.runFact}>
						<dt>Tested at</dt>
						<dd>
							<time dateTime={currentResult.observedAt}>{currentResult.observedAt}</time>
						</dd>
					</div>
				</dl>
			)}
			{currentResult?.reportUrl && (
				<p className={contentStyles.links}>
					<EvidenceLink url={currentResult.reportUrl}>Open report</EvidenceLink>
				</p>
			)}
		</section>
	);
}
