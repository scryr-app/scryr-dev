import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CircleCheck, Play, RotateCw } from "lucide-react";
import { useContext } from "react";
import { isLocalAuthMode } from "@/auth/env";
import { Button } from "@/components/button";
import { CopyButton } from "@/components/CopyButton";
import { CardType } from "@/graphql/schema.generated";
import type { CardStatusTone } from "@/theme/appearance";
import styles from "./CardContent.module.css";
import { CardCloseButton, CardContentInteractiveContext, CardTitle } from "./CardTitle";
import { cardTypes, type ManifestCard } from "./cardTypes";

type RuntimeCardData = Extract<ManifestCard, { __typename: "RuntimeCard" }>;
type Service = RuntimeCardData["services"][number];
type ServiceAction = "start" | "restart" | "check";
type ServiceStatus = {
	id: string;
	name: string;
	state: string;
	detail: string;
	checkedAt?: string;
	logs?: string;
	canStart?: boolean;
	canRestart?: boolean;
};

const runner = "http://127.0.0.1:4300";
const servicesQueryKey = ["local-runtime"] as const;
const { icon: RuntimeIcon } = cardTypes[CardType.Runtime];

const statusTones = new Map<string, CardStatusTone>([
	["Ready", "success"],
	["Ready · external", "success"],
	["Starting", "info"],
	["Restarting", "info"],
	["Unhealthy", "alert"],
	["Unhealthy · external", "alert"],
	["Unconfigured", "alert"],
	["Failed", "critical"],
]);
const actions = {
	start: { label: "Start", Icon: Play },
	restart: { label: "Restart", Icon: RotateCw },
	check: { label: "Check", Icon: CircleCheck },
} as const;

async function runtimeRequest<T>(path: string, init?: RequestInit): Promise<T> {
	const response = await fetch(`${runner}${path}`, {
		signal: AbortSignal.timeout(12000),
		...init,
	});
	if (!response.ok) {
		const body: { error?: string } = await response.json();
		throw new Error(body.error ?? `Runtime request failed (HTTP ${response.status}).`);
	}
	return (await response.json()) as T;
}

function quoteArgument(value: string) {
	return /^[\w./:@%+=,-]+$/u.test(value) ? value : `'${value.replaceAll("'", "'\\''")}'`;
}

function ServiceControls({
	id,
	definition,
	status,
}: {
	id: string;
	definition?: Service;
	status?: ServiceStatus;
}) {
	const queryClient = useQueryClient();
	const run = useMutation({
		mutationFn: (action: ServiceAction) =>
			runtimeRequest<ServiceStatus>("/api/action", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ id, action }),
			}),
		onSuccess: async (updated) => {
			await queryClient.cancelQueries({ queryKey: servicesQueryKey });
			queryClient.setQueriesData<ServiceStatus[]>({ queryKey: servicesQueryKey }, (current) =>
				current?.map((service) => (service.id === updated.id ? updated : service)),
			);
		},
		onError: () => void queryClient.invalidateQueries({ queryKey: servicesQueryKey }),
	});
	const name = definition?.name ?? status?.name ?? id;
	const health = definition ? URL.parse(definition.health) : null;
	const localPort = health?.port || (health?.protocol === "http:" ? "80" : "");
	const localAddress =
		health && localPort ? `${health.protocol}//${health.hostname}:${localPort}` : null;
	const checkedAt = status?.checkedAt;
	const checking = run.isPending && run.variables === "check";
	const tone = checking ? "info" : statusTones.get(status?.state ?? "");
	const canRun = Boolean(status && status.state !== "Unconfigured");
	const allowed = {
		start: status?.canStart,
		restart: status?.canRestart,
		check: canRun,
	};

	return (
		<section className={styles.panel} aria-label={name}>
			<h3>{name}</h3>
			<p className={styles.runtimeStatus} aria-busy={checking}>
				<span>
					<strong className={styles.cardStatus} data-tone={tone}>
						{checking ? "Checking…" : (status?.state ?? "Status unavailable")}
					</strong>
					{status && <> · {status.detail}</>}
				</span>
				{checkedAt && (
					<span className={`${styles.evidenceDetails} ${styles.runtimeCheckedAt}`}>
						Checked at{" "}
						<time dateTime={checkedAt} title={new Date(checkedAt).toLocaleString()}>
							{new Date(checkedAt).toLocaleTimeString()}
						</time>
					</span>
				)}
			</p>
			{definition && (
				<div className={styles.serviceDetails}>
					<code>{definition.start.map(quoteArgument).join(" ")}</code>
					{localAddress && (
						<dl className={styles.metadata}>
							<div className={styles.chip}>
								<dt>Port</dt>
								<dd className={`${styles.metadataValue} ${styles.runtimeEndpoint}`}>
									<span>
										{definition.servicePort ? `${definition.servicePort} → ` : ""}
										{localAddress}
									</span>
									<CopyButton value={localAddress} label={`${name} local address`} />
								</dd>
							</div>
						</dl>
					)}
				</div>
			)}
			{canRun && (
				<div className={styles.runtimeActions}>
					{(Object.keys(actions) as ServiceAction[]).map((action) => {
						const { label, Icon } = actions[action];
						return (
							<Button
								key={action}
								type="button"
								variant="ghost"
								size="sm"
								className={styles.cardAction}
								aria-label={`${label} ${name}`}
								disabled={!allowed[action] || run.isPending}
								onClick={() => run.mutate(action)}
							>
								<Icon size={14} aria-hidden="true" />
								{label}
							</Button>
						);
					})}
				</div>
			)}
			{run.isError && (
				<p role="alert" className={styles.cardStatus} data-tone="error">
					{run.error.message}
				</p>
			)}
			{run.isSuccess && run.variables !== "check" && (
				<p role="status" className={styles.evidenceDetails}>
					{actions[run.variables].label} requested.
				</p>
			)}
		</section>
	);
}

export function RuntimeCard({
	serviceIds,
	services,
}: Pick<RuntimeCardData, "serviceIds" | "services">) {
	const interactive = useContext(CardContentInteractiveContext);
	const local =
		isLocalAuthMode && ["127.0.0.1", "localhost", "[::1]"].includes(window.location.hostname);
	const ids = new URLSearchParams({ ids: serviceIds.join(",") });
	const status = useQuery({
		queryKey: [...servicesQueryKey, serviceIds],
		queryFn: ({ signal }) => runtimeRequest<ServiceStatus[]>(`/api/services?${ids}`, { signal }),
		enabled: local && serviceIds.length > 0,
		refetchInterval: 3000,
		retry: false,
	});
	const rows = serviceIds.map((id) => ({
		id,
		definition: services.find((service) => service.id === id),
		status: status.isSuccess ? status.data.find((service) => service.id === id) : undefined,
	}));

	return (
		<article className={styles.card} aria-label="Runtime">
			<header className={styles.header}>
				<CardTitle icon={<RuntimeIcon aria-hidden="true" />}>Runtime</CardTitle>
				<CardCloseButton />
			</header>
			<div className={styles.sections} inert={!interactive}>
				{local && status.isError && (
					<p role="status" className={styles.empty}>
						Local runner unavailable. Start it with <code>mise run contribute:oss:runtime</code>.
					</p>
				)}
				{rows.map((row) => (
					<ServiceControls key={row.id} {...row} />
				))}
				{local && rows.length > 0 && (
					<section className={styles.panel} aria-label="Logs">
						<h3>Logs</h3>
						<div className={styles.runtimeLogs}>
							{rows.map(({ id, definition, status: serviceStatus }) => (
								<div key={id}>
									{rows.length > 1 && (
										<strong>{definition?.name ?? serviceStatus?.name ?? id}</strong>
									)}
									{serviceStatus?.logs ? (
										<pre className={styles.runtimeLogOutput}>{serviceStatus.logs}</pre>
									) : (
										<p className={styles.evidenceDetails}>No logs yet.</p>
									)}
								</div>
							))}
						</div>
					</section>
				)}
			</div>
		</article>
	);
}
