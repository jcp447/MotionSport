import {defineConfig} from 'vitest/config'
import react from '@vitejs/plugin-react'
export default defineConfig({base:'/MotionSport/',plugins:[react()],test:{include:['tests/**/*.test.ts','src/**/*.test.ts'],exclude:['**/node_modules/**','**/e2e/**']}})
