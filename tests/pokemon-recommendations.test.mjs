import assert from 'node:assert/strict';
import test from 'node:test';
import {createChampionRecommendations,hasPokemonPresets,pokemonPresets,renderPokemonRecommendations} from '../src/pokemon-recommendations.js';

test('real recommendations hydrate missing Pokémon and reuse the cache by mode',async()=>{
  const snapshot={species:{aegislash:{legal:{doubles:true,singles:true}}, wishiwashi:{legal:{doubles:false}}},
    battleForms:{champions:{aegislashblade:['aegislash']}}};
  const cache=new Map();
  const requests=[];
  const recommendations=createChampionRecommendations({snapshot:()=>snapshot,
    read:(mode,id)=>cache.get(`${mode}/${id}`),load:async(mode,id)=>{
      requests.push(`${mode}/${id}`);
      cache.set(`${mode}/${id}`,{data:{natureRates:{Brave:100}}});
    }});
  assert.equal(recommendations.read('doubles','aegislashblade'),undefined);
  await recommendations.ensure('doubles','aegislashblade');
  assert.deepEqual(recommendations.read('doubles','aegislash'),{natureRates:{Brave:100}});
  assert.equal(recommendations.ensure('doubles','aegislash'),undefined);
  assert.equal(recommendations.ensure('doubles','wishiwashi'),undefined);
  await recommendations.ensure('singles','aegislash');
  assert.deepEqual(requests,['doubles/aegislash','singles/aegislash']);
});

test('推荐配置保留完整的 66 点分配',()=>{
  const points={hp:32,atk:32,def:0,spa:0,spd:2,spe:0};
  const stats={spreads:[{points,rate:25}],natureRates:{Adamant:48}};
  const filters={visibleRate:rate=>rate>1,sortedRates:rates=>Object.entries(rates)};
  const champions=pokemonPresets(stats,{...filters,limits:{perStat:32,total:66}});
  assert.deepEqual(champions.spreads[0].points,points);
  assert.deepEqual(champions.natures,[['Adamant',48]]);
  assert.equal(hasPokemonPresets(champions),true);
  assert.equal(hasPokemonPresets({natures:[],spreads:[],joint:[]}),false);
  assert.equal(renderPokemonRecommendations({
    slot:0,source:'showdown',preset:{natures:[],spreads:[],joint:[]},nature:'Hardy',points:{},
    pointLabel:'能力点数',natureLabel:x=>x,pointsGrid:()=>'',showRate:()=>'',loading:false,
  }),'');
});
