import { useContext, useEffect, useState } from "react";
import { CardType, MetricStatus } from "@/graphql/schema.generated";
import { useTheme } from "@/theme/theme";
import sharedStyles from "./CardContent.module.css";
import { CardCloseButton, CardContentInteractiveContext, CardTitle } from "./CardTitle";
import { cardTypes, type MetricsCardData } from "./cardTypes";
import styles from "./MetricsCard.module.css";
import { PerformanceResults } from "./PerformanceResults";

type Report = MetricsCardData["reports"][number];
type Observation = NonNullable<Report["observation"]>;
type Series = Observation["series"][number];

const { label, icon: MetricsIcon } = cardTypes[CardType.Metrics];
const number = new Intl.NumberFormat(undefined, { maximumSignificantDigits: 6 });
const dateTime = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });
const time = new Intl.DateTimeFormat(undefined, { timeStyle: "medium" });

function formatValue(value: number, unit: string) {
	const formatted = number.format(value);
	if (!unit || unit === "1") return formatted;
	return unit === "%" ? `${formatted}%` : `${formatted} ${unit}`;
}

function MetricTrend({
	series,
	windowStart,
	windowEnd,
	stepSeconds,
}: {
	series: Series;
	windowStart: number;
	windowEnd: number;
	stepSeconds: number;
}) {
	const segments: Array<Array<{ timestamp: number; value: number }>> = [];
	let minimum = Infinity;
	let maximum = -Infinity;
	for (const { timestamp, value } of series.points) {
		if (value == null) continue;
		minimum = Math.min(minimum, value);
		maximum = Math.max(maximum, value);
		const segment = segments.at(-1);
		const previous = segment?.at(-1);
		const point = { timestamp, value };
		if (segment && previous && timestamp - previous.timestamp <= stepSeconds + 0.001) {
			segment.push(point);
		} else {
			segments.push([point]);
		}
	}
	if (segments.length === 0 || windowEnd <= windowStart) return null;

	const x = (timestamp: number) =>
		3 + ((timestamp - windowStart) / (windowEnd - windowStart)) * 114;
	const y = (value: number) =>
		maximum === minimum ? 14 : 25 - ((value - minimum) / (maximum - minimum)) * 22;

	return (
		<svg
			className={styles.trend}
			viewBox="0 0 120 28"
			preserveAspectRatio="none"
			role="img"
			aria-label={`${series.name} trend over the displayed window`}
		>
			{segments.map((segment) =>
				segment.length === 1 ? (
					<circle
						key={segment[0].timestamp}
						cx={x(segment[0].timestamp)}
						cy={y(segment[0].value)}
						r="1.5"
					/>
				) : (
					<polyline
						key={segment[0].timestamp}
						points={segment.map(({ timestamp, value }) => `${x(timestamp)},${y(value)}`).join(" ")}
					/>
				),
			)}
		</svg>
	);
}

function MetricRow({
	series,
	observation,
	stepSeconds,
}: {
	series: Series;
	observation: Observation;
	stepSeconds: number;
}) {
	const { name, upperLimit, unit, status, points } = series;
	const { windowStart, windowEnd } = observation;
	const latest = points.at(-1);
	const value = latest && latest.timestamp >= windowEnd - 0.001 ? latest.value : null;
	const displayValue = value == null ? null : formatValue(value, unit);
	const withinLimit = value != null && upperLimit != null && value <= upperLimit;

	return (
		<li className={styles.metric}>
			<div className={styles.metricHeading}>
				<strong>{name}</strong>
				{status === MetricStatus.Available && displayValue != null && <span>{displayValue}</span>}
			</div>
			{status === MetricStatus.Failed && <span className={styles.note}>Collection failed</span>}
			{status === MetricStatus.Missing && <span className={styles.note}>No samples</span>}
			{status === MetricStatus.Available && (
				<>
					{displayValue == null && <span className={styles.note}>No sample at end of window</span>}
					<MetricTrend
						series={series}
						windowStart={windowStart}
						windowEnd={windowEnd}
						stepSeconds={stepSeconds}
					/>
				</>
			)}
			{upperLimit != null && (
				<span className={styles.note}>
					{status === MetricStatus.Available && value != null
						? withinLimit
							? "Within limit · "
							: "Above limit · "
						: ""}
					≤ {formatValue(upperLimit, unit)}
				</span>
			)}
		</li>
	);
}

function LiveReport({ report, now }: { report: Report; now: number }) {
	const { name, environment, observation, stepSeconds, windowSeconds } = report;
	const observedAt = observation ? new Date(observation.observedAt) : null;
	const stale = observedAt && now - observedAt.getTime() > windowSeconds * 1000;
	const start = observation ? new Date(observation.windowStart * 1000) : null;
	const end = observation ? new Date(observation.windowEnd * 1000) : null;
	const windowFormat = start?.toDateString() === end?.toDateString() ? time : dateTime;

	return (
		<section className={sharedStyles.panel} aria-label={`${name}, ${environment}`}>
			<h3>{name}</h3>
			<p className={styles.metadata}>
				Prometheus · {environment}
				{start && end && (
					<>
						{" · "}
						<time dateTime={start.toISOString()}>{windowFormat.format(start)}</time>
						{"–"}
						<time dateTime={end.toISOString()}>{windowFormat.format(end)}</time>
					</>
				)}
			</p>
			{observation && observedAt ? (
				<>
					<p className={styles.metadata}>
						{stale ? "Stale · " : "Collected "}
						<time dateTime={observation.observedAt} title={`Run ${observation.runId}`}>
							{dateTime.format(observedAt)}
						</time>
					</p>
					<ul className={styles.metrics}>
						{observation.series.map((series) => (
							<MetricRow
								key={series.name}
								series={series}
								observation={observation}
								stepSeconds={stepSeconds}
							/>
						))}
					</ul>
				</>
			) : (
				<p className={styles.metadata}>No metrics collected yet.</p>
			)}
		</section>
	);
}

export function MetricsCard({
	reports,
	performance,
	diagramCommitSha,
}: Pick<MetricsCardData, "reports" | "performance"> & { diagramCommitSha?: string | null }) {
	const interactive = useContext(CardContentInteractiveContext);
	const { isDarkDiagram } = useTheme();
	const [now, setNow] = useState(() => Date.now());
	const hasLiveObservations = reports.some((report) => report.observation != null);
	useEffect(() => {
		if (!hasLiveObservations) return;
		const tick = window.setInterval(() => setNow(Date.now()), 15_000);
		return () => window.clearInterval(tick);
	}, [hasLiveObservations]);

	return (
		<article className={sharedStyles.card} aria-label={label}>
			<header className={sharedStyles.header}>
				<CardTitle>
					<MetricsIcon aria-hidden="true" />
					{label}
				</CardTitle>
				<CardCloseButton />
			</header>
			<div
				className={isDarkDiagram ? `${sharedStyles.sections} dark` : sharedStyles.sections}
				inert={!interactive}
			>
				{reports.map((report) => (
					<LiveReport key={report.name} report={report} now={now} />
				))}
				{performance && (
					<PerformanceResults
						title="k6 load test"
						performance={performance}
						diagramCommitSha={diagramCommitSha}
						runId={performance.result?.runId}
					/>
				)}
				{reports.length === 0 && !performance && (
					<p className={sharedStyles.empty}>No metrics configured.</p>
				)}
			</div>
		</article>
	);
}
