import { Download, Shield } from "lucide-react";
import { useContext, useId, useState } from "react";
import { createPortal } from "react-dom";
import { graphqlFetcher } from "@/graphql/client";
import {
	ExportSecurityReportDocument,
	type ExportSecurityReportQuery,
	type ExportSecurityReportQueryVariables,
} from "@/graphql/generated";
import { Path } from "@/components/Path";
import type { VulnerabilitiesCardData } from "./cardTypes";
import { SecuritySeverity } from "@/graphql/schema.generated";
import contentStyles from "./CardContent.module.css";
import { CardCloseButton, CardContentInteractiveContext, CardTitle } from "./CardTitle";
import { EvidenceLink } from "./EvidenceLink";
import styles from "./SecurityCard.module.css";

type Security = VulnerabilitiesCardData["reports"][number];

interface VulnerabilitiesCardProps {
	reports: readonly Security[];
	diagramCommitSha?: string | null;
}

const severityOrder: readonly string[] = [
	SecuritySeverity.Critical,
	SecuritySeverity.High,
	SecuritySeverity.Medium,
	SecuritySeverity.Low,
	SecuritySeverity.Unknown,
];
const fullCommitSha = /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/i;

const sourceLabels: Record<string, string> = {
	trivy: "Trivy",
	sarif: "SARIF",
	cyclonedx: "CycloneDX",
	spdx: "SPDX",
	"github-dependabot": "GitHub Dependabot",
	"github-code-scanning": "GitHub code scanning",
};

function isDifferentCommit(report: Security, diagramCommitSha?: string | null) {
	const scan = report.result?.commitSha;
	return !!(
		scan &&
		diagramCommitSha &&
		fullCommitSha.test(diagramCommitSha) &&
		diagramCommitSha.toLowerCase() !== scan.toLowerCase()
	);
}

export function VulnerabilitiesCard({ reports, diagramCommitSha }: VulnerabilitiesCardProps) {
	const interactive = useContext(CardContentInteractiveContext);
	const current = reports.filter(
		(report) => report.result && !isDifferentCommit(report, diagramCommitSha),
	);
	const total = current.reduce((count, report) => count + (report.result?.findings.length ?? 0), 0);
	return (
		<article className={contentStyles.card} aria-label="Vulnerabilities">
			<header className={contentStyles.header}>
				<CardTitle>
					<Shield aria-hidden="true" />
					Vulnerabilities
				</CardTitle>
				<CardCloseButton />
			</header>
			{current.length > 0 && (
				<section
					className={`${contentStyles.panel} ${styles.summaryPanel}`}
					aria-label="Severity summary"
				>
					<h3>Severity summary</h3>
					<p>
						{total} {total === 1 ? "finding" : "findings"} across {current.length}{" "}
						{current.length === 1 ? "report" : "reports"}
					</p>
					{total > 0 && (
						<div className={styles.scroller}>
							<FindingsSummary reports={current} />
						</div>
					)}
				</section>
			)}
			{reports.length === 0 && <output>No scan collected</output>}
			{reports.map((report) => (
				<SecurityReport
					key={JSON.stringify([report.source, report.name])}
					report={report}
					diagramCommitSha={diagramCommitSha}
					interactive={interactive}
				/>
			))}
		</article>
	);
}

type Finding = NonNullable<Security["result"]>["findings"][number];

type Contributions = Map<string, number>;

function SummaryValue({
	label,
	value,
	reports,
}: {
	label: string;
	value: string | number;
	reports: Contributions;
}) {
	const id = useId();
	const [anchor, setAnchor] = useState<DOMRect | null>(null);
	function show(element: HTMLElement) {
		setAnchor(element.getBoundingClientRect());
	}
	return (
		<>
			<button
				type="button"
				className={styles.summaryValue}
				aria-label={label}
				aria-describedby={anchor ? id : undefined}
				onPointerEnter={(e) => show(e.currentTarget)}
				onPointerLeave={() => setAnchor(null)}
				onFocus={(e) => show(e.currentTarget)}
				onBlur={() => setAnchor(null)}
				onClick={(e) => show(e.currentTarget)}
				onKeyDown={(e) => {
					if (e.key === "Escape") setAnchor(null);
				}}
			>
				{value}
			</button>
			{anchor &&
				createPortal(
					<div
						role="tooltip"
						id={id}
						className={styles.reportTooltip}
						style={{
							left: Math.max(4, Math.min(anchor.left, window.innerWidth - 264)),
							...(anchor.bottom < window.innerHeight / 2
								? { top: anchor.bottom + 4 }
								: { bottom: window.innerHeight - anchor.top + 4 }),
						}}
					>
						{Array.from(reports, ([name, count]) => (
							<div key={name}>
								{name} · {count} {count === 1 ? "finding" : "findings"}
							</div>
						))}
					</div>,
					document.body,
				)}
		</>
	);
}

function FindingsSummary({ reports }: { reports: Security[] }) {
	const targets = new Map<
		string,
		{ reports: Contributions; severities: Map<string, Contributions> }
	>();
	for (const report of reports) {
		for (const { target, severity } of report.result?.findings ?? []) {
			const row = targets.get(target) ?? {
				reports: new Map(),
				severities: new Map<string, Contributions>(),
			};
			const counts = row.severities.get(severity) ?? new Map<string, number>();
			row.reports.set(report.name, (row.reports.get(report.name) ?? 0) + 1);
			counts.set(report.name, (counts.get(report.name) ?? 0) + 1);
			row.severities.set(severity, counts);
			targets.set(target, row);
		}
	}
	return (
		<table className={styles.matrix} aria-label="Findings by target and severity">
			<thead>
				<tr>
					<th scope="col">Target</th>
					{severityOrder.map((severity) => (
						<th scope="col" key={severity}>
							{severity === SecuritySeverity.Unknown ? "Unrated" : severity.toLowerCase()}
						</th>
					))}
				</tr>
			</thead>
			<tbody>
				{Array.from(targets, ([target, row]) => (
					<tr key={target}>
						<th scope="row">
							<SummaryValue
								label={target || "Unspecified"}
								value={target || "Unspecified"}
								reports={row.reports}
							/>
						</th>
						{severityOrder.map((severity) => {
							const contributions = row.severities.get(severity);
							const count = contributions
								? Array.from(contributions.values()).reduce((a, b) => a + b, 0)
								: 0;
							return (
								<td key={severity} data-severity={contributions ? severity : undefined}>
									{contributions ? (
										<SummaryValue
											label={`${target || "Unspecified"}, ${severity === SecuritySeverity.Unknown ? "unrated" : severity.toLowerCase()}, ${count}`}
											value={count}
											reports={contributions}
										/>
									) : (
										<span>–</span>
									)}
								</td>
							);
						})}
					</tr>
				))}
			</tbody>
		</table>
	);
}

const findingColumns = [
	["id", "Finding ID"],
	["severity", "Severity"],
	["packageName", "Package"],
	["target", "Target"],
	["installedVersion", "Installed"],
	["fixedVersion", "Fixed in"],
	["affectedVersions", "Affected versions"],
	["message", "Description"],
] as const;

function ExportReport({ id, name, source }: { id?: string | null; name: string; source: string }) {
	const [loading, setLoading] = useState(false);
	const [error, setError] = useState("");
	async function download() {
		if (!id) return;
		setLoading(true);
		setError("");
		try {
			const { rawSecurityReport } = await graphqlFetcher<
				ExportSecurityReportQuery,
				ExportSecurityReportQueryVariables
			>(ExportSecurityReportDocument, { id })();
			if (rawSecurityReport == null) throw new Error("Original report unavailable.");
			const url = URL.createObjectURL(new Blob([rawSecurityReport], { type: "application/json" }));
			const link = document.createElement("a");
			link.href = url;
			link.download = `${name.replace(/[^a-zA-Z0-9._-]/g, "_")}.${source === "sarif" ? "sarif" : "json"}`;
			link.click();
			window.setTimeout(() => URL.revokeObjectURL(url), 1000);
		} catch (cause) {
			setError(cause instanceof Error ? cause.message : "Export failed.");
		} finally {
			setLoading(false);
		}
	}
	return (
		<>
			<button
				type="button"
				className={styles.download}
				onClick={download}
				disabled={!id || loading}
				aria-label={`Download raw report for ${name}`}
				aria-busy={loading}
				title={id ? `Download raw report for ${name}` : "Original report unavailable for this scan"}
			>
				<Download size={16} aria-hidden="true" />
			</button>
			{!id && <small>Original report unavailable for this scan.</small>}
			{error && <p role="alert">{error}</p>}
		</>
	);
}

function FindingsTable({ findings, report }: { findings: Finding[]; report: Security }) {
	return (
		<section className={styles.section}>
			<div className={styles.findingsSection}>
				<details>
					<summary>Individual findings ({findings.length})</summary>
					<div className={styles.scroller}>
						<table className={styles.details} aria-label="Vulnerabilities">
							<thead>
								<tr>
									{findingColumns.map(([field, label]) => (
										<th scope="col" key={field}>
											{label}
										</th>
									))}
								</tr>
							</thead>
							<tbody>
								{findings.map((finding, index) => (
									<tr
										key={JSON.stringify([finding.id, finding.target, finding.packageName, index])}
									>
										{findingColumns.map(([field]) => {
											const value =
												field === "severity" ? finding.severity.toLowerCase() : finding[field];
											return <td key={field}>{value ? <Path path={value} /> : "–"}</td>;
										})}
									</tr>
								))}
							</tbody>
						</table>
					</div>
				</details>
				<ExportReport id={report.result?.rawReportId} name={report.name} source={report.source} />
			</div>
		</section>
	);
}

function SecurityReport({
	report,
	diagramCommitSha,
	interactive,
}: {
	report: Security;
	diagramCommitSha?: string | null;
	interactive: boolean;
}) {
	const { name, source, result } = report;
	const github = source.startsWith("github-");
	const sourceLabel = sourceLabels[source] ?? source;
	const scanCommit = result?.commitSha;
	const diagramCommit = diagramCommitSha ?? "";
	const hasDiagramCommit = fullCommitSha.test(diagramCommit);
	const differentCommit = isDifferentCommit(report, diagramCommitSha);
	const findings =
		result && !differentCommit
			? [...result.findings].sort(
					(a, b) => severityOrder.indexOf(a.severity) - severityOrder.indexOf(b.severity),
				)
			: [];

	let status = github ? "No alerts collected" : "No scan collected";
	if (differentCommit) {
		status = "No scan for this commit";
	} else if (result) {
		status = findings.length === 0 ? "No vulnerabilities reported" : "";
	}

	return (
		<section
			className={`${contentStyles.panel} ${styles.report}`}
			aria-label={name}
			inert={!interactive}
		>
			<h3>
				{["sarif", "cyclonedx", "spdx"].includes(source) ? `${name} · ${sourceLabel}` : sourceLabel}
			</h3>
			<section className={styles.section}>
				<h4>{github ? "Collection details" : "Scan details"}</h4>
				<dl className={styles.facts}>
					<dt>Report name</dt>
					<dd>{name}</dd>
				</dl>
				{status && <output>{status}</output>}
				{result && (
					<>
						<dl className={styles.facts}>
							{result.target && (
								<>
									<dt>Target</dt>
									<dd>{result.target}</dd>
								</>
							)}
							{result.imageDigest && (
								<>
									<dt>Image digest</dt>
									<dd>
										<code>{result.imageDigest}</code>
									</dd>
								</>
							)}
							{scanCommit && (
								<>
									<dt>Scanned commit</dt>
									<dd>
										<code>{scanCommit}</code>
									</dd>
								</>
							)}
							<dt>{github ? "Collected at" : "Scanned at"}</dt>
							<dd>
								<time dateTime={result.observedAt}>{result.observedAt}</time>
							</dd>
						</dl>
						{scanCommit && !hasDiagramCommit && (
							<p className={styles.note}>Diagram commit unavailable.</p>
						)}
						{result?.reportUrl && (
							<p className={contentStyles.links}>
								<EvidenceLink url={result.reportUrl}>
									{github ? "Open GitHub alerts" : "Open scan run"}
								</EvidenceLink>
							</p>
						)}
					</>
				)}
			</section>
			{result && !differentCommit && <FindingsTable findings={findings} report={report} />}
		</section>
	);
}
