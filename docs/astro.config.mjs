import { defineConfig } from 'astro/config';
import starlight from '@astrojs/starlight';

export default defineConfig({
  site: 'https://scryr.dev',
  integrations: [
    starlight({
      title: 'Scryr',
      description: 'Build interactive 3D architecture diagrams with Python. Explore service connections, inspect test results and live metrics, and compare environments.',
      favicon: '/favicon.svg',
      logo: { src: './public/favicon.svg', alt: 'Scryr' },
      components: {
        Header: './src/components/Header.astro',
        TwoColumnContent: './src/components/TwoColumnContent.astro',
        PageFrame: './src/components/PageFrame.astro',
        ThemeProvider: './src/components/DarkTheme.astro',
        ThemeSelect: './src/components/NoThemeSelect.astro',
      },
      customCss: ['./src/styles/custom.css'],
      social: [{ icon: 'github', label: 'GitHub', href: 'https://github.com/scryr-app/scryr-dev' }],
      editLink: { baseUrl: 'https://github.com/scryr-app/scryr-dev/edit/main/docs/' },
      sidebar: [
        { label: 'Start Here', items: [
          { label: 'Overview', slug: 'index' },
          { label: 'Getting started', slug: 'getting-started' },
          { label: 'Philosophy of Scryr', slug: 'philosophy-of-scryr' },
          { label: 'Generate with an LLM', slug: 'llm-prompt' },
          { label: 'Explore Northwind Commerce', slug: 'northwind-walkthrough' },
        ] },
        { label: 'Model your architecture', items: [
          { label: 'Scry language', slug: 'manifests' },
          { label: 'Connections and relationships', slug: 'connections' },
          { label: 'Child diagrams', slug: 'child-diagrams' },
          { label: 'Compare environments', slug: 'environments' },
          { label: 'Diagram themes', slug: 'themes' },
        ] },
        { label: 'Bring your architecture to life', items: [
          { label: 'Collectors, reports and cards', slug: 'collectors' },
          { label: 'Tests', slug: 'tests' },
          { label: 'Vulnerabilities', slug: 'vulnerabilities' },
          { label: 'Settings and secrets', slug: 'settings' },
          { label: 'Metrics', slug: 'metrics' },
          { label: 'Local runtime', slug: 'runtime' },
        ] },
        { label: 'Developer reference', items: [
          { label: 'Python SDK', slug: 'python-sdk' },
          { label: 'CLI reference', slug: 'cli' },
          { label: 'Forge and developer tooling', slug: 'forge' },
          { label: 'Generate code from JSON Schema', slug: 'code-generation' },
          { label: 'Integrations', slug: 'integrations' },
          { label: 'Editor highlighting', slug: 'editors' },
        ] },
      ],
      head: [
        { tag: 'meta', attrs: { name: 'theme-color', content: '#090611' } },
        { tag: 'link', attrs: { rel: 'preconnect', href: 'https://fonts.googleapis.com' } },
        { tag: 'link', attrs: { rel: 'preconnect', href: 'https://fonts.gstatic.com', crossorigin: 'anonymous' } },
        { tag: 'link', attrs: { rel: 'stylesheet', href: 'https://fonts.googleapis.com/css2?family=Cinzel+Decorative:wght@400;700;900&family=Source+Code+Pro:wght@400;500;600;700&display=swap' } },
      ],
    }),
  ],
});
