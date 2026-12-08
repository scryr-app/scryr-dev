import { Html } from "@react-three/drei/web/Html";
import { useMemo, useSyncExternalStore } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { CurvePath, LineCurve3, Vector3 } from "three";
import { ConnectionType, type BlockConnection } from "@/graphql/generated";
import { CARD_HTML_Z_RANGE } from "@/cards/CardFocusScene";
import { currentTheme } from "@/theme/theme";
import { ConnectionPulse } from "./ConnectionPulse";
import { Line } from "./Line";
import styles from "./MapConnection.module.css";
import type { ConnectionHover, ConnectionPoint } from "./useConnectionHover";

const connectionKinds = {
	[ConnectionType.Calls]: { label: "calls", flow: "forward" },
	[ConnectionType.DependsOn]: { label: "depends on", flow: "forward" },
	[ConnectionType.PullsFrom]: { label: "pulls from", flow: "reverse" },
	[ConnectionType.PushesTo]: { label: "pushes to", flow: "forward" },
	[ConnectionType.PublishesTo]: { label: "publishes to", flow: "forward" },
	[ConnectionType.SubscribesTo]: { label: "subscribes to", flow: "reverse" },
	[ConnectionType.ReplicatesTo]: { label: "replicates to", flow: "forward" },
	[ConnectionType.SyncsWith]: { label: "syncs with", flow: "both" },
} as const;

function blockConnectionKind(kind: BlockConnection["kind"]) {
	return kind && kind !== ConnectionType.ContainsDiagram ? connectionKinds[kind] : undefined;
}

const reducedMotionQuery = "(prefers-reduced-motion: reduce)";
const tooltipZIndex = CARD_HTML_Z_RANGE[0] / 2 + 1;

function subscribeToReducedMotion(onChange: () => void) {
	const media = window.matchMedia(reducedMotionQuery);
	media.addEventListener("change", onChange);
	return () => media.removeEventListener("change", onChange);
}

export function useReducedConnectionMotion() {
	return useSyncExternalStore(
		subscribeToReducedMotion,
		() => window.matchMedia(reducedMotionQuery).matches,
		() => true,
	);
}

interface MapConnectionProps {
	source: string;
	target: string;
	points: ConnectionPoint[];
	details: BlockConnection[];
	index: number;
	active: boolean;
	highlighted: boolean;
	reducedMotion: boolean;
	hover?: ConnectionHover;
}

export function MapConnection({
	source,
	target,
	points,
	details,
	index,
	active,
	highlighted,
	reducedMotion,
	hover,
}: MapConnectionProps) {
	const path = useMemo(() => {
		const curve = new CurvePath<Vector3>();
		for (const [index, start] of points.slice(0, -1).entries()) {
			const from = new Vector3(...start);
			const to = new Vector3(...points[index + 1]);
			if (!from.equals(to)) curve.add(new LineCurve3(from, to));
		}
		return curve;
	}, [points]);
	const flows = new Set(details.flatMap(({ kind }) => blockConnectionKind(kind)?.flow ?? []));
	const flow = flows.size > 1 ? "both" : (flows.values().next().value ?? "undirected");

	if (path.curves.length === 0) return null;
	return (
		<group>
			{path.curves.map((curve, segment) => {
				const { v1, v2 } = curve as LineCurve3;
				return (
					<Line
						key={segment}
						start={v1.toArray()}
						end={v2.toArray()}
						color={
							highlighted ? currentTheme.scene["--scene-selection"] : currentTheme.connectionColor
						}
						thickness={highlighted || hover || (active && reducedMotion) ? 0.085 : 0.04}
					/>
				);
			})}
			{!reducedMotion && (
				<ConnectionPulse
					path={path}
					flow={flow}
					index={index}
					active={active}
					colors={currentTheme.scene}
				/>
			)}
			{hover && (
				<Html
					position={hover.point}
					zIndexRange={[tooltipZIndex, tooltipZIndex]}
					wrapperClass={styles.tooltipLayer}
					calculatePosition={(_object, _camera, { width }) => {
						const margin = Math.min(168, width * 0.4);
						return [Math.max(margin, Math.min(width - margin, hover.x)), hover.y];
					}}
				>
					<div
						className={styles.tooltip}
						data-below={hover.y < 160}
						role="tooltip"
						style={{ background: "var(--popover)", color: "var(--popover-foreground)" }}
					>
						{active && <div className={styles.activity}>Collector running</div>}
						{(details.length ? details : [{ kind: null, description: null }]).map((detail, i) => (
							<div key={i} className={styles.relationship}>
								<div>
									<strong>{source}</strong> {blockConnectionKind(detail.kind)?.label ?? "—"}{" "}
									<strong>{target}</strong>
								</div>
								{detail.description && (
									<div className={styles.markdown}>
										<ReactMarkdown
											remarkPlugins={[remarkGfm]}
											skipHtml
											components={{ a: ({ children }) => <span>{children}</span> }}
										>
											{detail.description}
										</ReactMarkdown>
									</div>
								)}
							</div>
						))}
					</div>
				</Html>
			)}
		</group>
	);
}
