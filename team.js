import { reference } from './team-reference.js';
import { findStatus } from './game-link.js';
import { matchupSpeeds } from './damage.js';
import { renderDamagePanel, heldItem } from './damage-panel.js';

const orders = ['GAEM','GAME','GEAM','GEMA','GMAE','GMEA','AGEM','AGME','AEGM','AEMG','AMGE','AMEG','EGAM','EGMA','EAGM','EAMG','EMGA','EMAG','MGAE','MGEA','MAGE','MAEG','MEGA','MEAG'];
const physical = new Set(['Normal','Fighting','Flying','Poison','Ground','Rock','Bug','Ghost','Steel']);
const typeColours={Normal:'#a9a9a0',Fighting:'#e87561',Flying:'#bda0ee',Poison:'#cf78db',Ground:'#d8b064',Rock:'#cbbb71',Bug:'#b4c94d',Ghost:'#a58acf',Steel:'#b3bdcf',Fire:'#f79b53',Water:'#78a6f2',Grass:'#8ccd66',Electric:'#efd25e',Psychic:'#f58ab2',Ice:'#85d4d3',Dragon:'#a18aff',Dark:'#b9a093'};
const natures = ['Hardy','Lonely','Brave','Adamant','Naughty','Bold','Docile','Relaxed','Impish','Lax','Timid','Hasty','Serious','Jolly','Naive','Modest','Mild','Quiet','Bashful','Rash','Calm','Gentle','Sassy','Careful','Quirky'];

export function decodePokemon(bytes) {
  const raw = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const personality = raw.getUint32(0,true), key = personality ^ raw.getUint32(4,true);
  const secure = new DataView(new ArrayBuffer(48));
  for(let i=0;i<48;i+=4) secure.setUint32(i,raw.getUint32(32+i,true)^key,true);
  let checksum=0;
  for(let i=0;i<48;i+=2) checksum=(checksum+secure.getUint16(i,true))&65535;
  if(checksum!==raw.getUint16(28,true)) return null;
  const order=orders[personality%24];
  const growth=order.indexOf('G')*12, attacks=order.indexOf('A')*12, misc=order.indexOf('M')*12;
  const id=secure.getUint16(growth,true), species=reference.species[id];
  if(!species || raw.getUint8(84)!==100) return null;
  const ivWord=secure.getUint32(misc+4,true);
  const ability=species.abilities[(ivWord>>>31)&1];
  const shinyValue=(raw.getUint32(4,true)^(raw.getUint32(4,true)>>>16)^personality^(personality>>>16))&65535;
  return {id, ...species, shiny:shinyValue<8, ability:ability==='None'?species.abilities[0]:ability, nature:natures[personality%25],
    status1:raw.getUint32(80,true), evs:[0,1,2,3,4,5].map(i=>secure.getUint8(order.indexOf('E')*12+i)),
    item:reference.items[secure.getUint16(growth+2,true)]??'Unknown item',
    moves:[0,2,4,6].map((offset,slot)=>{
      const id=secure.getUint16(attacks+offset,true), basePp=reference.moves[id]?.pp??0;
      const ppUps=(secure.getUint8(growth+8)>>(2*slot))&3;
      return {id,pp:secure.getUint8(attacks+8+slot),maxPp:basePp+Math.floor(basePp*ppUps/5)};
    }).filter(m=>m.id),
    hp:raw.getUint16(86,true), maxHp:raw.getUint16(88,true),
    stats:[90,92,94,96,98].map(offset=>raw.getUint16(offset,true)),
    ivs:[0,5,10,15,20,25].map(shift=>(ivWord>>>shift)&31), friendship:secure.getUint8(growth+9), level:100};
}

// The seeded status marker anchors EWRAM in the emulator heap. Addresses are
// generated from the same ELF as the bundled ROM. No save state is loaded or
// game memory written by this reader.
export function createPartyReader(emulator,seed) {
  let base=-1;
  return () => {
    const heap=emulator.getEmscriptenModule().HEAPU8;
    if(base<0){const marker=findStatus(heap,seed>>>0);if(marker<0)return null;base=marker-(reference.symbols.sStatus-0x02000000);}
    const memory=(address,length)=>{
      const start=base+address-0x02000000;
      if(address<0x02000000 || address+length>0x02040000 || start<0 || start+length>heap.length)throw new Error('Invalid team memory');
      return heap.subarray(start,start+length);
    };
    if(memory(reference.symbols.gPlayerPartyCount,1)[0]!==6)return null;
    const party=Array.from({length:6},(_,i)=>decodePokemon(memory(reference.symbols.gPlayerParty+i*100,100)));
    if(party.some(mon=>!mon))return null;
    if(memory(reference.symbols.sStatus+20,1)[0]===1){
      // Player is battler zero in this single battle. Refresh HP and PP for
      // the active party slot, which the engine otherwise writes back later.
      const battleBytes=memory(reference.symbols.gBattleMons,88);
      const battle=new DataView(battleBytes.buffer,battleBytes.byteOffset,88);
      const indexBytes=memory(reference.symbols.gBattlerPartyIndexes,2);
      const index=indexBytes[0]|indexBytes[1]<<8;
      const mon=party[index];
      if(mon&&battle.getUint16(40,true)>0)party.activeIndex=index;
      if(mon && battle.getUint16(0,true)===mon.id && battle.getUint16(44,true)===mon.maxHp){
        mon.hp=battle.getUint16(40,true);
        if(mon.hp>0)party.activeIndex=index;
        mon.friendship=battle.getUint8(43);
        const targetBytes=memory(reference.symbols.gBattleMons+88,88),target=new DataView(targetBytes.buffer,targetBytes.byteOffset,88);
        mon.target={hp:target.getUint16(40,true),maxHp:target.getUint16(44,true),weight:reference.species[target.getUint16(0,true)]?.weight};
        const disabled=memory(reference.symbols.gDisableStructs,28);
        mon.defenseCurl=!!(battle.getUint32(80,true)&0x40000000);mon.stockpile=disabled[9];mon.furyCutter=disabled[16];mon.rollout=disabled[17]&15;
        const weather=memory(reference.symbols.gBattleWeather,2);
        mon.weather=[battle.getUint8(32),target.getUint8(32)].some(ability=>ability===13||ability===77)?0:weather[0]|weather[1]<<8;

        mon.moves.forEach((move,i)=>{if(battle.getUint16(12+i*2,true)===move.id)move.pp=battle.getUint8(36+i);});
      }
    }
    // Capture both sides from the same frame, including values not written
    // back to the encrypted party until the active Pokemon switches out.
    const enemy=Array.from({length:6},(_,i)=>decodePokemon(memory(reference.symbols.gEnemyParty+i*100,100)));
    const inBattle=memory(reference.symbols.sStatus+20,1)[0]===1;
    const u16=(address)=>{const b=memory(address,2);return b[0]|b[1]<<8;};
    const u32=(address)=>{const b=memory(address,4);return new DataView(b.buffer,b.byteOffset,4).getUint32(0,true);};
    const sides=[party,enemy];
    if(inBattle)for(let side=0;side<2;side++){
      const index=u16(reference.symbols.gBattlerPartyIndexes+side*2),mon=sides[side][index];
      if(!mon)continue;
      const bytes=memory(reference.symbols.gBattleMons+side*88,88),b=new DataView(bytes.buffer,bytes.byteOffset,88);
      // Transform can change species, types, moves and ability independently.
      if(!reference.species[b.getUint16(0,true)])continue;
      Object.assign(mon,{battleSpecies:b.getUint16(0,true),hp:b.getUint16(40,true),maxHp:b.getUint16(44,true),
        stats:[2,4,6,8,10].map(o=>b.getUint16(o,true)),types:[...new Set([reference.types[b.getUint8(33)],reference.types[b.getUint8(34)]])],
        ability:reference.abilities[b.getUint8(32)],item:reference.items[b.getUint16(46,true)]??'None',friendship:b.getUint8(43),
        status1:b.getUint32(76,true),status2:b.getUint32(80,true),status3:u32(reference.symbols.gStatuses3+side*4),
        stages:[...bytes.subarray(24,32)].map(v=>v-6)});
      const disabled=memory(reference.symbols.gDisableStructs+side*28,28);
      const resources=u32(reference.symbols.gBattleResources);
      if(resources>=0x02000000&&resources<0x0203fff0){const flags=u32(resources+4);if(flags>=0x02000000&&flags<0x0203fff0)mon.flashFire=!!(u32(flags+side*4)&1);}
      mon.substituteHp=(mon.status2&0x1000000)?disabled[10]:0;mon.disabledMove=disabled[4]|disabled[5]<<8;
      mon.defenseCurl=!!(mon.status2&0x40000000);mon.stockpile=disabled[9];mon.furyCutter=disabled[16];mon.rollout=disabled[17]&15;
      mon.moves=Array.from({length:4},(_,slot)=>{const id=b.getUint16(12+slot*2,true),base=reference.moves[id]?.pp??0,ups=(b.getUint8(59)>>(slot*2))&3;return {id,pp:b.getUint8(36+slot),maxPp:base+Math.floor(base*ups/5)};}).filter(m=>m.id);
      sides[side].activeIndex=index;
    }
    const rawWeather=inBattle?u16(reference.symbols.gBattleWeather):0;
    const weather=sides.some(side=>['Cloud Nine','Air Lock'].includes(side[side.activeIndex]?.ability))?0:rawWeather;
    if(inBattle)for(let side=0;side<2;side++)for(const mon of sides[side].filter(Boolean)){
      mon.weather=weather;
      const other=sides[1-side][sides[1-side].activeIndex];if(other)mon.target={hp:other.hp,maxHp:other.maxHp,weight:other.weight};
    }
    party.battle={inBattle,terrain:inBattle?memory(reference.symbols.gBattleTerrain,1)[0]:9,enemy:enemy.filter(Boolean),enemyActive:enemy.activeIndex??0,weather,
      sides:[0,1].map(side=>{const flags=inBattle?u16(reference.symbols.gSideStatuses+side*2):0;return {isReflect:!!(flags&1),isLightScreen:!!(flags&2)};})};
    return party;
  };
}

export function explainMove(id,mon) {
  const move={...reference.moves[id]};
  if(!move.name)return {name:'Unknown move',type:'—',category:'—',description:'Move information is unavailable.'};
  if(move.key==='HIDDEN_POWER'){
    const bits=mon.ivs.reduce((sum,iv,i)=>sum+((iv&1)<<i),0);
    const powerBits=mon.ivs.reduce((sum,iv,i)=>sum+(((iv>>1)&1)<<i),0);
    move.type=['Fighting','Flying','Poison','Ground','Rock','Bug','Ghost','Steel','Fire','Water','Grass','Electric','Psychic','Ice','Dragon','Dark'][Math.floor(bits*15/63)];
    move.power=Math.floor(powerBits*40/63)+30;
  }
  move.category=move.power===0?'Status':physical.has(move.type)?'Physical':'Special';
  move.context=move.category==='Status'?'Changes battle conditions rather than dealing direct damage.':`In FireRed, ${move.type} attacks use ${move.category==='Physical'?'Attack':'Special Attack'}.`;
  if(move.key==='CURSE'){
    move.description=mon.types.includes('Ghost')?'Sacrifices half the user’s maximum HP to curse the target. The target loses one quarter of its maximum HP each turn until it switches out.':'Raises Attack and Defense by one stage each, and lowers Speed by one stage.';
    move.context=mon.types.includes('Ghost')?`For ${mon.name}: costs ${(100*Math.floor(mon.maxHp/2)/mon.maxHp).toFixed(1).replace(/\.0$/,'')}% HP. It does not boost Attack or Defense.`:`For ${mon.name}: strengthens physical attacks, but does not strengthen special attacks.`;
  }
  if(['ERUPTION','WATER_SPOUT'].includes(move.key))move.power=Math.max(1,Math.floor(150*mon.hp/mon.maxHp));
  if(['FLAIL','REVERSAL'].includes(move.key)){const fraction=Math.floor(mon.hp*48/mon.maxHp);move.power=fraction<=1?200:fraction<=4?150:fraction<=9?100:fraction<=16?80:fraction<=32?40:20;}
  if(move.key==='SPIT_UP')move.power=100*(mon.stockpile||0);
  if(move.key==='FURY_CUTTER')move.power=10*2**Math.min(4,mon.furyCutter||0);
  if(['ROLLOUT','ICE_BALL'].includes(move.key))move.power=30*2**(mon.rollout?5-mon.rollout:0)*(mon.defenseCurl?2:1);
  if(move.key==='LOW_KICK'&&mon.target?.weight){const w=mon.target.weight;move.power=w<100?20:w<250?40:w<500?60:w<1000?80:w<2000?100:120;}
  if(move.key==='WEATHER_BALL'){move.power=mon.weather?100:50;move.type=mon.weather&7?'Water':mon.weather&24?'Rock':mon.weather&96?'Fire':mon.weather&128?'Ice':'Normal';move.category=physical.has(move.type)?'Physical':'Special';}
  if(move.key==='RETURN')move.power=Math.max(1,Math.floor(mon.friendship*10/25));
  if(move.key==='FRUSTRATION')move.power=Math.max(1,Math.floor((255-mon.friendship)*10/25));
  if(['COUNTER','MIRROR_COAT','BIDE','NIGHT_SHADE','SEISMIC_TOSS','DRAGON_RAGE','SONIC_BOOM','SUPER_FANG','ENDEAVOR','PSYWAVE','FISSURE','GUILLOTINE','HORN_DRILL','SHEER_COLD'].includes(move.key))move.context='Uses a special damage rule rather than ordinary Attack or Special Attack scaling.';
  if(move.power>1 && mon.types.includes(move.type))move.context+=' Gets a 1.5× same-type damage bonus.';
  if(move.chance)move.description+=` Secondary effect chance: ${move.chance}%.`;
  if(move.priority>0)move.context+=' Has increased priority.';
  const calculated=['HIDDEN_POWER','RETURN','FRUSTRATION','ERUPTION','WATER_SPOUT','FLAIL','REVERSAL','SPIT_UP','FURY_CUTTER','ROLLOUT','ICE_BALL','WEATHER_BALL'];
  move.powerLabel=calculated.includes(move.key)?move.power:move.power===0?'—':move.power===1?'Varies':move.power;
  if(move.key==='LOW_KICK'&&!mon.target?.weight)move.powerLabel='20–120 (target weight)';
  if(move.key==='MAGNITUDE')move.powerLabel='10–150 (71 average)';
  if(move.key==='PRESENT')move.powerLabel='40 / 80 / 120 or heals';
  if(['SEISMIC_TOSS','NIGHT_SHADE'].includes(move.key))move.powerLabel=mon.level+' HP damage';
  if(move.key==='DRAGON_RAGE')move.powerLabel='40 HP damage';
  if(move.key==='SONIC_BOOM')move.powerLabel='20 HP damage';
  if(move.key==='PSYWAVE')move.powerLabel=(mon.level*.5)+'–'+(mon.level*1.5)+' HP damage';
  if(move.key==='SUPER_FANG')move.powerLabel=mon.target?Math.max(1,Math.floor(mon.target.hp/2))+' HP damage':'Half target HP';
  if(move.key==='ENDEAVOR')move.powerLabel=mon.target?Math.max(0,mon.target.hp-mon.hp)+' HP damage':'Target HP minus user HP';
  if(typeof move.powerLabel==='string'&&move.powerLabel.includes('HP damage'))move.powerLabel=mon.target?.maxHp?move.powerLabel.replace(/\d+(?:\.\d+)?/g,value=>(100*Number(value)/mon.target.maxHp).toFixed(1).replace(/\.0$/,'')+'%').replace('HP damage','target HP'):'Fixed damage';
  move.displayName=move.key==='HIDDEN_POWER'?`${move.name} <span class="move-type-label" style="color:${typeColours[move.type]}">(${move.type})</span>`:move.name;

  move.accuracyLabel=move.accuracy?`${move.accuracy}%`:'—';
  return move;
}

export function createTeamPanel(dialog) {
  let party=[],selected=0,chosen=0,target=0,critical=false,direction=0;
  const roster=dialog.querySelector('.team-roster'), detail=dialog.querySelector('.team-detail');
  function render(){
    const mon=party[selected];
    const foe = party.battle?.inBattle && party.battle.enemy[party.battle.enemyActive];
    const heading = dialog.querySelector("#speed-opponent");
    heading.hidden = !foe?.battleSpecies || !foe.hp;
    heading.textContent = heading.hidden ? "" : "Speed vs " + (reference.species[foe.battleSpecies]?.name ?? foe.name);
    roster.innerHTML=party.map((p,i)=>`<button type="button" class="team-mon" data-mon="${i}" aria-label="${p.name}${p.shiny?', Shiny':''}" aria-pressed="${i===selected}">${p.shiny?'<span class="team-shiny" aria-hidden="true"><svg viewBox="0 0 22 22" fill="none" shape-rendering="crispEdges"><path fill="#f5cf59" d="M7 4h2v4h4v2H9v4H7v-4H3V8h4z"/><path fill="#fff3bb" d="M7 7h2v1h1v2H9v1H7v-1H6V8h1zM17 1h2v3h3v2h-3v3h-2V6h-3V4h3zM18 14h2v2h2v2h-2v2h-2v-2h-2v-2h2z"/></svg></span>':''}<span class="team-sprite${p.shiny?' is-shiny':''}${p.hp===0?' is-fainted':''}" aria-hidden="true" style="background-position:${-(p.id%16)*64}px ${-Math.floor(p.id/16)*64}px"></span><span class="member-name">${p.name}</span><small class="member-hp">${p.hp?Math.ceil(p.hp*100/p.maxHp)+"%":"Fainted"}</small></button>`).join('');
    if (!heading.hidden) {
      for (const card of roster.children) {
        const member = party[card.dataset.mon];
        if (!member.hp) continue;
        const {a,b} = matchupSpeeds(member, foe, party.battle);
        const [kind, arrow, phrase] = a>b ? ['faster','↑','faster than'] :
          a<b ? ['slower','↓','slower than'] : ['tie','=','speed tied with'];
        const badge = document.createElement('span');
        badge.className = 'team-speed ' + kind;
        badge.textContent = arrow;
        badge.setAttribute('aria-hidden','true');
        card.title = member.name + ' ' + phrase + ' ' + foe.name + ' (' + a + ' vs ' + b + ')';
        card.setAttribute('aria-label', card.getAttribute('aria-label') + ', ' + phrase + ' ' + foe.name);
        card.append(badge);
      }
    }
    const moveSlot=mon.moves[chosen]??mon.moves[0],move=explainMove(moveSlot.id,mon);
    const matchup = !!party.battle?.enemy?.length;
    const stats = `<div class="team-mon-heading"><h3>${mon.name}</h3><span>Level ${mon.level} · ${mon.types.join(' / ')}</span></div><progress class="team-hp" max="${mon.maxHp}" value="${mon.hp}" aria-label="HP"></progress><p class="team-meta">HP ${(100*mon.hp/mon.maxHp).toFixed(1).replace(/\.0$/,'')}% · ${mon.ability}</p><p class="team-meta">${mon.nature}</p>${matchup ? "" : heldItem(mon)}<div class="team-stats">${['Attack','Defense','Speed','Sp. Atk','Sp. Def'].map((name,i)=>`<div>${name}<strong>${mon.stats[i]}</strong></div>`).join('')}</div>${matchup ? '' : `<div class="team-moves">${mon.moves.map((slot,i)=>{const info=explainMove(slot.id,mon);return `<button type="button" class="team-move" data-move="${i}" aria-pressed="${i===chosen}">${info.displayName}<small>${info.type} · ${slot.pp}/${slot.maxPp} PP</small></button>`;}).join('')}</div><section class="move-explanation" aria-live="polite"><h4>${move.displayName} <small>· ${move.category}</small></h4><div class="move-facts"><span>Power ${move.powerLabel}</span><span>Accuracy ${move.accuracyLabel}</span><span>Base PP ${move.pp}</span></div><p>${move.description}</p><p class="move-context">${move.context}</p></section>`}`;
    detail.innerHTML = renderDamagePanel(party,selected,target,critical,direction,explainMove) + '<section class="member-details">' + stats + '</section>';
    detail.querySelectorAll('[data-calc-direction]').forEach(button=>button.onclick=()=>{direction=Number(button.dataset.calcDirection);render();});
    const targetSelect=detail.querySelector('[data-calc-target]');if(targetSelect)targetSelect.onchange=()=>{target=Number(targetSelect.value);render();};
    const critToggle=detail.querySelector('[data-calc-crit]');if(critToggle)critToggle.onchange=()=>{critical=critToggle.checked;render();};
    roster.querySelectorAll('[data-mon]').forEach(button=>button.onclick=()=>{selected=Number(button.dataset.mon);chosen=0;render();dialog.scrollTop=0;});
    detail.querySelectorAll('[data-move]').forEach(button=>button.onclick=()=>{chosen=Number(button.dataset.move);render();});
  }
  return snapshot=>{party=snapshot;selected=Number.isInteger(snapshot.activeIndex)?snapshot.activeIndex:0;chosen=0;target=snapshot.battle?.enemyActive??0;critical=false;direction=0;render();};
}
