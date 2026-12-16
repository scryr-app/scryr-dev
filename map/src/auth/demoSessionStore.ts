import { isDemoAuthMode } from "./env";

interface Session {
	token: string;
	expiresAt: number;
}

const storageKey = "scryr.demo.session";

function restore(): Session | null {
	if (!isDemoAuthMode) return null;
	try {
		const saved = JSON.parse(sessionStorage.getItem(storageKey) ?? "null");
		if (
			typeof saved?.token === "string" &&
			Number.isFinite(saved.expiresAt) &&
			saved.expiresAt > Date.now()
		) {
			return saved;
		}
	} catch {
		// Browsers may block storage. Keep this session in memory instead.
	}
	return null;
}

let session = restore();
const listeners = new Set<() => void>();

export const demoSession = {
	get: () => session,
	subscribe: (listener: () => void) => {
		listeners.add(listener);
		return () => {
			listeners.delete(listener);
		};
	},
	set(next: Session | null) {
		session = next;
		try {
			if (next) sessionStorage.setItem(storageKey, JSON.stringify(next));
			else sessionStorage.removeItem(storageKey);
		} catch {
			// Verification also works with in-memory sessions.
		}
		for (const listener of listeners) listener();
	},
};
