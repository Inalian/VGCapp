import {defineConfig} from 'vite';
import {calcControlsPlugin} from './scripts/calc-controls.mjs';

export default defineConfig({
  build:{target:'es2022'},
  plugins:[calcControlsPlugin()],
});
