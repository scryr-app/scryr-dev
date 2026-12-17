import { createContext, type ReactNode, useCallback, useContext, useState } from "react";
import { trackDemo } from "@/demoAnalytics";
import { CardType } from "@/graphql/schema.generated";
import type { MapCardType } from "./cardTypes";
import { CardFocusProvider } from "./CardFocusContext";

interface SelectedBlockState {
	name: string;
	lineNumber: number | null;
	selectionVersion: number;
}

interface MapTrayContextValue {
	activeCardType: MapCardType;
	toggleCard: (type: MapCardType) => void;
	getActiveCardKey: (blockId: string, defaultType?: MapCardType) => string;
	selectCardForBlock: (blockId: string, type: MapCardType, key?: string) => void;
	previewCardForBlock: (blockId: string, type: MapCardType, key?: string) => void;
	clearCardPreview: (blockId: string, key?: string) => void;
	selectedBlock: SelectedBlockState | null;
	selectBlock: (name: string, lineNumber: number | null) => void;
}

const MapTrayContext = createContext<MapTrayContextValue | null>(null);

/** Shares toolbar card selection with per-block choices from direct card clicks. */
export function MapTrayProvider({ children }: { children: ReactNode }) {
	const [sharedCardType, setSharedCardType] = useState<MapCardType | null>(null);
	const [blockCardTypes, setBlockCardTypes] = useState(
		() => new Map<string, { type: MapCardType; key: string }>(),
	);
	const [selectedBlock, setSelectedBlock] = useState<SelectedBlockState | null>(null);

	const [activeBlockId, setActiveBlockId] = useState<string | null>(null);
	const [hoveredCard, setHoveredCard] = useState<{
		blockId: string;
		type: MapCardType;
		key: string;
	} | null>(null);
	const previewCardForBlock = useCallback(
		(blockId: string, type: MapCardType, key: string = type) => {
			setHoveredCard({ blockId, type, key });
		},
		[],
	);
	const clearCardPreview = useCallback((blockId: string, key?: string) => {
		setHoveredCard((current) =>
			current?.blockId === blockId && (key === undefined || current.key === key) ? null : current,
		);
	}, []);
	const activeCardType =
		hoveredCard?.type ??
		(activeBlockId === null ? undefined : blockCardTypes.get(activeBlockId)?.type) ??
		sharedCardType ??
		CardType.Info;

	const toggleCard = (type: MapCardType) => {
		trackDemo("demo_card_selected");
		setSharedCardType(activeCardType === type ? CardType.Info : type);
		setBlockCardTypes(new Map());
		setHoveredCard(null);
	};

	const getActiveCardKey = (blockId: string, defaultType: MapCardType = CardType.Info) =>
		blockCardTypes.get(blockId)?.key ?? sharedCardType ?? defaultType;

	const selectCardForBlock = (blockId: string, type: MapCardType, key: string = type) => {
		trackDemo("demo_card_selected");
		setBlockCardTypes((previous) => new Map(previous).set(blockId, { type, key }));
		setActiveBlockId(blockId);
	};

	const selectBlock = (name: string, lineNumber: number | null) => {
		setActiveBlockId(name);
		setSelectedBlock((prev) => ({
			name,
			lineNumber,
			selectionVersion: (prev?.selectionVersion ?? 0) + 1,
		}));
	};

	return (
		<CardFocusProvider>
			<MapTrayContext.Provider
				value={{
					activeCardType,
					toggleCard,
					getActiveCardKey,
					selectCardForBlock,
					previewCardForBlock,
					clearCardPreview,
					selectedBlock,
					selectBlock,
				}}
			>
				{children}
			</MapTrayContext.Provider>
		</CardFocusProvider>
	);
}

/** Returns the toolbar selection and per-block card controls. Must be used inside MapTrayProvider. */
export function useMapTray() {
	const ctx = useContext(MapTrayContext);
	if (!ctx) throw new Error("useMapTray must be used within MapTrayProvider");
	return ctx;
}
