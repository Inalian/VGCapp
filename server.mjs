import {createServer} from 'node:http';
import {spawn} from 'node:child_process';
import {readFile} from 'node:fs/promises';
import {resolve, extname} from 'node:path';
import {Readable} from 'node:stream';
import {pipeline} from 'node:stream/promises';

const publicFile = resolve('public/snapshot.json');
const root = resolve('dist');
const mime = {'.json':'application/json','.js':'application/javascript','.html':'text/html; charset=utf-8','.css':'text/css','.webp':'image/webp'};
let refresh;
function update() {
  if (!refresh) refresh = new Promise((resolve, reject) => {
    const child=spawn(process.execPath,['scripts/sync.mjs'],{stdio:'inherit'});
    child.on('error',reject);
    child.on('exit',code => code===0 ? resolve() : reject(new Error('上游同步失败，请查看终端日志')));
  }).finally(() => {refresh=null;});
  return refresh;
}

function upstreamUrl(route) {
  if (/^\/upstream\/vgcpastes\/(index|regs\/champions-[a-z0-9-]{1,60})\.json$/.test(route)) {
    return 'https://raw.githubusercontent.com/pizzacatz/vgcpastes-site/main/data/'+route.slice('/upstream/vgcpastes/'.length);
  }
  const publicTeams=/^\/upstream\/showdown-teams\/(gen[0-9]+champions[a-z0-9]*)\.json$/.exec(route);
  if (publicTeams) return `https://teams.pokemonshowdown.com/api/searchteams?format=${publicTeams[1]}&count=20`;
  const profile=/^\/upstream\/showdown-user\/([a-z0-9]{1,30})\.json$/.exec(route);
  if (profile) return `https://pokemonshowdown.com/users/${profile[1]}.json`;
  const ladder=/^\/upstream\/showdown-ladder\/(gen[0-9]+champions[a-z0-9]*)\.json$/.exec(route);
  if (ladder) return `https://pokemonshowdown.com/ladder/${ladder[1]}.json`;
  if (route==='/upstream/app-release-tag') return 'https://github.com/Inalian/VGCapp/releases/latest';
  if (route==='/upstream/app-release') return 'https://api.github.com/repos/Inalian/VGCapp/releases/latest';
  if (route==='/upstream/calc/latest') return 'https://registry.npmjs.org/@smogon%2fcalc/latest';
  const calcRelease=/^\/upstream\/calc\/(\d{1,5}\.\d{1,5}\.\d{1,5}\.tgz)$/.exec(route);
  if (calcRelease) return `https://registry.npmjs.org/@smogon/calc/-/calc-${calcRelease[1]}`;
  const calcSource=/^\/upstream\/calc\/source\/([0-9a-f]{40})\.js$/.exec(route);
  if (calcSource) return `https://raw.githubusercontent.com/smogon/damage-calc/${calcSource[1]}/src/js/shared_controls.js`;
  const calcHtml=/^\/upstream\/calc\/source\/([0-9a-f]{40})\.html$/.exec(route);
  const championsHtml=/^\/upstream\/calc\/source\/([0-9a-f]{40})\.champions\.html$/.exec(route);
  if (championsHtml) return `https://raw.githubusercontent.com/smogon/damage-calc/${championsHtml[1]}/src/champions.html`;
  if (calcHtml) return `https://raw.githubusercontent.com/smogon/damage-calc/${calcHtml[1]}/src/index.html`;
  if (route==='/upstream/showdown-head') return 'https://github.com/smogon/pokemon-showdown.git/info/refs?service=git-upload-pack';
  if (route==='/upstream/pokeapi-head') return 'https://github.com/PokeAPI/pokeapi.git/info/refs?service=git-upload-pack';
  if (/^\/upstream\/showdown\/[0-9a-f]{40}\/sim\/(dex-formats|dex-species|team-validator|teams)\.ts$/.test(route)) return `https://raw.githubusercontent.com/smogon/pokemon-showdown/${route.slice('/upstream/showdown/'.length)}`;
  const csv=/^\/upstream\/pokeapi\/([0-9a-f]{40})\/(pokemon_species_names|pokemon_form_names|pokemon_forms|move_names|ability_names|item_names|nature_names|version_groups|ability_flavor_text|item_flavor_text)\.csv$/.exec(route);
  if (csv) return `https://raw.githubusercontent.com/PokeAPI/pokeapi/${csv[1]}/data/v2/csv/${csv[2]}.csv`;
  if (/^\/upstream\/showdown\/[0-9a-f]{40}\/(config\/formats|data\/aliases|data\/tags|data\/(mods\/[a-z0-9]+\/|text\/(zh-cn\/)?)?(pokedex|formats-data|learnsets|moves|abilities|items|natures|rulesets|scripts|names))\.ts$/.test(route)) return `https://raw.githubusercontent.com/smogon/pokemon-showdown/${route.slice('/upstream/showdown/'.length)}`;
  if (route==='/upstream/stats/' || /^\/upstream\/stats\/20\d{2}-(0[1-9]|1[0-2])\/chaos\/(?:gen\d+champions[a-z0-9]+|gen\d+nationaldex(?:doubles)?)-1630\.json$/.test(route)) return `https://www.smogon.com${route.slice('/upstream'.length)}`;
  if (/^\/upstream\/battle-data\/rankings\/(Singles|Doubles)$/.test(route)) return `https://championsbattledata.com/api/rankings?format=${route.split('/').at(-1)}`;
  if (/^\/upstream\/battle-data\/battle\/(Singles|Doubles)\/[a-z0-9]{1,60}$/.test(route)) return `https://championsbattledata.com/api/${route.slice('/upstream/battle-data/'.length)}`;
}

createServer(async (req,res) => {
  try {
    const url=new URL(req.url,'http://localhost');
    if (url.pathname === '/api/sync' && req.method==='POST') {
      if (req.headers.origin && req.headers.origin!==`http://${req.headers.host}`) {res.writeHead(403).end();return;}
      await update();
      res.writeHead(200,{'Content-Type':'application/json','Cache-Control':'no-store'}).end(await readFile(publicFile));
      return;
    }
    if (req.method !== 'GET') {res.writeHead(405).end();return;}
    const route=url.pathname;
    if (route.startsWith('/upstream/')) {
      const remote=upstreamUrl(route);
      if (!remote) {res.writeHead(404).end();return;}
      const releaseTag=route==='/upstream/app-release-tag';
      const response=await fetch(remote,{headers:route.startsWith('/upstream/showdown-teams/')?{'User-Agent':'Mozilla/5.0 VGCCompanion/0.3'}:{},redirect:releaseTag?'manual':'error',signal:AbortSignal.timeout(releaseTag?12000:30000)});
      if (releaseTag) {
        const tag=/^https:\/\/github\.com\/Inalian\/VGCapp\/releases\/tag\/(v?\d{1,6}\.\d{1,6}\.\d{1,6})$/.exec(response.headers.get('location') || '')?.[1];
        await response.body?.cancel();
        if (!tag || response.status<300 || response.status>=400) {res.writeHead(502).end();return;}
        res.writeHead(200,{'Content-Type':'application/json','Cache-Control':'no-store'}).end(JSON.stringify({tag_name:tag}));
        return;
      }
      res.writeHead(response.status,{'Content-Type':response.headers.get('content-type') || 'text/plain','Cache-Control':'no-store'});
      if (response.body) await pipeline(Readable.fromWeb(response.body),res);
      else res.end();
      return;
    }
    const file=route==='/snapshot.json' ? publicFile : route==='/' ? resolve(root,'index.html') : /^\/assets\/[\w.-]+$/.test(route) ? resolve(root,route.slice(1)) : null;
    if (!file) {res.writeHead(404).end();return;}
    const body=await readFile(file);
    res.writeHead(200,{'Content-Type':mime[extname(file)] || 'application/octet-stream','Cache-Control':'no-cache'}).end(body);
  } catch (error) {
    if (res.headersSent) {res.destroy();return;}
    res.writeHead(error.code==='ENOENT'?404:502,{'Content-Type':'application/json'}).end(JSON.stringify({error:error.code==='ENOENT'?'先运行 npm run build':error.message}));
  }
}).listen(Number(process.env.VGC_PORT || 4173),'127.0.0.1',() => console.log(`http://127.0.0.1:${process.env.VGC_PORT || 4173}`));
