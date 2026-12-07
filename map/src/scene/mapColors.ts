import { currentTheme } from "@/theme/theme";

const REGION_COLOR_COUNT = 10;

export function getRegionColor(tag: string) {
	const tagHash = tag.split("").reduce((acc, c) => acc + c.charCodeAt(0), 0);
	return currentTheme.getRegionColorByIndex(tagHash % REGION_COLOR_COUNT);
}
