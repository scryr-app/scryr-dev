import { type MouseEvent, useContext, useEffect, useId, useState } from "react";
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
type TimeRange = { start: number; end: number };

const { label, icon: MetricsIcon } = cardTypes[CardType.Metrics];
const number = new Intl.NumberFormat(undefined, { maximumSignificantDigits: 6 });
const dateTime = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });
const time = new Intl.DateTimeFormat(undefined, { timeStyle: "medium" });
const axisTime = new Intl.DateTimeFormat(undefined, {
	hour: "numeric",
	minute: "2-digit",
	second: "2-digit",
});
const countUnits = new Map([
	["backend", "backends"],
	["block", "blocks"],
	["client", "clients"],
	["command", "commands"],
	["commit", "commits"],
	["key", "keys"],
	["request", "requests"],
	["rollback", "rollbacks"],
]);

function timeRange(reports: readonly Report[]): TimeRange | null {
	let start = Infinity;
	let end = -Infinity;
	for (const { observation } of reports) {
		if (!observation || observation.windowEnd <= observation.windowStart) continue;
		start = Math.min(start, observation.windowStart);
		end = Math.max(end, observation.windowEnd);
	}
	return start < end ? { start, end } : null;
}

function closestPoint(series: Series, timestamp: number, stepSeconds: number) {
	let best = stepSeconds / 2 + 0.001;
	let closest: Series["points"][number] | undefined;
	for (const point of series.points) {
		const distance = Math.abs(point.timestamp - timestamp);
		if (distance >= best) continue;
		best = distance;
		closest = point;
	}
	return closest;
}

function formatValue(value: number, unit: string) {
	const formatted = number.format(value);
	if (!unit || unit === "1") return formatted;
	const annotation = /^\{([^{}]+)\}(\/[^{}]+)?$/.exec(unit);
	if (annotation) {
		const [, label, denominator = ""] = annotation;
		const noun = Math.abs(value) === 1 ? label : (countUnits.get(label) ?? label);
		return `${formatted} ${noun}${denominator}`;
	}
	return unit === "%" ? `${formatted}%` : `${formatted} ${unit}`;
}

function MetricTrend({
	series,
	range,
	stepSeconds,
	highlightedTime,
	sample,
	onHighlight,
	onSelect,
}: {
	series: Series;
	range: TimeRange;
	stepSeconds: number;
	highlightedTime: number | null;
	sample?: Series["points"][number];
	onHighlight: (timestamp: number) => void;
	onSelect: (timestamp: number | null) => void;
}) {
	const timeHelpId = useId();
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
	if (segments.length === 0) return null;

	const x = (timestamp: number) => ((timestamp - range.start) / (range.end - range.start)) * 120;
	const y = (value: number) =>
		maximum === minimum ? 14 : 25 - ((value - minimum) / (maximum - minimum)) * 22;
	const snap = (timestamp: number) =>
		closestPoint(series, timestamp, stepSeconds)?.timestamp ?? Math.round(timestamp);
	const pointerTime = (event: MouseEvent<SVGSVGElement>) => {
		const width = event.currentTarget.clientWidth;
		if (!width) return null;
		const fraction = Math.max(0, Math.min(1, event.nativeEvent.offsetX / width));
		return snap(range.start + fraction * (range.end - range.start));
	};

	return (
		<svg
			className={styles.trend}
			data-connection-hover-ignore
			viewBox="0 0 120 28"
			preserveAspectRatio="none"
			role="img"
			aria-label={`${series.name} trend over the displayed window`}
			aria-describedby={timeHelpId}
			tabIndex={0}
			onPointerMove={(event) => {
				const timestamp = pointerTime(event);
				if (timestamp != null) onHighlight(timestamp);
			}}
			onClick={(event) => onSelect(pointerTime(event))}
			onKeyDown={(event) => {
				const current = highlightedTime ?? range.end;
				let timestamp: number | null;
				switch (event.key) {
					case "ArrowLeft":
						timestamp = Math.max(range.start, current - stepSeconds);
						break;
					case "ArrowRight":
						timestamp = Math.min(range.end, current + stepSeconds);
						break;
					case "Home":
						timestamp = range.start;
						break;
					case "End":
						timestamp = range.end;
						break;
					case "Escape":
						if (highlightedTime == null) return;
						timestamp = null;
						break;
					default:
						return;
				}
				event.preventDefault();
				event.stopPropagation();
				onSelect(timestamp == null ? null : snap(timestamp));
			}}
		>
			<desc id={timeHelpId}>
				Click or use the arrow keys to select a time across charts. Press Escape to clear it.
			</desc>
			<rect className={styles.plotBorder} x="0.5" y="0.5" width="119" height="27" rx="2" />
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
			{highlightedTime != null && (
				<line className={styles.cursor} x1={x(highlightedTime)} x2={x(highlightedTime)} y2="28" />
			)}
			{sample?.value != null && <circle cx={x(sample.timestamp)} cy={y(sample.value)} r="2" />}
		</svg>
	);
}

function MetricRow({
	series,
	observation,
	stepSeconds,
	range,
	highlightedTime,
	onHighlight,
	onSelect,
}: {
	series: Series;
	observation: Observation;
	stepSeconds: number;
	range: TimeRange | null;
	highlightedTime: number | null;
	onHighlight: (timestamp: number) => void;
	onSelect: (timestamp: number | null) => void;
}) {
	const { name, upperLimit, unit, status, points } = series;
	const { windowStart, windowEnd } = observation;
	const latest = points.at(-1);
	const sample =
		highlightedTime != null && highlightedTime >= windowStart && highlightedTime <= windowEnd
			? closestPoint(series, highlightedTime, stepSeconds)
			: undefined;
	const endValue = latest && latest.timestamp >= windowEnd - 0.001 ? latest.value : null;
	const value = highlightedTime == null ? endValue : sample?.value;
	const displayValue = value == null ? null : formatValue(value, unit);
	const withinLimit = value != null && upperLimit != null && value <= upperLimit;

	return (
		<li className={styles.metric}>
			<div className={styles.metricHeading}>
				<strong>{name}</strong>
				{status === MetricStatus.Available && (displayValue != null || highlightedTime != null) && (
					<span className={displayValue == null ? styles.note : styles.value}>
						{displayValue ?? "No sample"}
					</span>
				)}
				{status === MetricStatus.Failed && <span className={styles.note}>Collection failed</span>}
				{status === MetricStatus.Missing && <span className={styles.note}>No samples</span>}
				{status === MetricStatus.Available && highlightedTime == null && displayValue == null && (
					<span className={styles.note}>No sample at end of window</span>
				)}
			</div>
			{status === MetricStatus.Available && range && (
				<>
					<MetricTrend
						series={series}
						range={range}
						stepSeconds={stepSeconds}
						highlightedTime={highlightedTime}
						sample={sample}
						onHighlight={onHighlight}
						onSelect={onSelect}
					/>
					<MetricTimeAxis range={range} />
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

function MetricTimeAxis({ range }: { range: TimeRange }) {
	return (
		<div className={styles.timeAxis} aria-label="Time axis">
			{[range.start, (range.start + range.end) / 2, range.end].map((timestamp) => (
				<time key={timestamp} dateTime={new Date(timestamp * 1000).toISOString()}>
					{axisTime.format(timestamp * 1000)}
				</time>
			))}
		</div>
	);
}

function LiveReport({
	report,
	now,
	range,
	highlightedTime,
	onHighlight,
	onSelect,
}: {
	report: Report;
	now: number;
	range: TimeRange | null;
	highlightedTime: number | null;
	onHighlight: (timestamp: number) => void;
	onSelect: (timestamp: number | null) => void;
}) {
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
								range={range}
								highlightedTime={highlightedTime}
								onHighlight={onHighlight}
								onSelect={onSelect}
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
	const [cursorTime, setCursorTime] = useState<number | null>(null);
	const [selectedTime, setSelectedTime] = useState<number | null>(null);
	const range = timeRange(reports);
	const inRange = (timestamp: number | null) =>
		timestamp != null && range && timestamp >= range.start && timestamp <= range.end;
	const highlightedTime = inRange(cursorTime)
		? cursorTime
		: inRange(selectedTime)
			? selectedTime
			: null;
	const selectTime = (timestamp: number | null) => {
		setCursorTime(null);
		setSelectedTime(timestamp);
	};
	const hasLiveObservations = reports.some((report) => report.observation != null);
	useEffect(() => {
		if (!hasLiveObservations) return;
		const tick = window.setInterval(() => setNow(Date.now()), 15_000);
		return () => window.clearInterval(tick);
	}, [hasLiveObservations]);

	return (
		<article className={sharedStyles.card} aria-label={label}>
			<header className={sharedStyles.header}>
				<CardTitle icon={<MetricsIcon aria-hidden="true" />}>{label}</CardTitle>
				<CardCloseButton />
			</header>
			{range && (
				<div className={styles.highlightedTime}>
					{highlightedTime != null && (
						<>
							<span>Highlighted time</span>
							<time dateTime={new Date(highlightedTime * 1000).toISOString()}>
								{time.format(highlightedTime * 1000)}
							</time>
						</>
					)}
					{interactive && inRange(selectedTime) && (
						<button type="button" onClick={() => selectTime(null)}>
							Clear selection
						</button>
					)}
				</div>
			)}
			<div
				className={isDarkDiagram ? `${sharedStyles.sections} dark` : sharedStyles.sections}
				inert={!interactive}
				onPointerLeave={() => setCursorTime(null)}
			>
				{reports.map((report) => (
					<LiveReport
						key={report.name}
						report={report}
						now={now}
						range={range}
						highlightedTime={highlightedTime}
						onHighlight={setCursorTime}
						onSelect={selectTime}
					/>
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
