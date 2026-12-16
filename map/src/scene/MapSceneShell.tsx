import type { CSSProperties, ReactNode } from "react";
import { useLayoutEffect, useState } from "react";
import { isDemoAuthMode } from "@/auth/env";
import { useCardFocus } from "@/cards/CardFocusContext";
import { CardFocusView } from "@/cards/CardFocusView";
import { MapTray } from "@/cards/MapTray";
import { MapTrayProvider } from "@/cards/MapTrayContext";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { PyodideConsole } from "@/components/PyodideConsole";
import { TopCornerButtons } from "@/components/TopCornerButtons";
import { createCameraStore } from "@/camera/cameraStore";
import {
	environmentComparison,
	environmentLabels,
	type DiagramEnvironment,
} from "@/graphql/diagramEnvironment";
import { useGetScryrMapsQuery } from "@/graphql/generated";
import { useSelectedMap } from "@/graphql/sampleStore";
import { useManifestEditor } from "@/graphql/useManifestEditor";
import { applyThemePreset, diagramThemeId, type ThemeId, useTheme } from "@/theme/theme";
import { ComparisonDiagram } from "./ComparisonDiagram";
import { MapDiagram } from "./MapDiagram";
import styles from "./MapSceneShell.module.css";

interface MapSceneShellProps {
	header?: ReactNode;
}

export function MapSceneShell(props: MapSceneShellProps) {
	return (
		<MapTrayProvider>
			<MapSceneContent {...props} />
		</MapTrayProvider>
	);
}

function MapSceneContent({ header }: MapSceneShellProps) {
	const { focusedIds } = useCardFocus();
	const isFocused = focusedIds.length > 0;
	const chromeStyle = { display: isFocused ? "none" : "contents" };
	const theme = useTheme();
	const selected = useSelectedMap();
	const { data } = useGetScryrMapsQuery(undefined, { enabled: false });
	const maps = data?.scryrMaps ?? [];
	const active = maps.find((map) =>
		selected.id ? (map.scryIdentifier || map.id) === selected.id : map.key === selected.key,
	);
	const diagram = selected.id || selected.key;
	const declaredTheme = active?.theme;
	const [preview, setPreview] = useState<{
		diagram: string;
		theme: ThemeId;
		member: string;
		saved?: string | null;
	}>();
	const activePreview =
		preview?.diagram === diagram && preview.saved === declaredTheme ? preview : undefined;
	if (preview && !activePreview) {
		setPreview(undefined);
	}
	const displayedTheme = activePreview?.theme ?? diagramThemeId(declaredTheme);
	useLayoutEffect(() => applyThemePreset(displayedTheme), [displayedTheme]);
	const available = environmentComparison(active, maps);
	const document =
		active &&
		JSON.stringify([
			active.clerkOrgId,
			active.folderPath.replace(/(?:^|\/)@(local|dev|staging|qa|prod)$/, ""),
			active.fileName,
		]);
	const [comparisonSelection, setComparisonSelection] = useState<{
		document: string;
		environment: DiagramEnvironment;
	}>();
	const [comparisonCamera] = useState(createCameraStore);
	const comparisonEnvironment =
		document === comparisonSelection?.document ? comparisonSelection?.environment : undefined;
	const comparison = available?.options.find(
		({ environment }) => environment === comparisonEnvironment,
	);
	const environment = available?.environment;
	const [isPyodideOpen, setIsPyodideOpen] = useState(!isDemoAuthMode);
	const [trayHeight, setTrayHeight] = useState<number>();
	const editor = useManifestEditor(isPyodideOpen, activePreview);
	const [pyodidePanelWidth, setPyodidePanelWidth] = useState(() => {
		if (typeof window === "undefined") {
			return 480;
		}
		return Math.max(480, Math.round(window.innerWidth * 0.3));
	});

	const togglePyodide = isDemoAuthMode
		? undefined
		: () => {
				setIsPyodideOpen((value) => !value);
			};

	return (
		<>
			<div
				style={{
					width: "100vw",
					height: "100vh",
					background: theme.background,
				}}
			>
				<div
					style={
						{
							...chromeStyle,
							"--map-tray-height": trayHeight && `${trayHeight}px`,
						} as CSSProperties
					}
				>
					{!isDemoAuthMode && (
						<ErrorBoundary name="PyodideConsole" fallback={null}>
							<PyodideConsole
								editor={editor}
								isOpen={isPyodideOpen}
								panelWidth={pyodidePanelWidth}
								onOpenChange={setIsPyodideOpen}
								onPanelWidthChange={setPyodidePanelWidth}
							/>
						</ErrorBoundary>
					)}
				</div>
				<div className={styles.scene}>
					<div style={chromeStyle}>{header}</div>
					<div className={styles.panes} data-comparing={Boolean(comparison)}>
						{comparison && (
							<ComparisonDiagram
								key={`${comparison.map.clerkOrgId}:${comparison.map.id}`}
								map={comparison.map}
								environment={comparison.environment}
								camera={comparisonCamera}
								themeId={theme.id}
								hideControls={isFocused}
							/>
						)}
						<section
							key="primary"
							className={styles.primary}
							aria-label={
								comparison && environment
									? `${environmentLabels[environment]} environment`
									: undefined
							}
						>
							<MapDiagram key={theme.id} />
							{comparison && environment && (
								<span className={styles.primaryLabel}>{environmentLabels[environment]}</span>
							)}
						</section>
					</div>
					<div style={chromeStyle}>
						<ErrorBoundary name="MapTray" fallback={null}>
							<MapTray
								onHeightChange={setTrayHeight}
								themeOptions={{
									diagram,
									onSelect: (theme, member) =>
										setPreview({ diagram, theme, member, saved: declaredTheme }),
									source: editor.doc?.writable
										? {
												entrypoint: editor.doc.entrypoint,
												theme: declaredTheme,
												previewChanged: editor.themePreviewChanged,
												disabled: editor.running || editor.conflict,
												update: async (id, member) => {
													if (editor.dirty) setIsPyodideOpen(true);
													return editor.updateTheme(id, member);
												},
											}
										: undefined,
								}}
								isPyodideOpen={isPyodideOpen}
								onTogglePyodide={togglePyodide}
								comparisonCamera={comparison ? comparisonCamera : undefined}
								comparison={{
									options: available?.options.map(({ environment }) => environment) ?? [],
									selected: comparison ? comparisonEnvironment : undefined,
									onSelect: (environment) =>
										setComparisonSelection(
											document && environment ? { document, environment } : undefined,
										),
								}}
							/>
						</ErrorBoundary>
						<ErrorBoundary name="TopCornerButtons" fallback={null}>
							<TopCornerButtons isPyodideOpen={isPyodideOpen} onTogglePyodide={togglePyodide} />
						</ErrorBoundary>
					</div>
				</div>
			</div>
			<CardFocusView />
		</>
	);
}
