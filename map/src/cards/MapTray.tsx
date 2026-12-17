import { trackDemo } from "@/demoAnalytics";
import {
	ArrowDown,
	ArrowLeft,
	ArrowRight,
	ArrowUp,
	Box,
	ChevronDown,
	ChevronLeft,
	ChevronRight,
	ChevronUp,
	Map as MapIcon,
	Maximize2,
	Minus,
	Palette,
	PencilLine,
	Plus,
	Rows2,
} from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { cameraStore } from "@/camera";
import type { SceneCamera } from "@/camera/cameraStore";
import { Button } from "@/components/button";
import { environmentLabels, type DiagramEnvironment } from "@/graphql/diagramEnvironment";
import { ThemeOptions, type ThemeOptionsProps } from "@/theme/ThemeSwitcher";
import { cn } from "@/utils";
import { CardType } from "@/graphql/schema.generated";
import { cardTypes, CHILD_DIAGRAMS, type MapCardType } from "./cardTypes";
import { getFocusCardId, useCardFocus } from "./CardFocusContext";
import styles from "./MapTray.module.css";
import { useMapTray } from "./MapTrayContext";

/**
 * Floating pill toolbar at the bottom of the screen.
 * Left section: card-type selectors.
 * Right section (after divider): theme palette picker.
 */
/** Returns mousedown/mouseup/mouseleave props that fire `action` immediately
 * then repeatedly at ~60 fps while the button is held.
 * `onLeave` is called on mouseup and mouseleave (e.g. to clear hover state). */
function holdAction(action: () => void, onLeave?: () => void) {
	let interval: ReturnType<typeof setInterval> | null = null;
	const stop = () => {
		if (interval !== null) {
			clearInterval(interval);
			interval = null;
		}
		window.removeEventListener("pointerup", stop);
		window.removeEventListener("pointercancel", stop);
		onLeave?.();
	};
	return {
		onPointerDown: (e: React.PointerEvent) => {
			e.preventDefault();
			e.currentTarget.setPointerCapture(e.pointerId);
			action();
			interval = setInterval(action, 16);
			window.addEventListener("pointerup", stop, { once: true });
			window.addEventListener("pointercancel", stop, { once: true });
		},
		onPointerUp: stop,
		onPointerCancel: stop,
	};
}

const toolbarCards = [
	CardType.Info,
	CardType.Runtime,
	CardType.Secrets,
	CardType.Vulnerabilities,
	CardType.Health,
	CardType.Metrics,
] as const;

interface MapTrayProps {
	onHeightChange?: (height: number) => void;
	isPyodideOpen: boolean;
	onTogglePyodide?: () => void;
	themeOptions?: ThemeOptionsProps & { diagram: string };
	comparisonCamera?: SceneCamera;
	comparison?: {
		options: DiagramEnvironment[];
		selected?: DiagramEnvironment;
		onSelect: (environment?: DiagramEnvironment) => void;
	};
}

export function MapTray({
	onHeightChange,
	isPyodideOpen,
	onTogglePyodide,
	themeOptions,
	comparisonCamera,
	comparison,
}: MapTrayProps) {
	const { activeCardType, toggleCard } = useMapTray();
	const { cards, isSelecting, toggleSelection } = useCardFocus();
	const hasChildDiagrams = cards.some(
		({ id, blockId, pane }) => id === getFocusCardId(blockId, CHILD_DIAGRAMS, pane),
	);
	const [themeOpen, setThemeOpen] = useState(false);
	const [viewMenuOpen, setViewMenuOpen] = useState(false);
	const [viewMode, setViewMode] = useState<"top-down" | "isometric" | null>("isometric");
	const moveCameras = (action: (camera: SceneCamera) => void) => {
		trackDemo("demo_camera_moved");
		action(cameraStore);
		if (comparisonCamera) action(comparisonCamera);
	};
	const cameraAction = (action: (camera: SceneCamera) => void) => {
		setViewMode(null);
		moveCameras(action);
	};
	const [hoveredControl, setHoveredControl] = useState<
		| MapCardType
		| "enlarge"
		| "editor"
		| "theme"
		| "zoom-in"
		| "zoom-out"
		| "pan-up"
		| "pan-down"
		| "pan-left"
		| "pan-right"
		| "rotate-up"
		| "rotate-down"
		| "rotate-left"
		| "rotate-right"
		| null
	>(null);
	const menuRef = useRef<HTMLDivElement>(null);

	useEffect(() => {
		const tray = menuRef.current;
		if (!tray || !onHeightChange || typeof ResizeObserver === "undefined") return;
		const observer = new ResizeObserver(() => onHeightChange(tray.offsetHeight));
		observer.observe(tray);
		return () => observer.disconnect();
	}, [onHeightChange]);

	useEffect(() => {
		if (!themeOpen) return;
		const onOutside = (e: MouseEvent) => {
			if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
				setThemeOpen(false);
			}
		};
		document.addEventListener("mousedown", onOutside);
		return () => document.removeEventListener("mousedown", onOutside);
	}, [themeOpen]);

	return (
		<div ref={menuRef} data-camera-occluder className={styles.tray}>
			{/* Theme dropdown — opens above the pill */}
			{themeOpen && (
				<div className={styles.themeMenu}>
					<ThemeOptions key={themeOptions?.diagram} {...themeOptions} />
				</div>
			)}

			{/* Pill */}
			<div className={styles.pill}>
				<div className={styles.control}>
					{viewMenuOpen && (
						<div className={styles.viewMenu}>
							<button
								type="button"
								onClick={() => {
									setViewMode("top-down");
									moveCameras((camera) => camera.setTopDownView());
									setViewMenuOpen(false);
								}}
								className={cn(styles.viewOption, viewMode === "top-down" && styles.selected)}
							>
								<MapIcon size={14} /> Top Down
							</button>
							<button
								type="button"
								onClick={() => {
									setViewMode("isometric");
									moveCameras((camera) => camera.setIsometricView());
									setViewMenuOpen(false);
								}}
								className={cn(styles.viewOption, viewMode === "isometric" && styles.selected)}
							>
								<Box size={14} /> Isometric
							</button>
						</div>
					)}
					<Button
						type="button"
						variant="ghost"
						size="icon"
						className={cn(styles.viewButton, viewMode && styles.selected)}
						onClick={() => setViewMenuOpen((open) => !open)}
						aria-label="Select map view"
					>
						{viewMode === "top-down" ? <MapIcon size={18} /> : <Box size={18} />}
					</Button>
				</div>

				{/* Rotate section — 4-quadrant circle */}
				<div className={styles.control}>
					{(hoveredControl === "rotate-up" ||
						hoveredControl === "rotate-down" ||
						hoveredControl === "rotate-left" ||
						hoveredControl === "rotate-right") && (
						<div className={styles.tooltip}>
							{hoveredControl === "rotate-up"
								? "Rotate Up"
								: hoveredControl === "rotate-down"
									? "Rotate Down"
									: hoveredControl === "rotate-left"
										? "Rotate Left"
										: "Rotate Right"}
							<span className={styles.shortcut}>
								{hoveredControl === "rotate-up"
									? "W"
									: hoveredControl === "rotate-down"
										? "S"
										: hoveredControl === "rotate-left"
											? "A"
											: "D"}
							</span>
						</div>
					)}
					<div className={styles.directionControl}>
						<button
							type="button"
							className={styles.upButton}
							{...holdAction(
								() => cameraAction((camera) => camera.rotateUp()),
								() => setHoveredControl(null),
							)}
							onMouseEnter={() => setHoveredControl("rotate-up")}
							onMouseLeave={() => setHoveredControl(null)}
							aria-label="Rotate Up"
						>
							<ChevronUp size={10} />
						</button>
						<button
							type="button"
							className={styles.downButton}
							{...holdAction(
								() => cameraAction((camera) => camera.rotateDown()),
								() => setHoveredControl(null),
							)}
							onMouseEnter={() => setHoveredControl("rotate-down")}
							onMouseLeave={() => setHoveredControl(null)}
							aria-label="Rotate Down"
						>
							<ChevronDown size={10} />
						</button>
						<button
							type="button"
							className={styles.leftButton}
							{...holdAction(
								() => cameraAction((camera) => camera.rotateLeft()),
								() => setHoveredControl(null),
							)}
							onMouseEnter={() => setHoveredControl("rotate-left")}
							onMouseLeave={() => setHoveredControl(null)}
							aria-label="Rotate Left"
						>
							<ChevronLeft size={10} />
						</button>
						<button
							type="button"
							className={styles.rightButton}
							{...holdAction(
								() => cameraAction((camera) => camera.rotateRight()),
								() => setHoveredControl(null),
							)}
							onMouseEnter={() => setHoveredControl("rotate-right")}
							onMouseLeave={() => setHoveredControl(null)}
							aria-label="Rotate Right"
						>
							<ChevronRight size={10} />
						</button>
					</div>
				</div>

				{/* Zoom section — top/bottom half split */}
				<div className={styles.control}>
					{(hoveredControl === "zoom-in" || hoveredControl === "zoom-out") && (
						<div className={styles.tooltip}>
							{hoveredControl === "zoom-in" ? "Zoom In" : "Zoom Out"}
							<span className={styles.shortcut}>{hoveredControl === "zoom-in" ? "E" : "Q"}</span>
						</div>
					)}
					<div className={styles.zoomControl}>
						<button
							type="button"
							className={styles.zoomInButton}
							{...holdAction(
								() => cameraAction((camera) => camera.zoomIn()),
								() => setHoveredControl(null),
							)}
							onMouseEnter={() => setHoveredControl("zoom-in")}
							onMouseLeave={() => setHoveredControl(null)}
							aria-label="Zoom In"
						>
							<Plus size={11} />
						</button>
						<button
							type="button"
							className={styles.zoomOutButton}
							{...holdAction(
								() => cameraAction((camera) => camera.zoomOut()),
								() => setHoveredControl(null),
							)}
							onMouseEnter={() => setHoveredControl("zoom-out")}
							onMouseLeave={() => setHoveredControl(null)}
							aria-label="Zoom Out"
						>
							<Minus size={11} />
						</button>
					</div>
				</div>

				{/* Pan section — 4-quadrant circle */}
				<div className={styles.control}>
					{(hoveredControl === "pan-up" ||
						hoveredControl === "pan-down" ||
						hoveredControl === "pan-left" ||
						hoveredControl === "pan-right") && (
						<div className={styles.tooltip}>
							{hoveredControl === "pan-up"
								? "Pan Up"
								: hoveredControl === "pan-down"
									? "Pan Down"
									: hoveredControl === "pan-left"
										? "Pan Left"
										: "Pan Right"}
							<span className={styles.panShortcut}>
								<span className={styles.shiftKey}>⇧</span>
								{hoveredControl === "pan-up"
									? "W"
									: hoveredControl === "pan-down"
										? "S"
										: hoveredControl === "pan-left"
											? "A"
											: "D"}
							</span>
						</div>
					)}
					<div className={styles.directionControl}>
						<button
							type="button"
							className={styles.upButton}
							{...holdAction(
								() => cameraAction((camera) => camera.panUp()),
								() => setHoveredControl(null),
							)}
							onMouseEnter={() => setHoveredControl("pan-up")}
							onMouseLeave={() => setHoveredControl(null)}
							aria-label="Pan Up"
						>
							<ArrowUp size={10} />
						</button>
						<button
							type="button"
							className={styles.downButton}
							{...holdAction(
								() => cameraAction((camera) => camera.panDown()),
								() => setHoveredControl(null),
							)}
							onMouseEnter={() => setHoveredControl("pan-down")}
							onMouseLeave={() => setHoveredControl(null)}
							aria-label="Pan Down"
						>
							<ArrowDown size={10} />
						</button>
						<button
							type="button"
							className={styles.leftButton}
							{...holdAction(
								() => cameraAction((camera) => camera.panLeft()),
								() => setHoveredControl(null),
							)}
							onMouseEnter={() => setHoveredControl("pan-left")}
							onMouseLeave={() => setHoveredControl(null)}
							aria-label="Pan Left"
						>
							<ArrowLeft size={10} />
						</button>
						<button
							type="button"
							className={styles.rightButton}
							{...holdAction(
								() => cameraAction((camera) => camera.panRight()),
								() => setHoveredControl(null),
							)}
							onMouseEnter={() => setHoveredControl("pan-right")}
							onMouseLeave={() => setHoveredControl(null)}
							aria-label="Pan Right"
						>
							<ArrowRight size={10} />
						</button>
					</div>
				</div>

				{/* Vertical divider */}
				<div className={styles.divider} />

				{(hasChildDiagrams ? ([...toolbarCards, CHILD_DIAGRAMS] as const) : toolbarCards).map(
					(type) => {
						const { icon: Icon, label } = cardTypes[type];
						return (
							<div key={type} className={styles.control}>
								{hoveredControl === type && <div className={styles.tooltip}>{label}</div>}
								<Button
									type="button"
									variant="ghost"
									size="icon"
									className={cn(styles.trayButton, activeCardType === type && styles.selectedCard)}
									aria-label={label}
									aria-pressed={activeCardType === type}
									onClick={() => toggleCard(type)}
									onMouseEnter={() => setHoveredControl(type)}
									onMouseLeave={() => setHoveredControl(null)}
								>
									<Icon size={18} />
								</Button>
							</div>
						);
					},
				)}

				{/* Divider between card selection and the editor */}
				<div className={styles.divider} />

				{onTogglePyodide && (
					<div className={styles.control}>
						{hoveredControl === "editor" && (
							<div className={styles.tooltip}>{isPyodideOpen ? "Hide Editor" : "Show Editor"}</div>
						)}
						<Button
							type="button"
							variant="ghost"
							size="icon"
							className={cn(styles.trayButton, isPyodideOpen && styles.selected)}
							onClick={onTogglePyodide}
							onMouseEnter={() => setHoveredControl("editor")}
							onMouseLeave={() => setHoveredControl(null)}
							aria-label={isPyodideOpen ? "Hide editor" : "Show editor"}
						>
							<PencilLine size={18} />
						</Button>
					</div>
				)}

				<div className={styles.control}>
					{hoveredControl === "theme" && <div className={styles.tooltip}>Style</div>}
					<Button
						type="button"
						variant="ghost"
						size="icon"
						className={cn(styles.trayButton, themeOpen && styles.selected)}
						aria-label="Choose diagram theme"
						aria-expanded={themeOpen}
						onClick={() => setThemeOpen((o) => !o)}
						onMouseEnter={() => setHoveredControl("theme")}
						onMouseLeave={() => setHoveredControl(null)}
					>
						<Palette size={18} />
					</Button>
				</div>

				<div className={styles.focusControls}>
					<div className={styles.control}>
						{(hoveredControl === "enlarge" || isSelecting) && (
							<div className={styles.tooltip} role={isSelecting ? "status" : "tooltip"}>
								{isSelecting ? "Select a card to enlarge · Esc to cancel" : "Enlarge Card"}
							</div>
						)}
						<Button
							type="button"
							variant="ghost"
							size="icon"
							className={cn(styles.trayButton, isSelecting && styles.selected)}
							aria-label="Enlarge Card"
							aria-pressed={isSelecting}
							onClick={toggleSelection}
							onMouseEnter={() => setHoveredControl("enlarge")}
							onMouseLeave={() => setHoveredControl(null)}
							onFocus={() => setHoveredControl("enlarge")}
							onBlur={() => setHoveredControl(null)}
						>
							<Maximize2 size={18} />
						</Button>
					</div>
					{comparison && <EnvironmentPicker {...comparison} />}
				</div>
			</div>
		</div>
	);
}

function EnvironmentPicker({
	options,
	selected,
	onSelect,
}: NonNullable<MapTrayProps["comparison"]>) {
	const [open, setOpen] = useState(false);
	const control = useRef<HTMLDivElement>(null);
	const trigger = useRef<HTMLButtonElement>(null);
	const panelId = useId();
	useEffect(() => {
		if (!open) return;
		const onPointerDown = (event: PointerEvent) => {
			if (!control.current?.contains(event.target as Node)) setOpen(false);
		};
		const onKeyDown = (event: KeyboardEvent) => {
			if (event.key !== "Escape" || !control.current?.contains(event.target as Node)) return;
			event.preventDefault();
			event.stopPropagation();
			setOpen(false);
			trigger.current?.focus();
		};
		document.addEventListener("pointerdown", onPointerDown);
		document.addEventListener("keydown", onKeyDown);
		return () => {
			document.removeEventListener("pointerdown", onPointerDown);
			document.removeEventListener("keydown", onKeyDown);
		};
	}, [open]);

	const pick = (environment?: DiagramEnvironment) => {
		onSelect(environment);
		setOpen(false);
		trigger.current?.focus();
	};

	return (
		<div className={styles.control} ref={control}>
			<Button
				ref={trigger}
				type="button"
				variant="ghost"
				size="icon"
				className={cn(styles.trayButton, (open || selected) && styles.selected)}
				aria-label="Compare environments"
				aria-expanded={open}
				aria-controls={open ? panelId : undefined}
				disabled={!options.length}
				title={options.length ? "Compare environments" : "No other environments are available"}
				onClick={() => setOpen((value) => !value)}
			>
				<Rows2 size={18} aria-hidden="true" />
			</Button>
			{open && (
				<div id={panelId} className={cn(styles.viewMenu, styles.environmentMenu)}>
					{options.map((environment) => (
						<button
							key={environment}
							type="button"
							className={cn(styles.viewOption, selected === environment && styles.selected)}
							aria-pressed={selected === environment}
							onClick={() => pick(environment)}
						>
							{environmentLabels[environment]}
						</button>
					))}
					{selected && (
						<button type="button" className={styles.viewOption} onClick={() => pick()}>
							Remove comparison
						</button>
					)}
				</div>
			)}
		</div>
	);
}
