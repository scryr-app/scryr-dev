import { CardCloseButton, CardContentInteractiveContext, CardTitle } from "./CardTitle";
import { Activity, Info, Users } from "lucide-react";
import { type ReactNode, useContext } from "react";
import type { BlockLink } from "@/block/Block";
import { getClassificationMetadata } from "./ClassificationIcons";
import { LogosDictionary } from "./LogosDictionary";
import { MarkdownDescription } from "./MarkdownDescription";
import styles from "./CardContent.module.css";
import infoStyles from "./InfoCard.module.css";

// Let the browser render complete SVG files, including gradients, masks and filters.
const assets = import.meta.glob<string>("../icons/*.svg", {
	eager: true,
	import: "default",
	query: "?url",
});

function normalize(value: string) {
	return (value.split(".").pop() ?? value)
		.trim()
		.toLowerCase()
		.replace(/[\s-]+/g, "_");
}

function safeUrl(value: string | null | undefined): string | undefined {
	if (!value) return undefined;
	try {
		const url = new URL(value);
		return url.protocol === "https:" || url.protocol === "http:" ? url.href : undefined;
	} catch {
		return undefined;
	}
}

type TechnologyLogo = {
	value: string;
	label: string;
	source: string;
	url?: string;
};

function technologyLogos(values: string[]): TechnologyLogo[] {
	const unique = new Set(values.map((value) => value.trim()).filter(Boolean));
	return Array.from(unique).flatMap((value) => {
		const key = normalize(value);
		const metadata = LogosDictionary[key] ?? LogosDictionary[`iac_${key}`];
		const source = metadata?.iconFile ? assets[`../icons/${metadata.iconFile}`] : undefined;
		if (!source) return [];

		const label =
			metadata.label ??
			key
				.replace(/^(auth|iac)_/, "")
				.split("_")
				.filter(Boolean)
				.map((part) => part[0].toUpperCase() + part.slice(1))
				.join(" ");
		return [{ value, label, source, url: safeUrl(metadata.docUrl) }];
	});
}

function Technology({ label, source, url }: TechnologyLogo) {
	const logo = (
		<img src={source} alt="" className={`${styles.technologyIcon} ${infoStyles.technologyIcon}`} />
	);
	return url ? (
		<a
			className={styles.chip}
			href={url}
			title={label}
			aria-label={label}
			target="_blank"
			rel="noopener noreferrer"
		>
			{logo}
		</a>
	) : (
		<span className={styles.chip} title={label} role="img" aria-label={label}>
			{logo}
		</span>
	);
}

function TechnologyList({ logos }: { logos: TechnologyLogo[] }) {
	return (
		<ul className={styles.chips}>
			{logos.map((logo) => (
				<li key={logo.value}>
					<Technology {...logo} />
				</li>
			))}
		</ul>
	);
}

function Panel({
	title,
	icon,
	children,
}: {
	title: string;
	icon?: ReactNode;
	children: ReactNode;
}) {
	return (
		<section className={styles.panel} aria-label={title}>
			<h3>
				{icon}
				{title}
			</h3>
			{children}
		</section>
	);
}

export interface InfoCardProps {
	/** Block classification used for architecture visualization */
	classification?: string;
	/** GitHub-flavored Markdown description, serialized as text by the SDK. */
	description?: string;
	/** Semver string e.g. "1.2.3" */
	version?: string;
	/** Programming languages in use */
	languages?: string[];
	/** Web frameworks in use */
	frameworks?: string[];
	/** Owners responsible for this service */
	owners?: string;
	/** Monitoring, tracing, and log aggregation tools */
	metricTools?: string[];
	/** Named links to documentation */
	docs?: BlockLink[];
	/** Named links to websites */
	website?: BlockLink[];
}

/** Ordinary React content; CardSurface owns its size, theme and 3D placement. */
export function InfoCard({
	classification,
	description,
	version,
	languages = [],
	frameworks = [],
	owners,
	metricTools = [],
	docs = [],
	website = [],
}: InfoCardProps) {
	const info = classification ? getClassificationMetadata(classification) : undefined;
	const ClassificationIcon = info?.icon;
	const stack = technologyLogos([...languages, ...frameworks]);
	const operations = technologyLogos(metricTools);
	const externalLinks = [
		...docs.map((link) => ({
			label: link.siteName?.trim() || "Docs",
			url: safeUrl(link.httpUrl),
		})),
		...website.map((link) => ({
			label: link.siteName?.trim() || "Website",
			url: safeUrl(link.httpUrl),
		})),
	].filter((link): link is { label: string; url: string } => Boolean(link.url));
	const hasDetails = Boolean(
		description?.trim() || version || info || owners || externalLinks.length,
	);

	return (
		<article className={`${styles.card} ${infoStyles.card}`} aria-label="Service information">
			<header className={styles.header}>
				<CardTitle icon={<Info aria-hidden="true" />}>Info</CardTitle>
				<CardCloseButton />
			</header>
			<div
				inert={!useContext(CardContentInteractiveContext)}
				className={`${styles.sections} ${infoStyles.sections}`}
				data-columns={hasDetails && (stack.length > 0 || operations.length > 0) ? "two" : "one"}
			>
				{hasDetails && (
					<section
						className={`${styles.panel} ${styles.serviceDetails} ${infoStyles.serviceDetails}`}
						aria-label="Service details"
					>
						{description?.trim() && (
							<MarkdownDescription key={description} source={description.trim()} />
						)}
						{(info || version || owners) && (
							<dl className={`${styles.metadata} ${infoStyles.metadata}`}>
								{version && (
									<div className={styles.chip}>
										<dt className={styles.caption}>Version</dt>
										<dd className={styles.metadataValue}>v{version}</dd>
									</div>
								)}
								{info && ClassificationIcon && (
									<div className={styles.chip}>
										<dt className={styles.caption}>Type</dt>
										<dd className={styles.metadataValue}>
											<ClassificationIcon style={{ width: "1em", height: "1em" }} />
											<span>{info.label}</span>
										</dd>
									</div>
								)}
								{owners && (
									<div className={styles.chip}>
										<dt className={styles.caption}>Owner</dt>
										<dd className={styles.metadataValue}>
											<Users size="1em" aria-hidden="true" />
											<span>{owners}</span>
										</dd>
									</div>
								)}
							</dl>
						)}
						{externalLinks.length > 0 && (
							<nav className={styles.links} aria-label="Service resources">
								{externalLinks.map(({ label, url }, index) => (
									<a key={`${url}-${index}`} href={url} target="_blank" rel="noopener noreferrer">
										{label}
									</a>
								))}
							</nav>
						)}
					</section>
				)}
				{(stack.length > 0 || operations.length > 0) && (
					<div className={`${styles.technicalPanels} ${infoStyles.technicalPanels}`}>
						{stack.length > 0 && (
							<Panel title="Stack">
								<TechnologyList logos={stack} />
							</Panel>
						)}
						{operations.length > 0 && (
							<Panel title="Metric tools" icon={<Activity aria-hidden="true" />}>
								<TechnologyList logos={operations} />
							</Panel>
						)}
					</div>
				)}
			</div>
			{!hasDetails && stack.length === 0 && operations.length === 0 && (
				<p className={styles.empty}>No service details provided.</p>
			)}
		</article>
	);
}
