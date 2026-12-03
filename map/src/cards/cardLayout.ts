import type { ReactNode } from "react";

/**
 * Calculate z-offset for cards based on total component count
 * Distributes cards evenly around the center (z=0)
 * Supports up to seven visible cards
 */
export function getCardLayout<T extends { components: ReactNode[] }>(cardConfigs: T[]) {
	// Calculate total component count
	const totalComponents = cardConfigs.reduce((sum, config) => sum + config.components.length, 0);

	// Clamp between 0-7
	const count = Math.max(0, Math.min(7, totalComponents));

	// Define offset patterns based on total component count
	const offsetPatterns: Record<number, number[]> = {
		0: [],
		1: [0],
		2: [-0.1, 0.1],
		3: [0, 0.2, -0.2],
		4: [-0.15, -0.05, 0.05, 0.15],
		5: [-0.2, -0.1, 0, 0.1, 0.2],
		6: [-0.25, -0.15, -0.05, 0.05, 0.15, 0.25],
		7: [-0.3, -0.2, -0.1, 0, 0.1, 0.2, 0.3],
	};

	const offsets = offsetPatterns[count] || [];

	// Empty categories do not consume a physical slot.
	let visibleIndex = 0;
	return cardConfigs.map((config) => {
		const zOffset = config.components.length > 0 ? (offsets[visibleIndex++] ?? 0) : 0;
		return { ...config, zOffset };
	});
}
