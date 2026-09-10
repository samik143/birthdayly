// Vite's config file -- tells Vite how to build/serve this project.
import { defineConfig } from "vite";      // helper that gives editor autocomplete for the config object below
import react from "@vitejs/plugin-react"; // the plugin that teaches Vite how to compile JSX

// defineConfig just returns whatever object you pass it -- it exists purely for typing/autocomplete.
export default defineConfig({
  plugins: [react()], // enable JSX/Fast Refresh support
});
