import type { TypedDocumentString } from "./generated";
import { getOperationAST, parse, print, type DocumentNode } from "graphql";
import { demoSession } from "@/auth/demoSessionStore";
import {
	isDemoAuthMode,
	isLocalAuthMode,
	isScryrLocalAuthMode,
	runtimeConfig,
	scryrAuthMode,
} from "@/auth/env";

// VITE_GRAPHQL_ENDPOINT is baked in at build time.
// Set via the root `mise.toml` or a local override in untracked `mise.local.toml`.
const DEFAULT_GRAPHQL_PATH = "/graphql";
const CONFIGURED_GRAPHQL_ENDPOINT =
	runtimeConfig?.graphqlEndpoint ?? import.meta.env.VITE_GRAPHQL_ENDPOINT ?? DEFAULT_GRAPHQL_PATH;
export const GRAPHQL_ENDPOINT = resolveGraphqlEndpoint(CONFIGURED_GRAPHQL_ENDPOINT);
type ClerkTokenGetter = () => Promise<string | null>;

let clerkTokenGetter: ClerkTokenGetter | null = null;

export function setClerkTokenGetter(getter: ClerkTokenGetter | null): void {
	clerkTokenGetter = getter;
}

function browserOrigin(): string | undefined {
	return typeof window === "undefined" ? undefined : window.location.origin;
}

export function resolveGraphqlEndpoint(
	configuredEndpoint: string | undefined,
	origin = browserOrigin(),
): string {
	const endpoint = configuredEndpoint?.trim() || DEFAULT_GRAPHQL_PATH;

	if (endpoint.startsWith("/") && origin) {
		return new URL(endpoint, origin).toString();
	}

	return endpoint;
}

export function resolveSameOriginGraphqlEndpoint(origin = browserOrigin()): string {
	return resolveGraphqlEndpoint(DEFAULT_GRAPHQL_PATH, origin);
}

export function shouldRetrySameOriginGraphqlEndpoint(
	endpoint: string,
	authMode = scryrAuthMode,
	origin = browserOrigin(),
): boolean {
	if (!isScryrLocalAuthMode(authMode) || !origin) {
		return false;
	}

	const sameOriginEndpoint = resolveSameOriginGraphqlEndpoint(origin);
	if (endpoint === sameOriginEndpoint) {
		return false;
	}

	try {
		const parsedEndpoint = new URL(endpoint, origin);
		return ["localhost", "127.0.0.1", "::1"].includes(parsedEndpoint.hostname);
	} catch {
		return false;
	}
}

/** Returns the request function consumed by generated React Query hooks. */
export function graphqlFetcher<TData, TVariables>(
	query: string | DocumentNode | TypedDocumentString<unknown, unknown>,
	variables?: TVariables,
	signal?: AbortSignal,
) {
	return async (): Promise<TData> => {
		const token = isDemoAuthMode ? demoSession.get()?.token : await clerkTokenGetter?.();
		if (!token && !isLocalAuthMode) {
			throw new Error(
				isDemoAuthMode
					? "Demo verification required."
					: "Missing Clerk session token. Please sign in.",
			);
		}

		const source = query instanceof String ? query.toString() : query;
		const document = typeof source === "string" ? parse(source) : source;
		const request: RequestInit = {
			method: "POST",
			...(signal && { signal }),
			headers: {
				Accept: "application/graphql-response+json, application/json",
				"Content-Type": "application/json",
				...(token && { Authorization: `Bearer ${token}` }),
			},
			body: JSON.stringify({
				query: typeof source === "string" ? source : print(document),
				variables,
				operationName: getOperationAST(document)?.name?.value,
			}),
		};

		let response: Response;
		try {
			response = await fetch(GRAPHQL_ENDPOINT, request);
		} catch (error) {
			if (signal?.aborted) throw error;
			if (!shouldRetrySameOriginGraphqlEndpoint(GRAPHQL_ENDPOINT)) {
				const message = error instanceof Error ? error.message : "Unknown GraphQL request error.";
				throw new Error(`Failed to reach GraphQL API at ${GRAPHQL_ENDPOINT}: ${message}`);
			}
			response = await fetch(resolveSameOriginGraphqlEndpoint(), request);
		}

		if (isDemoAuthMode && response.status === 401 && token === demoSession.get()?.token) {
			demoSession.set(null);
		}
		const result = (await response.json().catch(() => null)) as {
			data?: TData;
			errors?: { message: string }[];
		} | null;
		if (!response.ok || result?.errors?.length || result?.data === undefined) {
			const message = result?.errors?.map((error) => error.message).join("; ");
			throw new Error(
				`GraphQL API returned an error: ${message || `HTTP ${response.status} (no valid GraphQL result)`}`,
			);
		}
		return result.data;
	};
}
