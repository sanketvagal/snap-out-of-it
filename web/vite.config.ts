import { defineConfig } from 'vite'

export default defineConfig({
  base: './', // works from any folder, such as github.io/snap-out-of-it/
  worker: { format: 'es' },
})
