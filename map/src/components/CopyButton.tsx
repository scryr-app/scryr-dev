import { Check, Copy } from "lucide-react";
import { useState } from "react";
import styles from "./CopyButton.module.css";

export function CopyButton({ value, label }: { value: string; label: string }) {
	const [copied, setCopied] = useState(false);
	const [copyFailed, setCopyFailed] = useState(false);
	return (
		<button
			type="button"
			className={styles.button}
			aria-label={copied ? `Copied ${label}` : `Copy ${label}`}
			title={copyFailed ? "Copy failed. Try again." : copied ? "Copied" : `Copy ${label}`}
			onClick={async (event) => {
				event.preventDefault();
				event.stopPropagation();
				try {
					await navigator.clipboard.writeText(value);
					setCopied(true);
					setCopyFailed(false);
				} catch {
					setCopyFailed(true);
				}
			}}
		>
			{copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
		</button>
	);
}
