import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { ALAMAT } from './src/data.js';

// {{ALAMAT}} di index.html diisi dari src/data.js
export default defineConfig({ plugins: [react(), { name: 'alamat', transformIndexHtml: (h) => h.replaceAll('{{ALAMAT}}', ALAMAT) }] });
