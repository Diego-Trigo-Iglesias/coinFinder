// @ts-nocheck
import { defineConfig } from 'astro/config';
import vercel from '@astrojs/vercel';
import react from '@astrojs/react';
import tailwindcss from '@tailwindcss/vite';
import clerk from '@clerk/astro';

// En desarrollo Astro no pasa .env a process.env, de donde lee src/config
try {
  process.loadEnvFile();
} catch {
  // Sin .env (Vercel, CI): las variables ya están en el entorno
}

// El navegador solo ve las variables PUBLIC_: sin esta, Clerk no pinta el formulario de acceso
const clerkKey = process.env.CLERK_PUBLISHABLE_KEY || process.env.VITE_CLERK_PUBLISHABLE_KEY;
if (clerkKey) process.env.PUBLIC_CLERK_PUBLISHABLE_KEY ||= clerkKey;

export default defineConfig({
  adapter: vercel(),

  integrations: [react(), clerk()],

  // Optimizaciones de compilación
  build: {
    inlineStylesheets: 'auto',
    assets: 'assets'
  },

  dev: {
    server: {
      host: '0.0.0.0'
    }
  },

  vite: {
    plugins: [tailwindcss()],
    server: {
      host: '0.0.0.0'
    },
    ssr: {
      external: ['better-sqlite3'],
      noExternal: []
    },
    build: {
      minify: 'terser',
      terserOptions: {
        compress: {
          drop_console: true
        }
      },
      rollupOptions: {
        external: ['better-sqlite3'],
        output: {
          codeSplitting: {
            groups: [
              {
                name: 'vendor',
                test: /node_modules[\\/](react|react-dom)([\\/]|$)/
              }
            ]
          }
        }
      }
    }
  }
});
