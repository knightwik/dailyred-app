import {damageFor,statusName,matchupSpeeds} from './damage.js';
const pct=n=>(n*100).toFixed(1).replace(/\.0$/,'')+'%';
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const typeItems = {
  'Silk Scarf':'Normal', 'Black Belt':'Fighting', 'Sharp Beak':'Flying',
  'Poison Barb':'Poison', 'Soft Sand':'Ground', 'Hard Stone':'Rock',
  Silverpowder:'Bug', 'Spell Tag':'Ghost', 'Metal Coat':'Steel',
  Charcoal:'Fire', 'Mystic Water':'Water', 'Miracle Seed':'Grass', Magnet:'Electric',
  Twistedspoon:'Psychic', Nevermeltice:'Ice', 'Dragon Fang':'Dragon', Blackglasses:'Dark'
};
const itemEffects = {
  Leftovers:'Heals 6.25% each turn',
  'Shell Bell':'Heals ⅛ of damage dealt',
  'Choice Band':'+50% Attack, locks one move',
  'Quick Claw':'20% to go first at equal priority',
  "King'S Rock":'10% flinch on eligible hits',
  'Scope Lens':'+1 critical hit stage',
  Brightpowder:'Cuts foe accuracy by 10%',
  'Focus Band':'10% to survive a KO hit',
  'White Herb':'Clears stat drops once',
  'Mental Herb':'Cures infatuation once',
  'Lum Berry':'Cures status or confusion once',
  'Chesto Berry':'Wakes the holder once',
  'Liechi Berry':'+1 Attack at ≤25% HP',
  'Salac Berry':'+1 Speed at ≤25% HP',
  'Petaya Berry':'+1 Sp. Atk at ≤25% HP',
  'Light Ball':'Doubles Pikachu’s Sp. Atk'
};
const itemNames = {"King'S Rock":"King’s Rock",Twistedspoon:'Twisted Spoon',Blackglasses:'Black Glasses',
  Nevermeltice:'Never-Melt Ice',Silverpowder:'Silver Powder',Brightpowder:'Bright Powder'};

export function heldItem(mon) {
  const item=mon.item;
  if (!item || item==='None') return '<div class="held-item">No held item</div>';
  const effect = typeItems[item] ? '+10% '+typeItems[item]+' move power' :
    item==='Sitrus Berry' ? 'Heals '+pct(30/mon.maxHp)+' at ≤50% HP' : itemEffects[item];
  return '<div class="held-item"><b>'+esc(itemNames[item] || item)+'</b>'+
    (effect ? '<small>'+esc(effect)+'</small>' : '')+'</div>';
}

const statLabels = ['', 'Atk', 'Def', 'Spe', 'SpA', 'SpD', 'Acc', 'Eva'];
const fullNames = ['', 'Attack', 'Defense', 'Speed', 'Special Attack', 'Special Defense', 'Accuracy', 'Evasion'];
function changes(mon) {
  return statLabels.map((label,i)=>{
    const n=mon.stages?.[i];
    if (!label || !Number.isInteger(n) || !n || Math.abs(n)>6) return '';
    const signed=(n>0?'+':'')+n;
    return '<b class="stage '+(n>0?'up':'down')+'" title="'+fullNames[i]+' '+signed+'">'+label+' '+signed+'</b>';
  }).join('');
}

function matchup(own,foe) {
  const sides=[own,foe], stages=sides.map(changes);
  return '<div class="calc-matchup">'+sides.map((mon,i)=>
    '<section aria-label="'+(i?'Opponent':'Your Pokémon')+'">'+
      '<div class="combatant"><strong>'+esc(mon.name)+'</strong><span>'+pct(mon.hp/mon.maxHp)+'</span></div>'+
      heldItem(mon)+(stages.some(Boolean)?'<div class="stage-list" aria-label="Stat stages">'+(stages[i]||'No changes')+'</div>':'')+
    '</section>').join('')+'</div>';
}
function conditions(mon){
 return [statusName(mon.status1).toUpperCase(),mon.substituteHp?`Substitute ${pct(mon.substituteHp/mon.maxHp)}`:''].filter(Boolean).join(' · ')||'No status';
}
function hpRange(values,max){
 const range=Array.isArray(values)?values:[values,values];
 if(!range.some(v=>typeof v==='number'&&v>0))return '';
 return range[0]===range[1]?pct(range[0]/max):`${pct(range[0]/max)}–${pct(range[1]/max)}`;
}
function row(attacker,defender,slot,battle,side,critical,explainMove){
 try{
  const r=damageFor(attacker,defender,slot,battle,side,critical);
  const info=explainMove(slot.id,{...attacker,target:defender,weather:battle.weather});
  const name=info.key==='NATURE_POWER' ? esc(r.info.name) : info.displayName || esc(r.info.name);
  const description=`<p><b>${esc(r.type||info.type)} · ${esc(info.category)}</b> · ${slot.pp}/${slot.maxPp} PP</p>
    <p>Power ${esc(info.powerLabel)}${info.priority ? ' · Priority '+(info.priority>0?'+':'')+info.priority : ''} · Accuracy ${esc(info.accuracyLabel)} · Base PP ${info.pp}</p>
    <p>${esc(info.description)}</p><p>${esc(info.context)}</p>`;
  if(r.note)return `<details class="calc-move"><summary><span class="calc-move-top"><strong>${name}</strong></span><span class="calc-status">${esc(r.note)}</span></summary><div class="calc-extra">${description}</div></details>`;
  const percent=d=>pct(d/defender.maxHp),recovery=hpRange(r.recoveryRange,attacker.maxHp),recoil=hpRange(r.recoilRange,attacker.maxHp);
  const notes=r.notes.map(note=>note.replace(/\b(\d+(?:\.\d+)?) HP\b/g,(_,hp)=>pct(Number(hp)/defender.maxHp)));
  return `<details class="calc-move"><summary><span class="calc-move-top"><strong>${name}</strong><b class="calc-damage">${percent(r.min)}–${percent(r.max)}</b></span>
   <span class="calc-metrics"><span>Avg <b>${percent(r.average)}</b></span><span>${r.substitute?'Break sub':'KO'} <b>${pct(r.ko)}</b></span><span>Hit <b>${pct(r.accuracy)}</b></span></span></summary>
   <div class="calc-extra">${description}
   <p>${r.substitute?'Break Substitute':'KO'} including accuracy: <b>${pct(r.ko*r.accuracy)}</b>. Two successful uses: <b>${pct(r.twoHit)}</b> against the remaining ${percent(defender.substituteHp||defender.hp)}. Assumes no healing, residual damage, retaliation or stat changes between uses.</p>
   ${recovery?`<p>Recovery: ${recovery} of user’s maximum HP.</p>`:''}${recoil?`<p>Recoil: ${recoil} of user’s maximum HP.</p>`:''}
   ${notes.map(note=>`<p class="calc-note">${esc(note)}</p>`).join('')}
   <details class="calc-rolls"><summary>Damage rolls & probabilities</summary><p>${r.dist.map(([damage,p])=>`${percent(damage)} (${pct(p)})`).join(' · ')}</p></details></div></details>`;
 }catch(error){console.error('Damage calculation',attacker.name,slot.id,error);return '<article class="calc-move calc-status">Calculation unavailable for this move.</article>';}
}
export function renderDamagePanel(party,selected,targetIndex,critical,direction=0,explainMove){
 const battle=party.battle;
 if(!battle?.enemy?.length)return '<section class="damage-panel"><h4>Damage calculator</h4><p>Available when the battle starts.</p></section>';
 const own=party[selected],target=battle.enemy[targetIndex]??battle.enemy[0];
 const {noWeather,weather,a,b}=matchupSpeeds(own,target,battle);
 const incoming=direction===1,attacker=incoming?target:own,defender=incoming?own:target;
 return `<section class="damage-panel" aria-label="Live damage calculator"><div class="calc-options"><h4 class="speed-summary">${a===b?'Speed tie':a>b?'You’re faster':'Foe is faster'}</h4><select data-calc-target aria-label="Opponent">${battle.enemy.map((mon,i)=>`<option value="${i}" ${i===targetIndex?'selected':''}>${esc(mon.name)}${i===battle.enemyActive?' · active':''}${mon.hp===0?' · fainted':''}</option>`).join('')}</select><label><input type="checkbox" data-calc-crit ${critical?'checked':''}> Crit</label></div>
  ${matchup(own,target)}
  <div class="calc-tabs" role="group" aria-label="Damage direction"><button type="button" data-calc-direction="0" aria-pressed="${!incoming}">Dealt</button><button type="button" data-calc-direction="1" aria-pressed="${incoming}">Taken</button></div>
  <div class="calc-move-list" aria-label="${incoming?'Incoming':'Outgoing'} damage">${attacker.moves.map(slot=>row(attacker,defender,slot,battle,incoming?1:0,critical,explainMove)).join('')}</div>
  <details class="calc-context"><summary>Battle conditions & calculation details</summary><p>${weather??'No weather'}${noWeather?' (ability suppression)':''}. You: ${esc(conditions(own))}. Opponent: ${esc(conditions(target))}.</p>
  <p>Opponent: ${esc(target.types.join(' / '))} · ${esc(target.ability)}. Speed ${a} vs ${b}, before move priority.</p>
  <p>${battle.sides?.map((side,i)=>`${i?'Foe':'You'}: ${[side.isReflect?'Reflect':'',side.isLightScreen?'Light Screen':''].filter(Boolean).join(', ')||'no screens'}`).join(' · ')??''}.</p>
  <p>Damage and averages are percentages of the target’s maximum HP. KO is the chance on a successful hit, using remaining HP. ${critical?'Critical-hit scenario.':'Normal hits; random criticals excluded.'} Refreshed when Team opens; battle stays paused.</p>
  ${selected!==party.activeIndex||targetIndex!==battle.enemyActive?'<p>Bench previews exclude switch-in effects.</p>':''}
  <p>Generation 3 · <a href="https://github.com/smogon/damage-calc" target="_blank" rel="noopener">Calculation engine</a>. Conditional moves are labelled.</p></details></section>`;
}
