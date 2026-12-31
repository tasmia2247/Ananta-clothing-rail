import { defineConfig, type ProxyOptions } from "vite"
import react from "@vitejs/plugin-react"
import { fileURLToPath } from "node:url"

// One codebase, three apps on their own ports: `vite --mode site | portal | admin`.
// Plain `vite` (no mode) serves every page from one port, as before.
const APPS: Record<string, { port: number; title: string }> = {
    site: { port: Number(process.env.SITE_PORT || 5173), title: "Ananta | B2B apparel manufacturing" },
    portal: { port: Number(process.env.PORTAL_PORT || 5174), title: "Ananta Buyer Portal" },
    admin: { port: Number(process.env.ADMIN_PORT || 5175), title: "Ananta Admin" },
}
const API = process.env.API_URL || "http://localhost:4000"
const url = (key: string, app: string) => process.env[key] || `http://localhost:${APPS[app].port}`

export default defineConfig(({ mode }) => {
    const app = APPS[mode] ? mode : "all"
    const conf = APPS[app] || { port: 5173, title: "Ananta Buyer Portal" }
    // The API picks the session cookie by app, so the admin login is separate from the buyer login.
    const proxy: ProxyOptions = { target: API, headers: app === "all" ? {} : { "X-Ananta-App": app } }
    return {
        plugins: [
            react(),
            { name: "ananta-title", transformIndexHtml: (html) => html.replace(/<title>.*<\/title>/, `<title>${conf.title}</title>`) },
        ],
        resolve: {
            // The Clothing Rail component only needs addPropertyControls/ControlType from Framer's runtime.
            alias: { framer: fileURLToPath(new URL("./src/framer-shim.ts", import.meta.url)) },
        },
        define: {
            "import.meta.env.VITE_APP": JSON.stringify(app),
            "import.meta.env.VITE_SITE_URL": JSON.stringify(url("SITE_URL", "site")),
            "import.meta.env.VITE_PORTAL_URL": JSON.stringify(url("PORTAL_URL", "portal")),
            "import.meta.env.VITE_ADMIN_URL": JSON.stringify(url("ADMIN_URL", "admin")),
        },
        // Separate dependency caches so the three dev servers can start together.
        cacheDir: `node_modules/.vite-${app}`,
        server: {
            port: conf.port,
            strictPort: app !== "all",
            proxy: { "/api": proxy, "/uploads": proxy },
        },
        preview: { port: conf.port },
        build: { outDir: app === "all" ? "dist/all" : `dist/${app}`, emptyOutDir: true },
    }
})
