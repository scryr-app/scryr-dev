import { Gauge } from "lucide-react";
import { useContext } from "react";
import type { GetBlocksQuery } from "@/graphql/generated";
import contentStyles from "./CardContent.module.css";
import { CardCloseButton, CardContentInteractiveContext, CardTitle } from "./CardTitle";
import { EvidenceLink } from "./EvidenceLink";
import styles from "./PerformanceCard.module.css";

type Performance = NonNullable<GetBlocksQuery["blocks"][number]["performance"]>;

interface PerformanceCardProps {
	performance: Performance;
	diagramCommitSha?: string | null;
}

const fullCommitSha = /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/i;
const number = new Intl.NumberFormat(undefined, { maximumSignificantDigits: 6 });
const percent = new Intl.NumberFormat(undefined, {
	style: "percent",
	maximumSignificantDigits: 6,
});

export function PerformanceCard({ performance, diagramCommitSha }: PerformanceCardProps) {
	const interactive = useContext(CardContentInteractiveContext);
	const { name, scenario, environment, result } = performance;
	const diagramCommit = diagramCommitSha ?? "";
	const hasDiagramCommit = fullCommitSha.test(diagramCommit);
	const differentCommit =
		result && hasDiagramCommit && diagramCommit.toLowerCase() !== result.commitSha.toLowerCase();
	const currentResult = differentCommit ? null : result;

	let outcome = "No run collected";
	if (differentCommit) {
		outcome = "No run for this commit";
	} else if (currentResult) {
		outcome =
			currentResult.p95Ms < currentResult.p95LimitMs &&
			currentResult.errorRate < currentResult.errorRateLimit
				? "Passed"
				: "Failed";
	}

	return (
		<article className={contentStyles.card} aria-label="Performance">
			<header className={contentStyles.header}>
				<CardTitle>
					<Gauge aria-hidden="true" />
					Performance
				</CardTitle>
				<CardCloseButton />
			</header>
			<section className={contentStyles.panel} aria-label="Load test" inert={!interactive}>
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
				{result && (
					<dl className={styles.facts}>
						{currentResult && (
							<>
								<dt>Throughput</dt>
								<dd>{number.format(currentResult.requestsPerSecond)} requests/sec</dd>
								<dt>p95 latency</dt>
								<dd>
									{number.format(currentResult.p95Ms)} ms{" "}
									<span className={styles.limit}>
										(&lt; {number.format(currentResult.p95LimitMs)} ms required)
									</span>
								</dd>
								<dt>HTTP error rate</dt>
								<dd>
									{percent.format(currentResult.errorRate)}{" "}
									<span className={styles.limit}>
										(&lt; {percent.format(currentResult.errorRateLimit)} required)
									</span>
								</dd>
							</>
						)}
						<dt>Tested commit</dt>
						<dd>
							<code>{result.commitSha}</code>
						</dd>
						<dt>Tested at</dt>
						<dd>
							<time dateTime={result.observedAt}>{result.observedAt}</time>
						</dd>
					</dl>
				)}
				{result && !hasDiagramCommit && <p className={styles.note}>Diagram commit unavailable.</p>}
				{result?.reportUrl && (
					<p className={contentStyles.links}>
						<EvidenceLink url={result.reportUrl}>Open report</EvidenceLink>
					</p>
				)}
			</section>
		</article>
	);
}
