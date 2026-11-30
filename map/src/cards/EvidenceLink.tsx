import type { ReactNode } from "react";

export function EvidenceLink({ url, children }: { url?: string | null; children: ReactNode }) {
	let href: string | undefined;
	try {
		const parsed = new URL(url ?? "");
		if (parsed.protocol === "https:" || parsed.protocol === "http:") href = parsed.href;
	} catch {
		// Invalid evidence links remain readable text.
	}
	return href ? (
		<a href={href} target="_blank" rel="noopener noreferrer">
			{children}
		</a>
	) : (
		<span>{children}</span>
	);
}
