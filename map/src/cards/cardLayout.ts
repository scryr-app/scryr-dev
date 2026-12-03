import type { ReactNode } from "react";

const offsetsByCount = [
	[],
	[0],
	[-0.1, 0.1],
	[0, 0.2, -0.2],
	[-0.15, -0.05, 0.05, 0.15],
	[-0.2, -0.1, 0, 0.1, 0.2],
	[-0.25, -0.15, -0.05, 0.05, 0.15, 0.25],
	[-0.3, -0.2, -0.1, 0, 0.1, 0.2, 0.3],
];

/** Assign a physical slot to each card in manifest order. */
export function getCardLayout<T extends { content: ReactNode }>(cards: T[]) {
	const offsets =
		offsetsByCount[cards.length] ??
		cards.map((_, index) => (0.6 * index) / (cards.length - 1) - 0.3);
	return cards.map((card, index) => ({ ...card, zOffset: offsets[index] ?? 0 }));
}
