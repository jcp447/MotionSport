import {defineConfig} from 'vitest/config'
import react from '@vitejs/plugin-react'
import {readFileSync} from 'node:fs'
import type {Plugin} from 'vite'

// Serve identical local, pinned worker dependencies in dev and Pages builds.
function visionAssets(): Plugin {
  const root='node_modules/@mediapipe/tasks-vision/'
  const files=['vision.js',...['','_nosimd'].flatMap(s=>['js','wasm'].map(ext=>'vision_wasm'+s+'_internal.'+ext))]
  const source=(file:string)=>file==='vision.js'
    ? 'self.vision=(function(exports){'+readFileSync(root+'vision_bundle.cjs','utf8')+'\nreturn exports})({});'
    : readFileSync(root+'wasm/'+file)
  return {
    name:'local-pose-runtime',
    configureServer(server){
      server.middlewares.use((req,res,next)=>{
        const file=req.url?.split('?')[0].split('/').pop()
        if(!req.url?.includes('/body/') || !file || !files.includes(file))return next()
        res.setHeader('Content-Type',file.endsWith('.js')?'application/javascript':'application/wasm')
        res.end(source(file))
      })
    },
    generateBundle(){
      for(const file of files)this.emitFile({type:'asset',fileName:'downloads/body/'+file,source:source(file)})
    }
  }
}
export default defineConfig({base:'/MotionSport/',plugins:[react(),visionAssets()],test:{include:['tests/**/*.test.ts','src/**/*.test.ts'],exclude:['**/node_modules/**','**/e2e/**']}})
