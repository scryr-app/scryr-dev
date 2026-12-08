import { translucent } from "@/theme/sceneColors";
import { useEffect, useMemo } from "react";
import * as THREE from "three";
import { currentTheme } from "./theme";

/** Soft material depth with only a hint of mineral facets. */
export function useWallTexture(color: string): THREE.CanvasTexture | null {
	const { wall, wallBrightness } = currentTheme.appearance.textures;
	const inks = currentTheme.scene;
	const texture = useMemo(() => {
		const size = 256;
		const surface = document.createElement("canvas");
		surface.width = surface.height = size;
		const ctx = surface.getContext("2d");
		if (!ctx) return null;
		ctx.fillStyle = new THREE.Color(color).multiplyScalar(wallBrightness).getStyle();
		ctx.fillRect(0, 0, size, size);
		if (wall === "ribbed") {
			// Fine grain and vertical ribs from the original industrial blocks.
			for (let i = 0; i < 4500; i++) {
				const x = (i * 73.31) % size,
					y = (i * 37.19) % size;
				ctx.fillStyle = translucent(inks["--scene-material-highlight"], 0.035);
				ctx.fillRect(x, y, 1, 1);
			}
			for (let x = 0; x < size; x += 8) {
				ctx.fillStyle = translucent(inks["--scene-material-highlight"], 0.04);
				ctx.fillRect(x, 0, 1, size);
				ctx.fillStyle = translucent(inks["--scene-material-shadow"], 0.03);
				ctx.fillRect(x + 4, 0, 1, size);
			}
		} else if (wall === "leather") {
			// Fine pores and shallow creases, with restrained gilt tooling.
			for (let i = 0; i < 7000; i++) {
				const x = (i * 67.13) % size,
					y = (i * 31.79) % size;
				ctx.fillStyle =
					i % 3 === 0
						? translucent(inks["--scene-texture-fiber"], 0.09)
						: translucent(inks["--scene-texture-depth"], 0.1);
				ctx.fillRect(x, y, 1.5, 0.7);
			}
			ctx.strokeStyle = translucent(inks["--scene-texture-engraving"], 0.48);
			ctx.lineWidth = 1.2;
			ctx.strokeRect(10, 10, size - 20, size - 20);
			ctx.strokeStyle = translucent(inks["--scene-texture-engraving"], 0.22);
			ctx.strokeRect(15, 15, size - 30, size - 30);
			for (const x of [24, size - 24]) {
				for (const y of [24, size - 24]) {
					ctx.beginPath();
					ctx.moveTo(x, y - 4);
					ctx.lineTo(x + 3, y);
					ctx.lineTo(x, y + 4);
					ctx.lineTo(x - 3, y);
					ctx.closePath();
					ctx.stroke();
				}
			}
		} else if (wall === "celestial") {
			// Radial instrument engraving, fine brass rulings and fixed star points.
			ctx.strokeStyle = translucent(inks["--scene-texture-engraving"], 0.34);
			ctx.lineWidth = 0.8;
			for (const radius of [34, 62, 94, 118]) {
				ctx.beginPath();
				ctx.ellipse(128, 128, radius, radius * 0.62, -0.34, 0, Math.PI * 2);
				ctx.stroke();
			}
			for (let i = 0; i < 80; i++) {
				const angle = (i * 2.39996) % (Math.PI * 2);
				const radius = 12 + ((i * 47) % 112);
				const x = 128 + Math.cos(angle) * radius;
				const y = 128 + Math.sin(angle) * radius * 0.72;
				ctx.fillStyle =
					i % 9 === 0
						? translucent(inks["--scene-texture-star-accent"], 0.9)
						: translucent(inks["--scene-texture-star"], 0.55);
				ctx.beginPath();
				ctx.arc(x, y, i % 9 === 0 ? 1.25 : 0.55, 0, Math.PI * 2);
				ctx.fill();
			}
			for (let y = 0; y < size; y += 3) {
				ctx.fillStyle = translucent(inks["--scene-texture-fiber"], 0.022);
				ctx.fillRect(0, y, size, 1);
			}
		} else if (wall === "porcelain") {
			const glaze = ctx.createRadialGradient(86, 64, 8, 128, 128, 190);
			glaze.addColorStop(0, translucent(inks["--scene-material-highlight"], 0.32));
			glaze.addColorStop(1, translucent(inks["--scene-texture-grain"], 0.08));
			ctx.fillStyle = glaze;
			ctx.fillRect(0, 0, size, size);
			ctx.strokeStyle = translucent(inks["--scene-texture-engraving"], 0.52);
			ctx.lineWidth = 2;
			ctx.strokeRect(8, 8, size - 16, size - 16);
			ctx.strokeStyle = translucent(inks["--scene-texture-ornament"], 0.32);
			ctx.lineWidth = 0.8;
			ctx.beginPath();
			ctx.moveTo(168, 8);
			ctx.lineTo(160, 34);
			ctx.lineTo(172, 54);
			ctx.lineTo(165, 78);
			ctx.lineTo(183, 101);
			ctx.stroke();
			for (const [x, y] of [
				[28, 30],
				[222, 222],
				[34, 218],
				[220, 35],
			]) {
				ctx.strokeStyle = translucent(inks["--scene-texture-engraving"], 0.42);
				ctx.beginPath();
				ctx.arc(x, y, 7, 0, Math.PI * 2);
				ctx.moveTo(x - 12, y);
				ctx.quadraticCurveTo(x, y - 10, x + 12, y);
				ctx.stroke();
			}
		} else if (wall === "sunkenStone") {
			const depth = ctx.createLinearGradient(0, 0, 0, size);
			depth.addColorStop(0, translucent(inks["--scene-texture-wave"], 0.24));
			depth.addColorStop(1, translucent(inks["--scene-texture-depth"], 0.3));
			ctx.fillStyle = depth;
			ctx.fillRect(0, 0, size, size);
			for (let band = -1; band < 10; band++) {
				ctx.strokeStyle = translucent(inks["--scene-texture-wave"], 0.28);
				ctx.lineWidth = 1.6;
				ctx.beginPath();
				for (let x = 0; x <= size; x += 2) {
					const y = band * 30 + Math.sin(x / 32 + band * 0.7) * 10;
					if (x === 0) ctx.moveTo(x, y);
					else ctx.lineTo(x, y);
				}
				ctx.stroke();
			}
		} else if (wall === "velvet") {
			// Broad directional shading and fine nap give the velvet its fabric depth.
			const nap = ctx.createLinearGradient(0, size, size, 0);
			nap.addColorStop(0, translucent(inks["--scene-texture-depth"], 0.14));
			nap.addColorStop(0.45, translucent(inks["--scene-texture-fiber"], 0.025));
			nap.addColorStop(0.7, translucent(inks["--scene-texture-fiber"], 0.16));
			nap.addColorStop(1, translucent(inks["--scene-texture-depth"], 0.05));
			ctx.fillStyle = nap;
			ctx.fillRect(0, 0, size, size);
			for (let i = 0; i < 5200; i++) {
				const x = (i * 73.17) % size;
				const y = (i * 41.39) % size;
				ctx.fillStyle =
					i % 3
						? translucent(inks["--scene-texture-fiber"], 0.065)
						: translucent(inks["--scene-texture-depth"], 0.055);
				ctx.fillRect(x, y, 0.6, 1.8);
			}
		} else {
			const depth = ctx.createLinearGradient(0, size, size, 0);
			depth.addColorStop(0, translucent(inks["--scene-material-shadow"], 0.16));
			depth.addColorStop(0.48, translucent(inks["--scene-material-highlight"], 0.02));
			depth.addColorStop(1, translucent(inks["--scene-material-highlight"], 0.035));
			ctx.fillStyle = depth;
			ctx.fillRect(0, 0, size, size);
			for (const [points, alpha] of [
				[[0, 0, 92, 0, 174, 256, 0, 198], 0.025],
				[[92, 0, 256, 0, 256, 62, 174, 256], 0.04],
				[[0, 198, 174, 256, 0, 256], 0.03],
			] as const) {
				ctx.beginPath();
				ctx.moveTo(points[0], points[1]);
				for (let i = 2; i < points.length; i += 2) ctx.lineTo(points[i], points[i + 1]);
				ctx.closePath();
				ctx.fillStyle = translucent(inks["--scene-material-highlight"], alpha);
				ctx.fill();
			}
		}
		const result = new THREE.CanvasTexture(surface);
		result.colorSpace = THREE.SRGBColorSpace;
		return result;
	}, [color, wall, wallBrightness, inks]);
	useEffect(() => () => texture?.dispose(), [texture]);
	return texture;
}

/** Diffuse core and feathered inner rim, applied as emission instead of paint. */
export function useCrystalGlowTexture(): THREE.CanvasTexture | null {
	const { glowCore, glowRim } = currentTheme.appearance.textures;
	const texture = useMemo(() => {
		const size = 128;
		const surface = document.createElement("canvas");
		surface.width = surface.height = size;
		const ctx = surface.getContext("2d");
		if (!ctx) return null;
		const pixels = ctx.createImageData(size, size);
		for (let y = 0; y < size; y++) {
			for (let x = 0; x < size; x++) {
				const u = x / (size - 1),
					v = y / (size - 1);
				const edge = Math.min(u, v, 1 - u, 1 - v);
				const core = Math.exp(-((u - 0.5) ** 2 + (v - 0.42) ** 2) * 7);
				const rim = Math.exp(-edge * 14);
				const value = Math.round(255 * Math.min(1, core * glowCore + rim * glowRim));
				const i = (y * size + x) * 4;
				pixels.data[i] = pixels.data[i + 1] = pixels.data[i + 2] = value;
				pixels.data[i + 3] = 255;
			}
		}
		ctx.putImageData(pixels, 0, 0);
		const result = new THREE.CanvasTexture(surface);
		result.colorSpace = THREE.SRGBColorSpace;
		return result;
	}, [glowCore, glowRim]);
	useEffect(() => () => texture?.dispose(), [texture]);
	return texture;
}

/**
 * Generates a bitmap texture for ground/region planes.
 * Produces a mottled gradient + tile-line pattern tinted to the given color.
 * The repeat is scaled by the plane's world dimensions.
 */
export function useGroundTexture(
	color: string,
	width: number,
	height: number,
): THREE.CanvasTexture | null {
	const wallStyle = currentTheme.appearance.textures.wall;
	const inks = currentTheme.scene;
	const groundTexture = useMemo(() => {
		const size = 512;
		const surface = document.createElement("canvas");
		surface.width = size;
		surface.height = size;
		const ctx = surface.getContext("2d");
		if (!ctx) return null;

		const baseColor = new THREE.Color(color);
		const dark = baseColor.clone().multiplyScalar(0.93);
		const light = baseColor.clone().multiplyScalar(1.01);
		const gradient = ctx.createLinearGradient(0, 0, size, size);
		gradient.addColorStop(0, `#${dark.getHexString()}`);
		gradient.addColorStop(1, `#${light.getHexString()}`);
		ctx.fillStyle = gradient;
		ctx.fillRect(0, 0, size, size);

		// Seed the grain so recreating the same texture produces the same pixels.
		let seed = 0x51c0;
		const grain = () => {
			seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
			return seed / 0x100000000;
		};
		for (let i = 0; i < 4000; i++) {
			const x = grain() * size;
			const y = grain() * size;
			const a = 0.004 + grain() * 0.012;
			ctx.fillStyle = translucent(inks["--scene-material-highlight"], a);
			ctx.fillRect(x, y, 1, 1);
			ctx.fillStyle = translucent(inks["--scene-material-shadow"], a * 0.6);
			ctx.fillRect(x + 0.5, y + 0.5, 1, 1);
		}

		// Soft tile lines.
		for (let x = 0; x <= size; x += 64) {
			ctx.fillStyle = translucent(inks["--scene-texture-grain"], 0.06);
			ctx.fillRect(x, 0, 1, size);
		}
		for (let y = 0; y <= size; y += 64) {
			ctx.fillStyle = translucent(inks["--scene-texture-grain"], 0.06);
			ctx.fillRect(0, y, size, 1);
		}

		// Carry the selected theme's surface language onto every region plane.
		if (wallStyle === "ribbed") {
			for (let x = 0; x < size; x += 16) {
				ctx.fillStyle = translucent(inks["--scene-material-highlight"], 0.045);
				ctx.fillRect(x, 0, 1, size);
				ctx.fillStyle = translucent(inks["--scene-material-shadow"], 0.035);
				ctx.fillRect(x + 7, 0, 1, size);
			}
		} else if (wallStyle === "crystal") {
			ctx.strokeStyle = translucent(inks["--scene-texture-ornament"], 0.12);
			ctx.lineWidth = 1;
			for (let x = -128; x < size; x += 96) {
				ctx.beginPath();
				ctx.moveTo(x, 0);
				ctx.lineTo(x + 160, size);
				ctx.lineTo(x + 230, 0);
				ctx.stroke();
			}
		} else if (wallStyle === "leather") {
			ctx.strokeStyle = translucent(inks["--scene-texture-engraving"], 0.2);
			ctx.lineWidth = 2;
			ctx.strokeRect(14, 14, size - 28, size - 28);
			ctx.strokeRect(22, 22, size - 44, size - 44);
			for (let i = 0; i < 1800; i++) {
				ctx.fillStyle =
					i % 3
						? translucent(inks["--scene-texture-depth"], 0.055)
						: translucent(inks["--scene-texture-fiber"], 0.04);
				ctx.fillRect((i * 67.13) % size, (i * 31.79) % size, 1.4, 0.7);
			}
		} else if (wallStyle === "celestial") {
			ctx.strokeStyle = translucent(inks["--scene-texture-engraving"], 0.24);
			ctx.lineWidth = 1;
			for (const radius of [68, 122, 182, 232]) {
				ctx.beginPath();
				ctx.ellipse(256, 256, radius, radius * 0.58, -0.34, 0, Math.PI * 2);
				ctx.stroke();
			}
			for (let i = 0; i < 76; i++) {
				ctx.fillStyle =
					i % 9
						? translucent(inks["--scene-texture-star"], 0.42)
						: translucent(inks["--scene-texture-star-accent"], 0.72);
				ctx.fillRect((i * 157) % 503, (i * 89) % 499, i % 9 ? 1 : 2, i % 9 ? 1 : 2);
			}
		} else if (wallStyle === "porcelain") {
			ctx.strokeStyle = translucent(inks["--scene-texture-engraving"], 0.24);
			ctx.lineWidth = 2;
			ctx.strokeRect(12, 12, size - 24, size - 24);
			for (const [x, y] of [
				[54, 54],
				[458, 458],
				[54, 458],
				[458, 54],
			]) {
				ctx.beginPath();
				ctx.arc(x, y, 13, 0, Math.PI * 2);
				ctx.moveTo(x - 22, y);
				ctx.quadraticCurveTo(x, y - 18, x + 22, y);
				ctx.stroke();
			}
			ctx.strokeStyle = translucent(inks["--scene-texture-ornament"], 0.07);
			ctx.beginPath();
			ctx.moveTo(350, 12);
			ctx.lineTo(338, 70);
			ctx.lineTo(354, 116);
			ctx.stroke();
		} else if (wallStyle === "velvet") {
			for (let i = 0; i < 4400; i++) {
				const x = (i * 73.17) % size;
				const y = (i * 41.39) % size;
				ctx.fillStyle =
					i % 3
						? translucent(inks["--scene-texture-fiber"], 0.04)
						: translucent(inks["--scene-texture-depth"], 0.035);
				ctx.fillRect(x, y, 0.7, 2);
			}
		}

		const texture = new THREE.CanvasTexture(surface);
		texture.wrapS = THREE.RepeatWrapping;
		texture.wrapT = THREE.RepeatWrapping;
		texture.repeat.set(Math.max(1, width / 2), Math.max(1, height / 2));
		texture.colorSpace = THREE.SRGBColorSpace;
		texture.needsUpdate = true;
		return texture;
	}, [color, width, height, wallStyle, inks]);
	useEffect(() => () => groundTexture?.dispose(), [groundTexture]);
	return groundTexture;
}

/** Paper fibers, darkened margins and a fine manuscript border; no image downloads. */
export function useCardTexture(): THREE.CanvasTexture | null {
	const style = currentTheme.appearance.textures.card;
	const inks = currentTheme.scene;
	const texture = useMemo(() => {
		if (!style) return null;
		const size = 512;
		const surface = document.createElement("canvas");
		surface.width = surface.height = size;
		const ctx = surface.getContext("2d");
		if (!ctx) return null;
		// Neutral surface shading preserves the material color applied by Three.js.
		const wash = ctx.createRadialGradient(256, 225, 50, 256, 256, 350);
		wash.addColorStop(0, inks["--scene-texture-glaze"]);
		wash.addColorStop(0.75, inks["--scene-texture-glaze-middle"]);
		wash.addColorStop(1, inks["--scene-texture-glaze-edge"]);
		ctx.fillStyle = wash;
		ctx.fillRect(0, 0, size, size);
		const grainCount = style === "oracle" ? 3500 : 9000;
		for (let i = 0; i < grainCount; i++) {
			const x = (i * 71.17) % size,
				y = (i * 43.73) % size;
			ctx.fillStyle =
				i % 2
					? translucent(inks["--scene-texture-depth"], 0.045)
					: translucent(inks["--scene-material-highlight"], 0.14);
			ctx.fillRect(x, y, 1 + (i % 4), 0.6);
		}
		if (style === "parchment" || style === "porcelain") {
			ctx.strokeStyle =
				style === "porcelain"
					? translucent(inks["--scene-texture-engraving"], 0.68)
					: translucent(inks["--scene-texture-engraving"], 0.4);
			ctx.lineWidth = 1;
			ctx.strokeRect(10, 10, size - 20, size - 20);
			ctx.strokeStyle =
				style === "porcelain"
					? translucent(inks["--scene-texture-ornament"], 0.52)
					: translucent(inks["--scene-texture-engraving"], 0.16);
			ctx.strokeRect(14, 14, size - 28, size - 28);
			// Small corner ornaments remain outside the reading area.
			for (const x of [18, size - 18])
				for (const y of [18, size - 18]) {
					ctx.beginPath();
					ctx.arc(x, y, 3, 0, Math.PI * 2);
					ctx.stroke();
				}
		}
		if (style === "porcelain") {
			// Painted cobalt sprigs and restrained gold-filled cracks.
			ctx.strokeStyle = translucent(inks["--scene-texture-engraving"], 0.52);
			for (const side of [-1, 1]) {
				ctx.beginPath();
				ctx.moveTo(256 + side * 210, 390);
				ctx.bezierCurveTo(256 + side * 160, 350, 256 + side * 190, 280, 256 + side * 135, 245);
				ctx.stroke();
				for (let i = 0; i < 4; i++) {
					ctx.beginPath();
					ctx.ellipse(256 + side * (180 - i * 12), 350 - i * 30, 12, 5, side * 0.6, 0, Math.PI * 2);
					ctx.stroke();
				}
			}
			ctx.strokeStyle = translucent(inks["--scene-texture-ornament"], 0.1);
			ctx.beginPath();
			ctx.moveTo(350, 10);
			ctx.lineTo(342, 53);
			ctx.lineTo(356, 84);
			ctx.lineTo(347, 120);
			ctx.stroke();
		}
		const paper = new THREE.CanvasTexture(surface);
		paper.colorSpace = THREE.SRGBColorSpace;
		return paper;
	}, [style, inks]);
	useEffect(() => () => texture?.dispose(), [texture]);
	return texture;
}
