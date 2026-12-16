import { defineConfig, lazyPlugins } from "vite-plus";
import babel from "@rolldown/plugin-babel";
import { devtools } from "@tanstack/devtools-vite";
import viteReact, { reactCompilerPreset } from "@vitejs/plugin-react";

import { fileURLToPath, URL } from "node:url";
// https://vitejs.dev/config/
export default defineConfig({
	// Frozen npm installs clear node_modules, so keep active caches outside it.
	cacheDir: ".cache/vite",
	test: {
		fsModuleCachePath: fileURLToPath(new URL("./.cache/vitest", import.meta.url)),
	},
	fmt: {
		useTabs: true,
		ignorePatterns: [
			"src/graphql/generated.ts",
			"src/graphql/schema.generated.ts",
			"src/pyodide/sdkSources.generated.json",
			"src/icons/**/*.svg",
			"package-lock.json",
		],
	},
	lint: {
		ignorePatterns: [
			"src/graphql/generated.ts",
			"src/graphql/schema.generated.ts",
			"src/pyodide/sdkSources.generated.json",
			"src/icons/**/*.svg",
		],
		jsPlugins: [{ name: "vite-plus", specifier: "vite-plus/oxlint-plugin" }],
		plugins: ["eslint", "typescript", "unicorn", "oxc", "react"],
		categories: { correctness: "error" },
		rules: {
			"react/rules-of-hooks": "error",
			"react/exhaustive-deps": "error",
			"vite-plus/prefer-vite-plus-imports": "error",
		},
		options: { typeAware: true, typeCheck: true },
	},
	worker: { format: "es" },
	plugins: lazyPlugins(() => [
		devtools({
			injectSource: {
				enabled: false,
			},
		}),
		{
			name: "preload-main",
			apply: "build",
			transformIndexHtml(_html, { bundle }) {
				// Keep the main download discoverable before the demo bootstrap executes.
				for (const chunk of Object.values(bundle ?? {})) {
					if (chunk.type === "chunk" && chunk.facadeModuleId?.endsWith("/src/main.tsx")) {
						return [{ tag: "link", attrs: { rel: "modulepreload", href: "/" + chunk.fileName } }];
					}
				}
			},
		},
		viteReact(),
		babel({
			// Vite serves optimized dependencies from .cache/vite, outside node_modules.
			include: /[/\\]map[/\\]src[/\\].*\.[jt]sx?(?:$|\?)/,
			presets: [reactCompilerPreset()],
		}),
	]),
	resolve: {
		alias: [
			{
				find: "@",
				replacement: fileURLToPath(new URL("./src", import.meta.url)),
			},
		],
	},
	server: {
		host: process.env.HOST ?? "localhost",
		port: Number(process.env.PORT ?? 3000),
		fs: {
			allow: [fileURLToPath(new URL("..", import.meta.url))],
		},
	},
	build: {
		chunkSizeWarningLimit: 20000,
	},
	define: {
		"process.env": {},
	},
	optimizeDeps: {
		rolldownOptions: {
			transform: {
				define: {
					global: "globalThis",
				},
			},
		},
	},
});
