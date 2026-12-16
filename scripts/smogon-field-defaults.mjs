import {readFileSync, writeFileSync} from 'node:fs';
import {newestMechanics} from './calc-controls.mjs';
import {readCounterControls, readEnvironmentControls, readEnvironmentDefaults, readOptionMetadata} from '../src/environment-metadata.js';

const [file, html, revision, champions] = process.argv.slice(2);
if (!file || !html || !champions || !/^[0-9a-f]{40}$/i.test(revision ?? '')) {
  throw new Error('Usage: node scripts/smogon-field-defaults.mjs <shared_controls.js> <index.html> <commit SHA> <champions.html>');
}
const source=readFileSync(file,'utf8');
const generations=readEnvironmentDefaults(source,newestMechanics);
const pages={0:readFileSync(champions,'utf8'),[newestMechanics]:readFileSync(html,'utf8')};
const controls=Object.fromEntries(Object.entries(pages).map(([gen,page])=>[gen,readEnvironmentControls(source,page)]));
const counters=Object.fromEntries(Object.entries(pages).map(([gen,page])=>[gen,readCounterControls(source,page,Number(gen))]));
const options=Object.fromEntries(Object.entries(pages).map(([gen,page])=>[gen,readOptionMetadata(source,page,Number(gen))]));
writeFileSync(new URL('../src/smogon-field-defaults.json',import.meta.url),JSON.stringify({revision,generations,controls,counters,options},null,2)+'\n');
