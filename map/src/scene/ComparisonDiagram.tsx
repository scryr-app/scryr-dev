import { ArrowLeft } from "lucide-react";
import { useState } from "react";
import type { SceneCamera } from "@/camera/cameraStore";
import { environmentLabels, type DiagramEnvironment } from "@/graphql/diagramEnvironment";
import { type DiagramOption, selectedMapFromScryrMap } from "@/graphql/diagramNavigation";
import { createMapSelectionStore, type SelectedMap } from "@/graphql/sampleStore";
import { MapDiagram } from "./MapDiagram";
import { MapPaneContext, type MapPaneNavigation } from "./mapPane";
import styles from "./MapSceneShell.module.css";

export function ComparisonDiagram({
	map,
	environment,
	camera,
	themeId,
	hideControls,
}: {
	map: DiagramOption;
	environment: DiagramEnvironment;
	camera: SceneCamera;
	themeId: string;
	hideControls: boolean;
}) {
	const [parents, setParents] = useState<SelectedMap[]>([]);
	const [navigation] = useState<MapPaneNavigation>(() => {
		const store = createMapSelectionStore(selectedMapFromScryrMap(map));
		return {
			store,
			events: new EventTarget(),
			open(diagram, block) {
				const parent = { ...store.get(), returnFromBlock: block };
				setParents((previous) => [...previous, parent]);
				store.set(selectedMapFromScryrMap(diagram));
			},
		};
	});
	const parent = parents.at(-1);
	return (
		<section
			className={styles.comparison}
			aria-label={`${environmentLabels[environment]} environment`}
		>
			<MapPaneContext.Provider value={{ id: map.scryIdentifier, navigation, camera }}>
				<MapDiagram key={themeId} />
			</MapPaneContext.Provider>
			<span className={styles.comparisonLabel}>{environmentLabels[environment]}</span>
			{parent && !hideControls && (
				<button
					type="button"
					className={styles.comparisonBack}
					onClick={() => {
						setParents((previous) => previous.slice(0, -1));
						navigation.store.set(parent);
					}}
				>
					<ArrowLeft size={15} aria-hidden="true" /> Back
				</button>
			)}
		</section>
	);
}
