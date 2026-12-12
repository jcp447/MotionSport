import * as THREE from 'three'
import { seeded } from './shapes'

/** One repeatable tile with independent clay, turf, textile and timber channels. */
export function tennisMaterial(material: THREE.MeshStandardMaterial, indoorWood = false) {
  const size = 128
  const pixels = new Uint8Array(size*size*4)
  const random = seeded(3810)
  for (let y=0; y<size; y++) for (let x=0; x<size; x++) {
    const u = x*Math.PI*2/size, v = y*Math.PI*2/size
    const index = (y*size+x)*4
    const grit = random()-.5
    const patches = Math.sin(3*u+Math.sin(2*v))*.4+Math.cos(2*v-u)*.25
    pixels[index] = 128 + 66*patches + 97*grit + Math.sin(26*v)*13
    pixels[index+1] = 128 + 74*patches + 114*grit + Math.sin(37*u+v)*18
    pixels[index+2] = 128 + 128*grit + Math.sin(30*u)*Math.cos(26*v)*44
    pixels[index+3] = 128 + 111*grit + Math.sin(16*u+Math.sin(v+2*u))*54
  }
  const tile = new THREE.DataTexture(pixels,size,size)
  tile.wrapS = tile.wrapT = THREE.RepeatWrapping
  tile.magFilter = THREE.LinearFilter
  tile.minFilter = THREE.LinearMipmapLinearFilter
  tile.generateMipmaps = true
  tile.needsUpdate = true
  material.onBeforeCompile = shader => {
    shader.uniforms.surfaceTile = {value:tile}
    shader.vertexShader = shader.vertexShader.replace('#include <common>', `
      #include <common>
      attribute vec4 grain;
      varying vec4 vGrain;
      varying vec2 vGrainUv;
      ${indoorWood ? 'varying vec3 vBowlingPosition;' : ''}
    `).replace('#include <uv_vertex>', `
      #include <uv_vertex>
      vGrain = grain;
      vGrainUv = uv;
      ${indoorWood ? 'vBowlingPosition = position;' : ''}
    `)
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `
      #include <common>
      uniform sampler2D surfaceTile;
      ${indoorWood ? 'varying vec3 vBowlingPosition;' : ''}
      varying vec4 vGrain;
      varying vec2 vGrainUv;
    `).replace('#include <color_fragment>', `
      #include <color_fragment>
      float detail = dot(texture2D(surfaceTile,vGrainUv) - vec4(.5), vGrain);
      diffuseColor.rgb *= 1.0 + detail;
      ${indoorWood ? `
        vec2 shift = vec2(cameraPosition.x*.16, cameraPosition.z*.12);
        vec2 overhead = vec2(fract((vBowlingPosition.x+shift.x)/4.08+.5)-.5,
          fract((vBowlingPosition.z-shift.y)/4.5+.5)-.5);
        float sheen = exp(-overhead.x*overhead.x*24.0 - overhead.y*overhead.y*43.0);
        diffuseColor.rgb += vec3(.20,.15,.084)*vGrain.a*sheen;
      ` : ''}

    `).replace('#include <roughnessmap_fragment>', `
      #include <roughnessmap_fragment>
      roughnessFactor = clamp(roughnessFactor - detail * .32,.35,1.0);
    `)
  }
  if (indoorWood) material.customProgramCacheKey = () => 'indoor-bowling-wood'
  return tile
}
