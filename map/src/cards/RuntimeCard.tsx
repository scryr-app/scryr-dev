import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CircleCheck, Link, Network, Play, RotateCw, Square } from "lucide-react";
import { useContext } from "react";
import { isLocalAuthMode } from "@/auth/env";
import { Button } from "@/components/button";
import { CopyButton } from "@/components/CopyButton";
import { CardType } from "@/graphql/schema.generated";
import type { CardStatusTone } from "@/theme/appearance";
import styles from "./CardContent.module.css";
import { CardCloseButton, CardContentInteractiveContext, CardTitle } from "./CardTitle";
import { cardTypes, type ManifestCard } from "./cardTypes";
import runtimeStyles from "./RuntimeCard.module.css";

type RuntimeCardData = Extract<ManifestCard, { __typename: "RuntimeCard" }>;
type Service = RuntimeCardData["services"][number];
type ServiceAction = "start" | "restart" | "stop" | "check";
type ServiceStatus = {
	id: string;
	name: string;
	state: string;
	detail: string;
	checkedAt?: string;
	logs?: string;
	canStart?: boolean;
	canRestart?: boolean;
	canStop?: boolean;
};

const runtimePort = Number(import.meta.env.VITE_SCRYR_LOCAL_RUNTIME_PORT ?? 4300);
const runner = `http://127.0.0.1:${runtimePort}`;
const servicesQueryKey = ["local-runtime"] as const;
const { icon: RuntimeIcon } = cardTypes[CardType.Runtime];

const statusTones = new Map<string, CardStatusTone>([
	["Ready", "success"],
	["Ready · external", "success"],
	["Starting", "info"],
	["Restarting", "info"],
	["Stopping", "info"],
	["Unhealthy", "alert"],
	["Unhealthy · external", "alert"],
	["Unconfigured", "alert"],
	["Failed", "critical"],
]);
const actions = {
	start: { label: "Start", pending: "Starting…", Icon: Play },
	restart: { label: "Restart", pending: "Restarting…", Icon: RotateCw },
	stop: { label: "Stop", pending: "Stopping…", Icon: Square },
	check: { label: "Probe", pending: "Probing…", Icon: CircleCheck },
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
	const isHttp = health?.protocol === "http:";
	const localPort = health?.port || (isHttp ? "80" : "");
	const localAddress =
		health && localPort ? `${health.protocol}//${health.hostname}:${localPort}` : null;
	const checkedAt = status?.checkedAt;
	const pendingState = run.isPending ? actions[run.variables].pending : undefined;
	const tone = pendingState ? "info" : statusTones.get(status?.state ?? "");
	const canRun = Boolean(status && status.state !== "Unconfigured");
	const allowed = {
		start: status?.canStart,
		restart: status?.canRestart,
		stop: status?.canStop,
		check: canRun,
	};

	return (
		<section className={styles.panel} aria-label={name}>
			<h3>{name}</h3>
			<p className={styles.runtimeStatus} aria-busy={run.isPending}>
				<span>
					<strong className={styles.cardStatus} data-tone={tone}>
						{pendingState ?? status?.state ?? "Status unavailable"}
					</strong>
					{!pendingState && status && <> · {status.detail}</>}
				</span>
				{checkedAt && (
					<span className={`${styles.evidenceDetails} ${styles.runtimeCheckedAt}`}>
						Probed at{" "}
						<time dateTime={checkedAt} title={new Date(checkedAt).toLocaleString()}>
							{new Date(checkedAt).toLocaleTimeString()}
						</time>
					</span>
				)}
			</p>
			{definition && (
				<div className={styles.serviceDetails}>
					{localAddress && (
						<dl className={runtimeStyles.endpoints}>
							<div className={runtimeStyles.endpoint}>
								<dt>
									<Network size={16} aria-hidden="true" />
									{definition.servicePort ? "Service → local port" : "Local port"}
								</dt>
								<dd>
									<code>
										{definition.servicePort
											? `${definition.servicePort} → ${localPort}`
											: localPort}
									</code>
								</dd>
							</div>
							<div className={runtimeStyles.endpoint}>
								<dt>
									<Link size={16} aria-hidden="true" />
									{isHttp ? "Local URL" : "Local address"}
								</dt>
								<dd className={styles.runtimeEndpoint}>
									<code>{localAddress}</code>
									<CopyButton value={localAddress} label={`${name} local address`} />
								</dd>
							</div>
						</dl>
					)}
					<code className={runtimeStyles.command}>
						{definition.start.map(quoteArgument).join(" ")}
					</code>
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
			<div
				className={`${styles.sections} ${runtimeStyles.sections}`}
				data-has-logs={local && rows.length > 0}
				inert={!interactive}
			>
				{local && status.isError && (
					<p role="status" className={`${styles.empty} ${runtimeStyles.notice}`}>
						Local runner unavailable. Start it with <code>mise run contribute:oss:runtime</code>.
					</p>
				)}
				{rows.length > 0 && (
					<div className={`${styles.sections} ${runtimeStyles.services}`}>
						{rows.map((row) => (
							<ServiceControls key={row.id} {...row} />
						))}
					</div>
				)}
				{local && rows.length > 0 && (
					<section className={`${styles.panel} ${runtimeStyles.logs}`} aria-label="Logs">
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
