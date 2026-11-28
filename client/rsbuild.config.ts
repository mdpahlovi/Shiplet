import { defineConfig } from '@rsbuild/core'
import { pluginReact } from '@rsbuild/plugin-react'
import { pluginTailwindcss } from '@rsbuild/plugin-tailwindcss'
import { tanstackRouter } from '@tanstack/router-plugin/rspack'

export default defineConfig({
    server: {
        port: 3000,
        proxy: {
            '/api': { target: 'http://localhost:4000', changeOrigin: false, ws: true },
            '/openapi': { target: 'http://localhost:4000', changeOrigin: false },
            '/public': { target: 'http://localhost:4000', changeOrigin: false },
        },
    },
    source: {
        entry: {
            index: './src/main.tsx',
        },
    },
    html: {
        mountId: 'app',
        title: 'Shiplet',
    },
    plugins: [pluginReact(), pluginTailwindcss()],
    tools: {
        rspack: {
            plugins: [
                tanstackRouter({
                    target: 'react',
                    autoCodeSplitting: true,
                }),
            ],
        },
    },
})
