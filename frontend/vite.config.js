import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { fileURLToPath } from 'node:url'
import { HOME_FAQ } from './src/homeFaq.js'

const FAQ_SLOT = '<!-- home-faq -->'
const escapeHtml = text => text.replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c])

// Writes the home FAQ into index.html for crawlers that do not run JavaScript.
const homeFaq = {
  name: 'home-faq',
  transformIndexHtml(html) {
    if (!html.includes(FAQ_SLOT)) return html
    const items = HOME_FAQ.map(([question, answer]) => `<h3>${escapeHtml(question)}</h3>\n          <p>${escapeHtml(answer)}</p>`)
    const schema = {
      '@context': 'https://schema.org',
      '@type': 'FAQPage',
      mainEntity: HOME_FAQ.map(([question, answer]) => ({ '@type': 'Question', name: question, acceptedAnswer: { '@type': 'Answer', text: answer } })),
    }
    return {
      html: html.replace(FAQ_SLOT, () => `<section style="margin-top: 40px;">\n          <h2>Preguntas frecuentes</h2>\n          ${items.join('\n          ')}\n        </section>`),
      tags: [{ tag: 'script', attrs: { type: 'application/ld+json' }, children: JSON.stringify(schema), injectTo: 'head' }],
    }
  },
}

export default defineConfig({
  plugins: [react(), homeFaq],
  build: { rollupOptions: { input: {
    main: fileURLToPath(new URL('./index.html', import.meta.url)),
    admin: fileURLToPath(new URL('./admin-panel/index.html', import.meta.url)),
  } } },
  server: {
    port: 3000,
    proxy: {
      '/admin-panel/api': { target: 'http://localhost:8787', changeOrigin: true },
      '/rooms': {
        target: 'http://localhost:8787',
        changeOrigin: true,
        ws: true,
      },
    },
  },
})
