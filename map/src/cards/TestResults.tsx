import contentStyles from "./CardContent.module.css";
import type { HealthCardData } from "./cardTypes";
import { EvidenceLink } from "./EvidenceLink";
import styles from "./VerificationCard.module.css";

type Verification = NonNullable<HealthCardData["verification"]>;

interface TestResultsProps {
	verification: Verification;
	diagramCommitSha?: string | null;
	onShowConnection?: () => void;
}

export function TestResults({
	verification,
	diagramCommitSha,
	onShowConnection,
}: TestResultsProps) {
	const { name, connection, result } = verification;
	const failed = !!result && (result.failing > 0 || result.errors > 0);
	const outcome = !result
		? "Missing"
		: failed
			? "Failed"
			: result.passing > 0
				? "Passed"
				: "No tests executed";
	const testedCommit = result?.commitSha?.toLowerCase() ?? "";
	const diagramCommit = diagramCommitSha?.toLowerCase() ?? "";
	const fullSha = /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/;
	const revision =
		fullSha.test(testedCommit) && fullSha.test(diagramCommit)
			? testedCommit === diagramCommit
				? "Matches diagram commit"
				: "Different commit from diagram"
			: "Commit match unknown";

	return (
		<section className={contentStyles.panel} aria-label="Test results">
			<h3>Test Results</h3>
			<p className={styles.summary}>
				<strong>{name}</strong>
				<output>{outcome}</output>
			</p>
			{result ? (
				<dl className={styles.facts}>
					<dt>Passed</dt>
					<dd>{result.passing}</dd>
					<dt>Failed</dt>
					<dd>{result.failing}</dd>
					<dt>Errors</dt>
					<dd>{result.errors}</dd>
					<dt>Skipped</dt>
					<dd>{result.skipped}</dd>
					<dt>Tested commit</dt>
					<dd>{result.commitSha ? <code>{result.commitSha}</code> : "Unknown"}</dd>
					<dt>Revision</dt>
					<dd>{revision}</dd>
					<dt>Reported</dt>
					<dd>
						<time dateTime={result.observedAt}>{result.observedAt}</time>
					</dd>
				</dl>
			) : (
				<p className={styles.details}>No report collected for this suite.</p>
			)}
			{connection && (
				<p className={styles.details}>
					Dependency <strong>{connection}</strong>
				</p>
			)}
			{(result?.reportUrl || (failed && onShowConnection)) && (
				<div className={styles.actions}>
					{result?.reportUrl && <EvidenceLink url={result.reportUrl}>Open run</EvidenceLink>}
					{failed && onShowConnection && (
						<button type="button" onClick={onShowConnection}>
							Show failing connection
						</button>
					)}
				</div>
			)}
		</section>
	);
}
