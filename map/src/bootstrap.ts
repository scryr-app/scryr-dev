import { demoSession } from "./auth/demoSessionStore";
import { isDemoAuthMode } from "./auth/env";
import { loadTurnstile, turnstileSiteKey } from "./auth/turnstile";
import { trackDemo } from "./demoAnalytics";

trackDemo("demo_arrived");

if (isDemoAuthMode && turnstileSiteKey && !demoSession.get()) {
	// The challenge reuses this request and handles failures once mounted.
	void loadTurnstile().catch(() => {});
}

void import("./main.tsx");
