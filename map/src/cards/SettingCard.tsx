import { KeyRound, Settings2, SlidersHorizontal } from "lucide-react";
import { useContext } from "react";
import styles from "./CardContent.module.css";
import { CardCloseButton, CardContentInteractiveContext, CardTitle } from "./CardTitle";
import type { SettingCardData } from "./cardTypes";

type Variable = SettingCardData["settings"]["variables"][number];

function VariableSources({ variable }: { variable: Variable }) {
	const { name, environment, sources } = variable;

	return (
		<li className={styles.variableGraph}>
			<div className={styles.variableNode}>
				<strong>
					<code>{name}</code>
				</strong>
				<span>{environment}</span>
			</div>
			<ul className={styles.sourceNodes} aria-label={`Sources setting ${name} in ${environment}`}>
				{sources.map(({ layer, sourceName, value, observedAt }) => (
					<li key={JSON.stringify([layer, sourceName])} title={observedAt}>
						<strong>{layer}</strong>
						{sourceName !== name && <code>{sourceName}</code>}
						{value === "" ? (
							<em>Empty string</em>
						) : (
							<code className={styles.settingValue}>{value}</code>
						)}
					</li>
				))}
			</ul>
		</li>
	);
}

export function SettingCard({ settings }: Pick<SettingCardData, "settings">) {
	const interactive = useContext(CardContentInteractiveContext);
	const { variables, secretNames, uncollectedLayers } = settings;

	return (
		<article className={styles.card} aria-label="Setting">
			<header className={styles.header}>
				<CardTitle icon={<Settings2 aria-hidden="true" />}>Setting</CardTitle>
				<CardCloseButton />
			</header>
			<div className={styles.sections} inert={!interactive}>
				<section className={styles.panel} aria-label="Env Vars">
					<h3>
						<SlidersHorizontal size={15} aria-hidden="true" /> Env Vars
					</h3>
					{variables.length === 0 ? (
						<p className={styles.empty}>No environment variables collected.</p>
					) : (
						<ul className={styles.variableGraphs}>
							{variables.map((variable) => (
								<VariableSources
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
				<section className={styles.panel} aria-label="Secrets">
					<h3>
						<KeyRound size={15} aria-hidden="true" /> Secrets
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
		</article>
	);
}
