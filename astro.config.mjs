import { defineConfig } from 'astro/config'
import mdx from '@astrojs/mdx'
import sitemap from '@astrojs/sitemap'
import robotsTxt from 'astro-robots-txt'
import tailwind from '@tailwindcss/vite'
import { satteri } from '@astrojs/markdown-satteri'
import { hastPlugins, mdastPlugins } from './src/plugins/markdown.ts'
import { onRequest as weather } from './functions/api/weather.js'

// Astro dev serves static pages without running Cloudflare Pages Functions.
const weatherDev = {
    name: 'weather-pages-dev',
    configureServer(server) {
        server.middlewares.use('/api/weather', async (req, res, next) => {
            if (req.url.split('?')[0] !== '/') return next()
            try {
                const request = new Request('http://localhost/api/weather', {
                    method: req.method,
                    headers: req.headers,
                    body: req.method === 'POST' ? req : undefined,
                    duplex: 'half',
                })
                const response = await weather({ request })
                res.writeHead(response.status, Object.fromEntries(response.headers))
                res.end(await response.text())
            } catch (error) {
                next(error)
            }
        })
    },
}

// https://astro.build/config
export default defineConfig({
    site: 'https://elliott.diy',
    integrations: [mdx(), sitemap(), robotsTxt()],
    vite: {
        plugins: [tailwind(), weatherDev],
    },
    markdown: {
        // Video embeds + heading permalinks for .md and .mdx (see src/plugins/markdown.ts)
        processor: satteri({ mdastPlugins, hastPlugins }),
        shikiConfig: {
            // https://shiki.style/themes — dark colours are applied via CSS in global.css
            themes: {
                light: 'catppuccin-latte',
                dark: 'poimandres',
            },
            wrap: false,
        },
    },
})
