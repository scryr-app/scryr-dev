import { Shield } from "lucide-react";
import { useContext } from "react";
import type { VulnerabilitiesCardData } from "./cardTypes";
import { SecuritySeverity } from "@/graphql/schema.generated";
import contentStyles from "./CardContent.module.css";
import { CardCloseButton, CardContentInteractiveContext, CardTitle } from "./CardTitle";
import { EvidenceLink } from "./EvidenceLink";
import styles from "./SecurityCard.module.css";

type Security = NonNullable<VulnerabilitiesCardData["security"]>;

interface VulnerabilitiesCardProps {
	security?: Security | null;
	diagramCommitSha?: string | null;
	owner?: string;
}

const severityOrder: readonly string[] = [
	SecuritySeverity.Critical,
	SecuritySeverity.High,
	SecuritySeverity.Medium,
	SecuritySeverity.Low,
	SecuritySeverity.Unknown,
];
const fullCommitSha = /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/i;

export function VulnerabilitiesCard({
	security,
	diagramCommitSha,
	owner,
}: VulnerabilitiesCardProps) {
	const interactive = useContext(CardContentInteractiveContext);
	const { name, result } = security ?? {};
	const diagramCommit = diagramCommitSha ?? "";
	const hasDiagramCommit = fullCommitSha.test(diagramCommit);
	const differentCommit =
		result && hasDiagramCommit && diagramCommit.toLowerCase() !== result.commitSha.toLowerCase();
	const findings =
		result && !differentCommit
			? [...result.findings].sort(
					(a, b) => severityOrder.indexOf(a.severity) - severityOrder.indexOf(b.severity),
				)
			: [];

	let status = "No scan collected";
	if (differentCommit) {
		status = "No scan for this commit";
	} else if (result) {
		status = findings.length === 0 ? "No vulnerabilities reported" : "Vulnerabilities reported";
	}

	return (
		<article className={contentStyles.card} aria-label="Vulnerabilities">
			<header className={contentStyles.header}>
				<CardTitle>
					<Shield aria-hidden="true" />
					Vulnerabilities
				</CardTitle>
				<CardCloseButton />
			</header>
			<section className={contentStyles.panel} aria-label="Dependency scan" inert={!interactive}>
				<h3>Dependency scan</h3>
				<p className={styles.summary}>
					<strong>{name}</strong>
					<output>{status}</output>
				</p>
				{(result || owner) && (
					<dl className={styles.facts}>
						{owner && (
							<>
								<dt>Owner</dt>
								<dd>{owner}</dd>
							</>
						)}
						{result && (
							<>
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
								<dt>Scanned commit</dt>
								<dd>
									<code>{result.commitSha}</code>
								</dd>
								<dt>Scanned at</dt>
								<dd>
									<time dateTime={result.observedAt}>{result.observedAt}</time>
								</dd>
							</>
						)}
					</dl>
				)}
				{result && !hasDiagramCommit && <p className={styles.note}>Diagram commit unavailable.</p>}
				{findings.length > 0 && (
					<ul className={styles.findings} aria-label="Vulnerabilities">
						{findings.map((finding) => (
							<li
								key={JSON.stringify([
									finding.target,
									finding.id,
									finding.packageName,
									finding.installedVersion,
								])}
							>
								<p className={styles.summary}>
									<strong>{finding.id}</strong>
									<span className={styles.severity}>{finding.severity.toLowerCase()}</span>
								</p>
								<p className={styles.package}>
									{finding.packageName} <code>{finding.installedVersion}</code>
								</p>
								<p className={styles.note}>{finding.target}</p>
								<p className={styles.note}>
									{finding.fixedVersion ? (
										<>
											Fixed in <code>{finding.fixedVersion}</code>
										</>
									) : (
										"No fixed version reported"
									)}
								</p>
							</li>
						))}
					</ul>
				)}
				{result?.reportUrl && (
					<p className={contentStyles.links}>
						<EvidenceLink url={result.reportUrl}>Open scan run</EvidenceLink>
					</p>
				)}
			</section>
		</article>
	);
}
