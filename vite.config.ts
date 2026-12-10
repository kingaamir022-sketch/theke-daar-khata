import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
// base './' so the built app also runs from file:// (Electron desktop)
// and inside the Capacitor Android app, not only from a web server root.
export default defineConfig({ base: './', plugins: [react(), tailwindcss()] });
