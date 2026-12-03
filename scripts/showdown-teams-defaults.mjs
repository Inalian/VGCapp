import {readFile, writeFile} from 'node:fs/promises';
import {compileShowdownTeamsSource} from '../src/showdown-teams-compiler.js';
import {instantiateShowdownTeams} from '../src/showdown-teams-codec.js';

const snapshot = JSON.parse(await readFile(new URL('../public/snapshot.json', import.meta.url), 'utf8'));
const commit = process.argv[2] || snapshot.commit;
if (!/^[0-9a-f]{40}$/i.test(commit)) {
  throw new Error('Provide a valid 40-char pokemon-showdown commit SHA or sync public/snapshot.json first.');
}

const url = `https://raw.githubusercontent.com/smogon/pokemon-showdown/${commit}/sim/teams.ts`;
const response = await fetch(url, {signal: AbortSignal.timeout(30000)});
if (!response.ok) throw new Error(`Failed to fetch ${url} (${response.status})`);
const tsSource = await response.text();
const code = compileShowdownTeamsSource(tsSource);
const teams = instantiateShowdownTeams(code, snapshot);
const sample = teams.import('Pikachu @ Light Ball\nAbility: Static\nLevel: 50\nEVs: 252 SpA / 252 Spe\nTimid Nature\n- Thunderbolt');
if (!sample?.length || !teams.export(sample, {removeNicknames:true}) || !teams.unpack(teams.pack(sample))?.length) {
  throw new Error('Compiled Showdown Teams module failed verification.');
}

await writeFile(
  new URL('../src/showdown-teams-defaults.json', import.meta.url),
  JSON.stringify({commit, code}, null, 2) + '\n',
);
console.log(`Generated src/showdown-teams-defaults.json from smogon/pokemon-showdown@${commit.slice(0, 7)}`);
