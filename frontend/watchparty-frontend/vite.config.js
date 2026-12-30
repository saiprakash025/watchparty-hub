import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'

// https://vite.dev/config/
export default defineConfig(({ command, mode }) => {
  const { VITE_API_URL } = loadEnv(mode, process.cwd())
  if (command === 'build' && !VITE_API_URL) {
    throw new Error('VITE_API_URL is not set, for example https://your-backend.example.com/api')
  }

  return {
    plugins: [react()],
    server: {
      port: 5173
    }
  }
});
