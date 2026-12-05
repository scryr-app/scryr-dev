import { Box, SlidersHorizontal, Layers2, Settings2, Rocket, KeyRound } from "lucide-react";
import { useContext } from "react";
import styles from "./CardContent.module.css";
import { CardCloseButton, CardContentInteractiveContext, CardTitle } from "./CardTitle";
import type { SettingCardData } from "./cardTypes";

type Variable = SettingCardData["settings"]["variables"][number];

function VariableTrace({ variable }: { variable: Variable }) {
	const { name, environment, sources } = variable;
	const byValue = new Map<string, Variable["sources"]>();
	for (const source of sources) {
		const group = byValue.get(source.value);
		if (group) group.push(source);
		else byValue.set(source.value, [source]);
	}
	return (
		<li className={styles.variableTrace}>
			<header className={styles.traceRoot}>
				<SlidersHorizontal size={15} aria-hidden="true" />
				<strong>
					<code>{name}</code>
				</strong>
				<span>{environment}</span>
			</header>
			<ul className={styles.valueBranches} aria-label={`Values for ${name}`}>
				{Array.from(byValue, ([value, layers]) => (
					<li key={value} className={styles.valueBranch}>
						<div className={styles.traceValue}>
							{value === "" ? <em>Empty string</em> : <code>{value}</code>}
						</div>
						<ul className={styles.sourceBranches} aria-label="Source layers">
							{layers.map(({ layer, sourceName, observedAt }) => (
								<li key={JSON.stringify([layer, sourceName])} title={observedAt}>
									<Layers2 size={13} aria-hidden="true" />
									<span>
										{layer}
										{sourceName !== name && (
											<>
												{" "}
												· <code>{sourceName}</code>
											</>
										)}
									</span>
								</li>
							))}
						</ul>
					</li>
				))}
			</ul>
		</li>
	);
}

export function SettingCard({
	settings,
	blockName,
	targets = [],
	deployments = [],
}: Pick<SettingCardData, "settings"> & {
	blockName: string;
	targets?: readonly string[];
	deployments?: readonly { environment: string; id: string; status: string; createdAt: string }[];
}) {
	const interactive = useContext(CardContentInteractiveContext);
	const { variables, secretNames, uncollectedLayers } = settings;

	const latest = new Map<string, (typeof deployments)[number]>();
	for (const deployment of deployments) {
		const current = latest.get(deployment.environment);
		if (!current || Date.parse(deployment.createdAt) > Date.parse(current.createdAt))
			latest.set(deployment.environment, deployment);
	}
	const declared = targets.filter((target) => target.toLowerCase() !== "unknown");

	return (
		<article className={styles.card} aria-label="Setting">
			<header className={styles.header}>
				<CardTitle>
					<Settings2 aria-hidden="true" />
					Setting
				</CardTitle>
				<CardCloseButton />
			</header>
			<div className={styles.sections} inert={!interactive}>
				<div className={styles.panel}>
					<div className={styles.traceDestination}>
						<Box size={15} aria-hidden="true" />
						{blockName}
					</div>
					<div className={styles.blockBranches}>
						<section aria-label="Deployments">
							<h3>
								<Rocket size={15} aria-hidden="true" />
								Deployments
							</h3>
							{declared.length > 0 && (
								<div className={styles.evidenceDetails}>Declared targets</div>
							)}
							<ul className={styles.settingChips}>
								{declared.map((target) => (
									<li key={target}>{target}</li>
								))}
							</ul>
							{latest.size > 0 && (
								<ul className={styles.valueBranches}>
									{Array.from(latest.values(), (run) => (
										<li key={run.environment} className={styles.valueBranch}>
											<strong>{run.environment}</strong> · #{run.id} ·{" "}
											{run.status.toLowerCase().replaceAll("_", " ")}
										</li>
									))}
								</ul>
							)}
							{!latest.size && (
								<p className={styles.evidenceDetails}>No deployment runs reported.</p>
							)}
						</section>
						<section aria-label="Env Vars">
							<h3>
								<SlidersHorizontal size={15} aria-hidden="true" />
								Env Vars
							</h3>
							{variables.length === 0 ? (
								<p className={styles.empty}>No environment variables collected.</p>
							) : (
								<ul className={styles.traceList}>
									{variables.map((variable) => (
										<VariableTrace
											key={JSON.stringify([variable.environment, variable.name])}
											variable={variable}
										/>
									))}
								</ul>
							)}
							{uncollectedLayers.length > 0 && (
								<p className={styles.evidenceDetails}>
									Awaiting collection from {uncollectedLayers.join(", ")}.
								</p>
							)}
						</section>
						<section aria-label="Secrets">
							<h3>
								<KeyRound size={15} aria-hidden="true" />
								Secrets
							</h3>
							{secretNames.length === 0 ? (
								<p className={styles.empty}>No secret names reported.</p>
							) : (
								<ul className={styles.settingChips}>
									{secretNames.map((name) => (
										<li key={name}>
											<code>{name}</code>
										</li>
									))}
								</ul>
							)}
						</section>
					</div>
				</div>
			</div>
		</article>
	);
}
