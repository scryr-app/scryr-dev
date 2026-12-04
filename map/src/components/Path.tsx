import { CopyButton } from "./CopyButton";
import styles from "./Path.module.css";

export function Path({ path }: { path: string }) {
	return (
		<span className={styles.path}>
			{path}
			{path && <CopyButton value={path} label={path} />}
		</span>
	);
}
