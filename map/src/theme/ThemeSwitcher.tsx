import { Check, Moon, Sun } from "lucide-react";
import { Fragment, useState } from "react";
import styles from "./ThemeSwitcher.module.css";
import { setThemePreset, type ThemeId, ThemePresets, useTheme } from "./theme";

const sourceThemeMembers = {
	IndustrialForest: "INDUSTRIAL_FOREST",
	LightningNeon: "LUMINOUS_CRYSTAL",
	ScholarsGrimoire: "SCHOLARLY_GRIMOIRE",
	CelestialObservatory: "CELESTIAL_OBSERVATORY",
	PorcelainReverie: "PORCELAIN_REVERIE",
	SunkenSanctuary: "SUNKEN_SANCTUARY",
	VelvetOracle: "VELVET_ORACLE",
} satisfies Record<ThemeId, string>;

export interface ThemeOptionsProps {
	onSelect?: (id: ThemeId, member: string) => void;
	source?: {
		entrypoint: string;
		theme?: string | null;
		previewChanged: boolean;
		disabled: boolean;
		update: (id: ThemeId, member: string) => Promise<string | undefined>;
	};
}

export function ThemeOptions({ onSelect = setThemePreset, source }: ThemeOptionsProps) {
	const theme = useTheme();
	const [choice, setChoice] = useState<ThemeId>();
	const [result, setResult] = useState<{ message: string; error?: boolean }>();
	const [saving, setSaving] = useState(false);
	return (
		<fieldset aria-label="Diagram theme">
			<legend className={styles.legend}>Theme</legend>
			{(Object.keys(ThemePresets) as ThemeId[]).map((id) => {
				const preset = ThemePresets[id];
				const selected = theme.id === id;
				const Icon = preset.mode === "dark" ? Moon : Sun;
				return (
					<Fragment key={id}>
						<button
							type="button"
							aria-pressed={selected}
							disabled={saving}
							onClick={() => {
								onSelect(id, sourceThemeMembers[id]);
								setChoice(id);
								setResult(undefined);
							}}
							className={styles.option}
						>
							<Icon size={16} className={styles.icon} />
							<span className={styles.content}>
								<span className={styles.name}>{preset.name}</span>
								<span className={styles.description}>
									{preset.mode === "dark" ? "Dark Mode" : "Light Mode"} · {preset.description}
								</span>
							</span>
							{selected && <Check size={14} aria-label="Selected" />}
						</button>
						{choice === id &&
							source &&
							(id !== source.theme || source.previewChanged || saving || result) && (
								<div className={styles.sourceUpdate}>
									<label>
										<input
											type="checkbox"
											checked={saving || Boolean(result && !result.error)}
											disabled={saving || source.disabled || Boolean(result && !result.error)}
											onChange={async () => {
												setSaving(true);
												setResult(undefined);
												try {
													const message = await source.update(id, sourceThemeMembers[id]);
													if (message) setResult({ message });
												} catch (error) {
													setResult({
														message: String(error instanceof Error ? error.message : error),
														error: true,
													});
												} finally {
													setSaving(false);
												}
											}}
										/>
										Update {source.entrypoint}
									</label>
									{(saving || result) && (
										<span role={result?.error ? "alert" : "status"}>
											{saving ? "Saving theme…" : result?.message}
										</span>
									)}
								</div>
							)}
					</Fragment>
				);
			})}
		</fieldset>
	);
}
