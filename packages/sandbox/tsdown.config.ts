import { defineConfig } from 'tsdown'
import pkgJson from './package.json'

export default defineConfig({
  entry: ['./src/index.ts', './src/preload/index.ts'],
  dts: true,
  deps: { neverBundle: Object.keys(pkgJson.dependencies) },
})
