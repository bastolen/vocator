import starlight from '@astrojs/starlight'
import { satteri } from '@astrojs/markdown-satteri'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'astro/config'
import linksValidator from 'starlight-links-validator'
import starlightOpenAPI, { openAPISidebarGroups } from 'starlight-openapi'
import { writeOpenApi } from './src/openapi.mjs'
import { pageLinks } from './src/page-links.mjs'

/** Where the site will be. Nothing else has to change for another address. */
const site = 'https://docs.vocator.app'
const repository = 'https://github.com/bastolen/vocator'

export default defineConfig({
  site,
  publicDir: '../web/public/assets',
  markdown: { processor: satteri({ mdastPlugins: [pageLinks] }) },
  integrations: [
    starlight({
      title: 'Vocator',
      description: 'How to install, use and extend Vocator, open source marketing automation.',
      logo: { src: '../web/public/assets/logo.svg', alt: 'Vocator', replacesTitle: true },
      favicon: '/favicon.svg',
      social: [{ icon: 'github', label: 'GitHub', href: repository }],
      editLink: { baseUrl: `${repository}/edit/main/docs/` },
      customCss: ['./src/style.css'],
      // Only the first page has `hero` in its front matter.
      components: { Hero: './src/components/Landing.astro' },
      // A new page in one of these folders appears by itself, in the order of its front matter.
      sidebar: [
        { label: 'Welcome', link: '/' },
        { label: 'Install', items: [{ autogenerate: { directory: 'install' } }] },
        { label: 'Use', items: [{ autogenerate: { directory: 'use' } }] },
        {
          label: 'API',
          items: [{ autogenerate: { directory: 'api' } }, ...openAPISidebarGroups],
        },
        { label: 'Plugins', items: [{ autogenerate: { directory: 'plugins' } }] },
        { label: 'Develop', items: [{ autogenerate: { directory: 'develop' } }] },
      ],
      // Links to localhost are for the reader's own Vocator.
      plugins: [
        starlightOpenAPI([
          {
            ...{ base: 'api/requests', schema: await writeOpenApi() },
            sidebar: { label: 'Requests', collapsed: false },
          },
        ]),
        linksValidator({ exclude: ['/storybook/'], errorOnLocalLinks: false }),
      ],
    }),
  ],
  vite: { plugins: [tailwindcss()] },
})
