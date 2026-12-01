import {readFileSync} from 'node:fs';
import {defineConfig} from 'vite';
import {calcControlsPlugin} from './scripts/calc-controls.mjs';

const manifest=readFileSync(new URL('./android/AndroidManifest.xml',import.meta.url),'utf8');
const appVersion=/\bandroid:versionName="(\d{1,6}\.\d{1,6}\.\d{1,6})"/.exec(manifest)?.[1];
if (!appVersion) throw new Error('Android manifest is missing a numeric app version');

export default defineConfig({
  define:{__APP_VERSION__:JSON.stringify(appVersion)},
  build:{target:'es2022'},
  plugins:[calcControlsPlugin()],
});
