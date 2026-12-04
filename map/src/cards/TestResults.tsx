import type { CSSProperties } from "react";
import contentStyles from "./CardContent.module.css";
import { type HealthCardData, matchesDiagramCommit } from "./cardTypes";
import { EvidenceLink } from "./EvidenceLink";
import styles from "./VerificationCard.module.css";

type Verification = NonNullable<HealthCardData["verification"]>;
type Observation = NonNullable<Verification["result"]>;
type TestCase = Observation["cases"][number];

const outcomes = [
	{ key: "passing", label: "Passed", status: "passed" },
	{ key: "failing", label: "Failed", status: "failed" },
	{ key: "errors", label: "Errors", status: "error" },
	{ key: "skipped", label: "Skipped", status: "skipped" },
] as const;

type Counts = Pick<Observation, (typeof outcomes)[number]["key"]>;
const MAX_TEST_BLOCKS = 40;

function totalTests(counts: Counts) {
	return outcomes.reduce((sum, { key }) => sum + counts[key], 0);
}

function currentResult(verification: Verification, diagramCommitSha?: string | null) {
	return matchesDiagramCommit(verification.result?.commitSha, diagramCommitSha)
		? verification.result
		: null;
}

function OutcomeBar({
	counts,
	label,
	testsPerBlock,
}: {
	counts: Counts;
	label?: string;
	testsPerBlock?: number;
}) {
	return (
		<span
			className={styles.distribution}
			style={
				testsPerBlock
					? ({ "--test-block-count": totalTests(counts) / testsPerBlock } as CSSProperties)
					: undefined
			}
			role={label ? "img" : undefined}
			aria-label={label}
			aria-hidden={!label}
		>
			{outcomes.map(
				({ key, status }) =>
					counts[key] > 0 && <span key={key} data-status={status} style={{ flex: counts[key] }} />,
			)}
		</span>
	);
}

export function TestOutcomeChart({
	verifications,
	diagramCommitSha,
}: {
	verifications: Verification[];
	diagramCommitSha?: string | null;
}) {
	const rows = verifications.map((verification) => ({
		name: verification.name,
		result: currentResult(verification, diagramCommitSha),
	}));
	const largestReport = rows.reduce(
		(largest, { result }) => Math.max(largest, result ? totalTests(result) : 0),
		0,
	);
	const testsPerBlock = Math.max(1, Math.ceil(largestReport / MAX_TEST_BLOCKS));
	return (
		<figure className={styles.outcomeChart} aria-label="JUnit test outcomes">
			<figcaption>JUnit test outcomes</figcaption>
			<ul className={styles.legend} aria-label="Test outcomes legend">
				{outcomes.map(({ key, label, status }) => (
					<li key={key}>
						<i aria-hidden="true" data-status={status} />
						{label}
					</li>
				))}
				{testsPerBlock > 1 && <li>1 block = {testsPerBlock} tests</li>}
			</ul>
			<ul className={styles.bars}>
				{rows.map(({ name, result }, index) => {
					const total = result ? totalTests(result) : 0;
					const label = result
						? outcomes.map(({ key, label }) => `${result[key]} ${label.toLowerCase()}`).join(", ")
						: undefined;
					return (
						<li key={`${name}:${index}`}>
							<div className={styles.chartLabel}>
								<strong>{name}</strong>
								{result && (
									<small>
										{total} {total === 1 ? "test" : "tests"}
									</small>
								)}
							</div>
							{result ? (
								<OutcomeBar counts={result} label={label} testsPerBlock={testsPerBlock} />
							) : (
								<small>No results for this commit.</small>
							)}
						</li>
					);
				})}
			</ul>
		</figure>
	);
}

function duration(seconds: number) {
	return seconds < 1 ? `${Math.round(seconds * 1000)} ms` : `${Number(seconds.toFixed(2))} s`;
}

function CaseDurations({ cases }: { cases: TestCase[] }) {
	const timed = cases
		.filter((test): test is TestCase & { durationSeconds: number } => test.durationSeconds != null)
		.sort((a, b) => b.durationSeconds - a.durationSeconds)
		.slice(0, 5);
	if (!timed.length) return null;
	const max = timed[0].durationSeconds;
	return (
		<figure className={styles.chart}>
			<figcaption>Slowest tests</figcaption>
			<ol className={styles.bars}>
				{timed.map((test, index) => (
					<li key={index}>
						<div className={styles.chartLabel}>
							<span>{test.name}</span>
							<strong>{duration(test.durationSeconds)}</strong>
						</div>
						<div className={styles.track} aria-hidden="true">
							<span
								data-status={test.status}
								style={{ width: `${max > 0 ? (100 * test.durationSeconds) / max : 0}%` }}
							/>
						</div>
						<small>
							{test.suite} · {test.status}
						</small>
					</li>
				))}
			</ol>
		</figure>
	);
}

function SuiteResults({ cases }: { cases: TestCase[] }) {
	const suites = new Map<string, TestCase[]>();
	for (const test of cases) {
		const suite = suites.get(test.suite);
		if (suite) suite.push(test);
		else suites.set(test.suite, [test]);
	}
	if (!suites.size) return null;
	return (
		<div className={styles.suites}>
			{Array.from(suites, ([suite, tests]) => {
				const counts = { passing: 0, failing: 0, errors: 0, skipped: 0 };
				for (const test of tests) {
					const outcome = outcomes.find(({ status }) => status === test.status);
					if (outcome) counts[outcome.key]++;
				}
				return (
					<details key={suite}>
						<summary>
							{suite || "Test suite"}
							<small className={styles.suiteCounts}>
								{outcomes
									.filter(({ key }) => counts[key] > 0)
									.map(({ key, label }) => `${counts[key]} ${label.toLowerCase()}`)
									.join(" · ")}
							</small>
							<OutcomeBar counts={counts} />
						</summary>
						<ul>
							{tests.map((test, index) => (
								<li key={index}>
									<span>{test.name}</span>
									<strong>{test.status}</strong>
								</li>
							))}
						</ul>
					</details>
				);
			})}
		</div>
	);
}

export function TestResults({
	verification,
	diagramCommitSha,
	onShowConnection,
}: {
	verification: Verification;
	diagramCommitSha?: string | null;
	onShowConnection?: () => void;
}) {
	const { name, connection } = verification;
	const result = currentResult(verification, diagramCommitSha);
	const failed = !!result && (result.failing > 0 || result.errors > 0);
	const failures =
		result?.cases.filter((test) => test.status === "failed" || test.status === "error") ?? [];
	const total = result ? totalTests(result) : 0;
	return (
		<section className={contentStyles.panel} aria-label={name}>
			<h3>{name}</h3>
			{result ? (
				<>
					<div className={styles.summary}>
						<span>
							<strong className={styles.total}>{total}</strong> {total === 1 ? "test" : "tests"}
						</span>
						<output>{failed ? "Failed" : result.passing ? "Passed" : "No tests executed"}</output>
					</div>
					<OutcomeBar counts={result} />
					<ul className={styles.legend}>
						{outcomes.map(({ key, label, status }) => (
							<li key={key}>
								<i aria-hidden="true" data-status={status} />
								{label} <strong>{result[key]}</strong>
							</li>
						))}
					</ul>
					{failures.length > 0 && (
						<div className={styles.failures}>
							<strong>Needs attention</strong>
							<ul>
								{failures.map((test, index) => (
									<li key={index}>
										{test.suite} · {test.name}
									</li>
								))}
							</ul>
						</div>
					)}
					<CaseDurations cases={result.cases} />
					<SuiteResults cases={result.cases} />
					<div className={styles.actions}>
						{result.reportUrl && <EvidenceLink url={result.reportUrl}>Open run</EvidenceLink>}
						{failed && connection && onShowConnection && (
							<button type="button" onClick={onShowConnection}>
								Show failing connection
							</button>
						)}
					</div>
				</>
			) : (
				<p role="status">No results for this commit.</p>
			)}
			{connection && (
				<p className={styles.details}>
					Dependency <strong>{connection}</strong>
				</p>
			)}
		</section>
	);
}
