import {readFileSync, writeFileSync} from 'node:fs';
import {readEnvironmentControls, readEnvironmentDefaults} from '../src/environment-metadata.js';

const [file, html, revision] = process.argv.slice(2);
if (!file || !html || !/^[0-9a-f]{40}$/i.test(revision ?? '')) {
  throw new Error('Usage: node scripts/smogon-field-defaults.mjs <shared_controls.js> <index.html> <commit SHA>');
}
const source=readFileSync(file,'utf8');
const generations=readEnvironmentDefaults(source);
const controls=readEnvironmentControls(source,readFileSync(html,'utf8'));
writeFileSync(new URL('../src/smogon-field-defaults.json',import.meta.url),JSON.stringify({revision,generations,controls},null,2)+'\n');
