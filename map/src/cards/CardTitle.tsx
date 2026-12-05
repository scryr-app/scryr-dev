import { createContext, type ReactNode, useContext } from "react";
import { Maximize2, X } from "lucide-react";
import styles from "./CardContent.module.css";

export const CardContentInteractiveContext = createContext(true);
export const CardContentFocusedContext = createContext(false);
export const CardFocusedBlockContext = createContext<string | undefined>(undefined);

export const CardTitleContext = createContext<(() => void) | null>(null);

export const CardCloseContext = createContext<(() => void) | null>(null);

export function CardCloseButton() {
	const close = useContext(CardCloseContext);
	const enlarge = useContext(CardTitleContext);
	const action = close ?? enlarge;
	if (!action) return null;
	const label = close ? "Close focus mode" : "Enlarge card";
	return (
		<button
			type="button"
			className={styles.closeButton}
			onClick={action}
			aria-label={label}
			title={label}
		>
			{close ? <X size={18} aria-hidden="true" /> : <Maximize2 size={18} aria-hidden="true" />}
		</button>
	);
}

export function CardTitle({ icon, children }: { icon: ReactNode; children: ReactNode }) {
	const enlarge = useContext(CardTitleContext);
	const block = useContext(CardFocusedBlockContext);
	const title = (
		<>
			{icon}
			<span>
				{block ? <>{block} · </> : null}
				{children}
			</span>
		</>
	);
	return (
		<h2>
			{enlarge ? (
				<button
					type="button"
					className={styles.titleButton}
					onClick={enlarge}
					aria-label={block ? undefined : "Enlarge card"}
					title={block ? "Close focus mode" : undefined}
				>
					{title}
				</button>
			) : (
				title
			)}
		</h2>
	);
}
