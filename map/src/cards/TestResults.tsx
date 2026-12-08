import { type CSSProperties, useState } from "react";
import { CopyButton } from "@/components/CopyButton";
import { Path } from "@/components/Path";
import contentStyles from "./CardContent.module.css";
import { type HealthCardData, type ManifestCard, matchesDiagramCommit } from "./cardTypes";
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

const testStatusOrder = new Map([
	["failed", 0],
	["error", 1],
	["passed", 2],
	["skipped", 3],
]);

type Counts = Pick<Observation, (typeof outcomes)[number]["key"]>;
const TESTS_PER_BLOCK = [10, 100, 1_000, 10_000] as const;
const DEFAULT_AXIS_BLOCKS = 10;
const countFormat = new Intl.NumberFormat();

export interface TestOutcomeScale {
	testsPerBlock: (typeof TESTS_PER_BLOCK)[number];
	axisBlocks: number;
}

function totalTests(counts: Counts) {
	return outcomes.reduce((sum, { key }) => sum + counts[key], 0);
}

function currentResult(verification: Verification, diagramCommitSha?: string | null) {
	return matchesDiagramCommit(verification.result?.commitSha, diagramCommitSha)
		? verification.result
		: null;
}

function TestOutcomeTokens({
	counts,
	total = false,
}: {
	counts: Pick<Counts, "passing" | "failing">;
	total?: boolean;
}) {
	return (
		<dl
			className={styles.outcomeTokens}
			aria-label={total ? "Total test outcomes" : "Report test outcomes"}
		>
			<div data-tone="success">
				<dt>{total ? "Total Passed" : "Passed"}</dt>
				<dd>{countFormat.format(counts.passing)}</dd>
			</div>
			<div data-tone="failure">
				<dt>{total ? "Total Failed" : "Failed"}</dt>
				<dd>{countFormat.format(counts.failing)}</dd>
			</div>
		</dl>
	);
}

export function TestOutcomeTotals({
	verifications,
	diagramCommitSha,
}: {
	verifications: readonly Verification[];
	diagramCommitSha?: string | null;
}) {
	const totals = { passing: 0, failing: 0, errors: 0, skipped: 0 };
	let hasResults = false;
	for (const verification of verifications) {
		const result = currentResult(verification, diagramCommitSha);
		if (!result) continue;
		hasResults = true;
		for (const { key } of outcomes) totals[key] += result[key];
	}
	if (!hasResults) return null;
	const otherOutcomes = outcomes.slice(2).filter(({ key }) => totals[key] > 0);
	return (
		<div className={styles.outcomeTotals}>
			<TestOutcomeTokens counts={totals} total />
			{otherOutcomes.length > 0 && (
				<p className={styles.otherOutcomes}>
					{otherOutcomes
						.map(
							({ key, label }) =>
								`${countFormat.format(totals[key])} ${key === "errors" && totals.errors === 1 ? "error" : label.toLowerCase()}`,
						)
						.join(" · ")}
				</p>
			)}
		</div>
	);
}

export function getTestOutcomeScale(
	cards: readonly ManifestCard[],
	diagramCommitSha?: string | null,
): TestOutcomeScale {
	let largestReport = 0;
	for (const card of cards) {
		if (card.__typename !== "HealthCard" || !card.verification) continue;
		const result = currentResult(card.verification, diagramCommitSha);
		if (result) largestReport = Math.max(largestReport, totalTests(result));
	}
	const testsPerBlock =
		TESTS_PER_BLOCK.find((interval) => largestReport <= interval * DEFAULT_AXIS_BLOCKS) ?? 10_000;
	return {
		testsPerBlock,
		axisBlocks: Math.max(DEFAULT_AXIS_BLOCKS, Math.ceil(largestReport / testsPerBlock)),
	};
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
	const [hover, setHover] = useState<{ block: number; x: number; y: number } | null>(null);
	const total = totalTests(counts);
	const runningCount =
		hover !== null && testsPerBlock ? Math.min((hover.block + 1) * testsPerBlock, total) : null;
	return (
		<span className={styles.barContainer}>
			<span
				className={`${styles.distribution} ${testsPerBlock ? styles.segmented : ""}`}
				style={
					testsPerBlock
						? ({ "--test-block-count": total / testsPerBlock } as CSSProperties)
						: undefined
				}
				role={label ? "img" : undefined}
				aria-label={label}
				aria-hidden={!label}
				onPointerMove={
					testsPerBlock
						? (event) => {
								const width = event.currentTarget.clientWidth;
								if (width === 0 || total === 0) return;
								const blocks = total / testsPerBlock;
								const block = Math.floor((Math.max(0, event.nativeEvent.offsetX) * blocks) / width);
								setHover({
									block: Math.min(Math.ceil(blocks) - 1, block),
									x: event.nativeEvent.offsetX,
									y: event.nativeEvent.offsetY,
								});
							}
						: undefined
				}
				onPointerLeave={testsPerBlock ? () => setHover(null) : undefined}
			>
				{outcomes.map(
					({ key, status }) =>
						counts[key] > 0 && (
							<span key={key} data-status={status} style={{ flex: counts[key] }} />
						),
				)}
			</span>
			{runningCount !== null && hover && (
				<span
					className={styles.blockCount}
					role="tooltip"
					style={{ left: hover.x, top: hover.y + 16 }}
				>
					{runningCount.toLocaleString("en-US")}
				</span>
			)}
		</span>
	);
}

export function TestOutcomeChart({
	verifications,
	diagramCommitSha,
	scale,
}: {
	verifications: Verification[];
	diagramCommitSha?: string | null;
	scale: TestOutcomeScale;
}) {
	const { testsPerBlock, axisBlocks } = scale;
	return (
		<figure
			className={styles.outcomeChart}
			aria-label="JUnit Test Summaries"
			style={{ "--test-axis-blocks": axisBlocks } as CSSProperties}
		>
			<figcaption>JUnit Test Summaries</figcaption>
			<ul className={styles.legend} aria-label="Test outcomes legend">
				{outcomes.map(({ key, label, status }) => (
					<li key={key}>
						<i aria-hidden="true" data-status={status} />
						{label}
					</li>
				))}
			</ul>
			<ul className={styles.bars}>
				{verifications.map((verification, index) => {
					const { name } = verification;
					const result = currentResult(verification, diagramCommitSha);
					const label = result
						? outcomes.map(({ key, label }) => `${result[key]} ${label.toLowerCase()}`).join(", ")
						: undefined;
					return (
						<li key={`${name}:${index}`}>
							<div className={styles.chartLabel}>
								<strong>{name} JUnit</strong>
								{result && (
									<small>
										{countFormat.format(result.passing)} passed ·{" "}
										{countFormat.format(result.failing)} failed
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

function TestCaseResult({ test, showSuite = false }: { test: TestCase; showSuite?: boolean }) {
	const context = test.sourcePath ?? test.suite;
	return (
		<details className={styles.testCase}>
			<summary>
				<span className={styles.disclosureIcon} aria-hidden="true">
					<span>+</span>
					<span>−</span>
				</span>
				{showSuite && context && (
					<>
						<Path path={context} /> ·{" "}
					</>
				)}
				<Path path={test.name} />
				<strong>{test.status}</strong>
			</summary>
			<div className={styles.caseResult}>
				{test.sourcePath && !showSuite && (
					<p className={styles.caseDuration}>
						<Path path={test.sourcePath} />
					</p>
				)}
				{test.durationSeconds != null && (
					<p className={styles.caseDuration}>
						<strong>Duration:</strong> <span>{Number(test.durationSeconds.toFixed(3))} s</span>
					</p>
				)}
				<div className={styles.caseOutput}>
					<strong>
						{test.status === "skipped" ? "Skip reason" : "Result output"}
						{test.output && (
							<CopyButton
								value={test.output}
								label={test.status === "skipped" ? "skip reason" : "result output"}
							/>
						)}
					</strong>
					{test.output ? (
						<pre aria-label={test.status === "skipped" ? "Skip reason" : "Test result excerpt"}>
							{test.output}
						</pre>
					) : (
						<p>
							{test.status === "skipped"
								? "No skip reason was recorded for this test."
								: "No result output was recorded for this test."}
						</p>
					)}
				</div>
			</div>
		</details>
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
				const sourcePath = tests[0]?.sourcePath;
				const label =
					sourcePath && tests.every((test) => test.sourcePath === sourcePath)
						? sourcePath
						: suite || "Test suite";
				for (const test of tests) {
					const outcome = outcomes.find(({ status }) => status === test.status);
					if (outcome) counts[outcome.key]++;
				}
				return (
					<details key={suite}>
						<summary>
							<span className={styles.disclosureIcon} aria-hidden="true">
								<span>+</span>
								<span>−</span>
							</span>
							<Path path={label} />
							<small className={styles.suiteCounts}>
								{outcomes
									.filter(({ key }) => counts[key] > 0)
									.map(({ key, label }) => `${counts[key]} ${label.toLowerCase()}`)
									.join(" · ")}
							</small>
							<OutcomeBar
								counts={counts}
								testsPerBlock={10}
								label={`${label}: ${tests.length} tests, 10 tests per block`}
							/>
						</summary>
						<ul>
							{tests.map((test, index) => (
								<li key={index}>
									<TestCaseResult test={test} />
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
	scale,
	diagramCommitSha,
	onShowConnection,
	showReporterCounts = true,
}: {
	verification: Verification;
	scale?: TestOutcomeScale;
	diagramCommitSha?: string | null;
	onShowConnection?: () => void;
	showReporterCounts?: boolean;
}) {
	const { name, connection } = verification;
	const result = currentResult(verification, diagramCommitSha);
	const failed = !!result && (result.failing > 0 || result.errors > 0);
	const orderedCases = [...(result?.cases ?? [])].sort(
		(a, b) =>
			(testStatusOrder.get(a.status) ?? testStatusOrder.size) -
			(testStatusOrder.get(b.status) ?? testStatusOrder.size),
	);
	const failures = orderedCases.filter(
		(test) => test.status === "failed" || test.status === "error",
	);
	const total = result ? totalTests(result) : 0;
	const testsPerBlock =
		scale?.testsPerBlock ??
		TESTS_PER_BLOCK.find((interval) => total <= interval * DEFAULT_AXIS_BLOCKS) ??
		10_000;
	const axisBlocks =
		scale?.axisBlocks ?? Math.max(DEFAULT_AXIS_BLOCKS, Math.ceil(total / testsPerBlock));
	return (
		<section className={contentStyles.panel} aria-label={`${name} JUnit`}>
			<h3>{name} JUnit</h3>
			{result ? (
				<>
					<div className={styles.summary}>
						{showReporterCounts && <TestOutcomeTokens counts={result} />}
						<output>{failed ? "Failed" : result.passing ? "Passed" : "No tests executed"}</output>
					</div>
					<div
						className={styles.reportChart}
						style={{ "--test-axis-blocks": axisBlocks } as CSSProperties}
					>
						<OutcomeBar
							counts={result}
							testsPerBlock={testsPerBlock}
							label={`${total} tests, ${testsPerBlock} tests per block`}
						/>
					</div>
					<ul className={styles.legend}>
						{outcomes.map(({ key, label, status }) => (
							<li key={key}>
								<i aria-hidden="true" data-status={status} />
								{label}{" "}
								{(key === "errors" || key === "skipped") && (
									<strong>{countFormat.format(result[key])}</strong>
								)}
							</li>
						))}
					</ul>
					{failures.length > 0 && (
						<div className={styles.failures}>
							<strong>Needs attention</strong>
							<ul>
								{failures.map((test, index) => (
									<li key={index}>
										<TestCaseResult test={test} showSuite />
									</li>
								))}
							</ul>
						</div>
					)}
					<SuiteResults cases={orderedCases} />
					{failed && connection && onShowConnection && (
						<div className={styles.actions}>
							<button type="button" onClick={onShowConnection}>
								Show failing connection
							</button>
						</div>
					)}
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
