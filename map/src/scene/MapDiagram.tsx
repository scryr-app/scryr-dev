import { Environment } from "@react-three/drei/core/Environment";
import { Lightformer } from "@react-three/drei/core/Lightformer";
import { OrbitControls } from "@react-three/drei/core/OrbitControls";
import { PerspectiveCamera } from "@react-three/drei/core/PerspectiveCamera";
import { Canvas as DiagramSurface, useFrame } from "@react-three/fiber";
import { useCallback, useEffect, useRef, useState } from "react";
import { trackDemo } from "@/demoAnalytics";
import type {
	DirectionalLight as DirectionalLightType,
	PerspectiveCamera as PerspectiveCameraType,
} from "three";
import type { OrbitControls as OrbitControlsType } from "three-stdlib";
import { CardFocusScene } from "@/cards/CardFocusScene";
import { useCardFocus } from "@/cards/CardFocusContext";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { Loading } from "@/components/Loading";
import { mapSelectionStore, useSelectedMap, type SelectedMap } from "@/graphql/sampleStore";
import { currentTheme } from "@/theme/theme";
import styles from "./MapDiagram.module.css";
import { MapDisplay } from "./MapDisplay";
import { useMapPane } from "./mapPane";

function MovingThemeLight() {
	const light = useRef<DirectionalLightType>(null);
	const motion = currentTheme.appearance.lighting.motion;
	useFrame(({ clock }) => {
		if (!light.current || !motion) return;
		const elapsed = clock.getElapsedTime();
		const speed = motion === "orbit" ? 0.075 : 0.18;
		const radius = motion === "orbit" ? 13 : 8;
		light.current.position.set(
			Math.cos(elapsed * speed) * radius,
			motion === "orbit" ? 12 : 15 + Math.sin(elapsed * 0.31) * 2,
			Math.sin(elapsed * speed) * radius,
		);
		light.current.intensity = motion === "caustic" ? 0.45 + Math.sin(elapsed * 0.7) * 0.12 : 0.25;
	});
	if (!motion) return null;
	return (
		<directionalLight
			ref={light}
			color={currentTheme.scene["--scene-moving-light"]}
			intensity={0.28}
		/>
	);
}

export function MapDiagram() {
	const { navigation, camera } = useMapPane();
	const store = navigation?.store ?? mapSelectionStore;
	const { focusedIds } = useCardFocus();
	const isFocused = focusedIds.length > 0;
	const [isLoading, setIsLoading] = useState(true);
	const [loadingChild, setLoadingChild] = useState<string | null>(null);
	useEffect(() => {
		const events = navigation?.events ?? window;
		const onLoading = (event: Event) =>
			setLoadingChild((event as CustomEvent<string | null>).detail);
		events.addEventListener("scryr-child-loading", onLoading);
		const unsubscribe = store.subscribe(() => {
			const selected = store.get().id;
			setLoadingChild((target) => (selected === target ? target : null));
		});
		return () => {
			unsubscribe();
			events.removeEventListener("scryr-child-loading", onLoading);
		};
	}, [navigation, store]);
	const selected = useSelectedMap(store);
	const [readyMap, setReadyMap] = useState<SelectedMap>();
	const onDiagramReady = useCallback((map: SelectedMap) => {
		setReadyMap(map);
		const id = map.id;
		setLoadingChild((target) => (target === id ? null : target));
	}, []);
	const { lighting, view } = currentTheme.appearance;
	const interacting = useRef(false);
	const cameraRef = useRef<PerspectiveCameraType>(null);

	const handleControlsMount = useCallback(
		(controls: OrbitControlsType | null) => {
			camera.setControls(controls);
		},
		[camera],
	);

	return (
		<ErrorBoundary name="Diagram" fallback={<div className={styles.error}>Map render failed.</div>}>
			<DiagramSurface
				className={styles.canvas}
				onCreated={({ setEvents }) =>
					setEvents({
						compute: (event, state) => {
							// Events originate on the shared canvas/DOM parent, not always the canvas.
							const bounds = state.gl.domElement.getBoundingClientRect();
							state.pointer.set(
								((event.clientX - bounds.left) / bounds.width) * 2 - 1,
								-((event.clientY - bounds.top) / bounds.height) * 2 + 1,
							);
							state.raycaster.setFromCamera(state.pointer, state.camera);
						},
					})
				}
				shadows="percentage"
				gl={{
					alpha: true,
					preserveDrawingBuffer: true,
					localClippingEnabled: true,
				}}
			>
				<PerspectiveCamera
					ref={cameraRef}
					makeDefault
					fov={view.fov}
					position={view.position}
					near={0.1}
					far={1000}
				/>
				<ambientLight intensity={lighting.ambient} />
				<hemisphereLight
					args={[
						lighting.hemisphere.sky,
						lighting.hemisphere.ground,
						lighting.hemisphere.intensity,
					]}
				/>
				{lighting.fill.map((light) => (
					<directionalLight key={light.position.join(",")} {...light} />
				))}
				{lighting.reflections.length > 0 && (
					<Environment resolution={128} frames={1}>
						{lighting.reflections.map((light) => (
							<Lightformer key={light.position.join(",")} {...light} target={[0, 0, 0]} />
						))}
					</Environment>
				)}
				<directionalLight
					castShadow
					{...lighting.key}
					shadow-mapSize-width={2048}
					shadow-mapSize-height={2048}
					shadow-bias={-0.00015}
					shadow-radius={3}
					shadow-camera-near={1}
					shadow-camera-far={80}
					shadow-camera-left={-30}
					shadow-camera-right={30}
					shadow-camera-top={30}
					shadow-camera-bottom={-30}
				/>
				<MovingThemeLight />
				<CardFocusScene>
					<MapDisplay
						selected={selected}
						onLoadingChange={setIsLoading}
						onDiagramReady={onDiagramReady}
					/>
				</CardFocusScene>
				<OrbitControls
					onStart={() => {
						interacting.current = true;
					}}
					onEnd={() => {
						interacting.current = false;
					}}
					onChange={() => {
						if (interacting.current && readyMap === selected && !isLoading)
							trackDemo("demo_camera_moved");
					}}
					enabled={!isFocused}
					makeDefault
					ref={handleControlsMount}
					rotateSpeed={0.5}
					panSpeed={0.5}
					zoomSpeed={0.25}
					target={[0, 0, 0]}
					maxPolarAngle={Math.PI / 2 - Math.PI / 18}
					minPolarAngle={0}
				/>
			</DiagramSurface>
			<div
				aria-hidden="true"
				className={styles.childCover}
				data-loading-child={loadingChild ?? undefined}
				data-returning-parent={
					selected.returnFromBlock && !loadingChild
						? readyMap === selected
							? "revealing"
							: "waiting"
						: undefined
				}
			>
				{loadingChild && <Loading />}
			</div>
			{isLoading && (
				<div className={styles.loading} style={{ color: "var(--foreground)" }}>
					<Loading />
				</div>
			)}
		</ErrorBoundary>
	);
}
