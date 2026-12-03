import { KeyRound } from "lucide-react";
import { useContext } from "react";
import { SecretStatus } from "@/graphql/schema.generated";
import styles from "./CardContent.module.css";
import { CardCloseButton, CardContentInteractiveContext, CardTitle } from "./CardTitle";
import type { SecretsCardData } from "./cardTypes";

const statusLabels = {
	[SecretStatus.Available]: "Available",
	[SecretStatus.Missing]: "Missing",
	[SecretStatus.Unknown]: "Unknown",
} satisfies Record<SecretStatus, string>;

export function SecretsCard({ requirements }: Pick<SecretsCardData, "requirements">) {
	const interactive = useContext(CardContentInteractiveContext);

	return (
		<article className={styles.card} aria-label="Secrets">
			<header className={styles.header}>
				<CardTitle>
					<KeyRound aria-hidden="true" />
					Secrets
				</CardTitle>
				<CardCloseButton />
			</header>
			<div inert={!interactive}>
				{requirements.length === 0 ? (
					<p className={styles.empty} role="status">
						No required secrets declared.
					</p>
				) : (
					<section className={styles.panel} aria-label="Required secrets">
						<h3>Required secrets</h3>
						<ul className={styles.evidenceList}>
							{requirements.map(({ name, environment, status, observedAt }) => (
								<li key={JSON.stringify([environment, name])}>
									<strong>
										<code>{name}</code>
									</strong>{" "}
									· {environment} · {statusLabels[status]}
									<div className={styles.evidenceDetails}>
										{observedAt ? (
											<time dateTime={observedAt}>{observedAt}</time>
										) : (
											"No observation collected"
										)}
									</div>
								</li>
							))}
						</ul>
					</section>
				)}
			</div>
		</article>
	);
}
