// The pinned Gen 3 engine operates on actual ROM stats, not estimated EV sets.
import {Pokemon,Move,Field,Generations,calculate} from './vendor/damage-calc.js';
import {reference} from './team-reference.js';
const gen=Generations.get(3),keys=['hp','atk','def','spe','spa','spd'];
const id=s=>s.toLowerCase().replace(/[^a-z0-9]/g,'');
const find=(collection,name)=>collection.get(id(name));
export function statusName(bits=0){return bits&128?'tox':bits&16?'brn':bits&64?'par':bits&32?'frz':bits&8?'psn':bits&7?'slp':'';}
export function weatherName(bits=0){return bits&7?'Rain':bits&24?'Sand':bits&96?'Sun':bits&128?'Hail':undefined;}
export function battlePokemon(mon){
 const species=reference.species[mon.battleSpecies??mon.id]??mon;
 const p=new Pokemon(gen,species.name,{level:mon.level,nature:mon.nature,item:find(gen.items,mon.item??'')?.name,
  ability:find(gen.abilities,mon.ability??'')?.name,abilityOn:!!mon.flashFire,status:statusName(mon.status1),
  ivs:Object.fromEntries(keys.map((k,i)=>[k,mon.ivs[i]])),evs:Object.fromEntries(keys.map((k,i)=>[k,mon.evs?.[i]??0])),
  boosts:Object.fromEntries(['atk','def','spe','spa','spd'].map((k,i)=>[k,mon.stages?.[i+1]??0]))});
 // Call calculateADV directly: the public wrapper clones away overridden stats.
 p.rawStats=Object.fromEntries(keys.map((k,i)=>[k,i===0?mon.maxHp:mon.stats[i-1]]));
 p.stats={...p.rawStats};p.originalCurHP=mon.hp;p.types=[...mon.types];p.weightkg=(mon.weight??species.weight)/10;return p;
}
function convolve(a,b){const out=new Map();for(const [x,p] of a)for(const [y,q] of b)out.set(x+y,(out.get(x+y)??0)+p*q);return out;}
function rolls(damage){
 if(typeof damage==='number')return new Map([[damage,1]]);
 if(Array.isArray(damage[0]))return damage.reduce((all,hit)=>convolve(all,rolls(hit)),new Map([[0,1]]));
 const out=new Map();for(const d of damage)out.set(d,(out.get(d)??0)+1/damage.length);return out;
}
function mix(parts){const out=new Map();for(const [dist,weight] of parts)for(const [d,p] of dist)out.set(d,(out.get(d)??0)+p*weight);return out;}
const chance=(dist,hp)=>[...dist].reduce((sum,[d,p])=>sum+(d>=hp?p:0),0);
export function matchupSpeeds(own, target, battle) {
 const noWeather = [own.ability, target.ability].some(a => ['Cloud Nine','Air Lock'].includes(a));
 const weather = noWeather ? undefined : weatherName(battle.weather);
 return {noWeather, weather, a: effectiveSpeed(own, weather), b: effectiveSpeed(target, weather)};
}
export function effectiveSpeed(mon,weather){
 let value=mon.stats[2],stage=mon.stages?.[3]??0;
 if((mon.ability==='Swift Swim'&&weather==='Rain')||(mon.ability==='Chlorophyll'&&weather==='Sun'))value*=2;
 value=stage>=0?Math.floor(value*(2+stage)/2):Math.floor(value*2/(2-stage));
 if(mon.item==='Macho Brace')value=Math.floor(value/2);if(statusName(mon.status1)==='par')value=Math.floor(value/4);return Math.max(1,value);
}
// The calculator indexes these four Gen III attacks by their newer spellings.
const aliases={VICE_GRIP:'Vise Grip',HI_JUMP_KICK:'High Jump Kick',FAINT_ATTACK:'Feint Attack',SMELLING_SALT:'Smelling Salts'};
export function damageFor(attacker,defender,slot,battle={},side=0,critical=false){
 let info=reference.moves[slot.id];const notes=[];
 if(info.key==='NATURE_POWER'){
  const terrainMoves=['STUN_SPORE','RAZOR_LEAF','EARTHQUAKE','HYDRO_PUMP','SURF','BUBBLE_BEAM','ROCK_SLIDE','SHADOW_BALL','SWIFT','SWIFT'];
  const called=Object.values(reference.moves).find(m=>m.key===(terrainMoves[battle.terrain??9]??'SWIFT'));
  info={...called,name:'Nature Power → '+called.name};notes.push('Uses the current battle terrain.');
 }
 const key=info.key,targetHp=defender.substituteHp||defender.hp;
 const abilityWeather=[attacker.ability,defender.ability].some(a=>['Cloud Nine','Air Lock'].includes(a))?undefined:weatherName(battle.weather);
 let name=find(gen.moves,aliases[key]??info.name.split(' → ').at(-1))?.name;if(key==='HIDDEN_POWER')name='Hidden Power';
 if(!name)return {info,note:'This move is not supported by the calculator.'};
 if(info.power===0&&key!=='PAIN_SPLIT')return {info,note:'Status move — no direct damage.'};
 if(['COUNTER','MIRROR_COAT','BIDE','BEAT_UP','FUTURE_SIGHT','DOOM_DESIRE'].includes(key))return {info,note:'Depends on previous hits, contributors or the queued attack. A single immediate damage range would be misleading.'};
 if(attacker.hp===0||defender.hp===0)return {info,note:'This Pokémon has fainted.'};
 const field=()=>new Field({weather:abilityWeather,attackerSide:{...battle.sides?.[side],isCharge:!!(attacker.status3&512)},defenderSide:{...battle.sides?.[1-side],isForesight:!!(defender.status2&0x20000000)}});
 let bp=info.power,type=info.type;
 if(key==='HIDDEN_POWER'){
  type=['Fighting','Flying','Poison','Ground','Rock','Bug','Ghost','Steel','Fire','Water','Grass','Electric','Psychic','Ice','Dragon','Dark'][Math.floor(attacker.ivs.reduce((s,iv,i)=>s+((iv&1)<<i),0)*15/63)];
  bp=30+Math.floor(attacker.ivs.reduce((s,iv,i)=>s+(((iv>>1)&1)<<i),0)*40/63);
 }
 if(key==='RETURN')bp=Math.max(1,Math.floor(attacker.friendship*10/25));
 if(key==='FRUSTRATION')bp=Math.max(1,Math.floor((255-attacker.friendship)*10/25));
 if(key==='FURY_CUTTER')bp=10*2**Math.min(4,attacker.furyCutter??0);
 if(key==='ROLLOUT'||key==='ICE_BALL')bp=30*2**(attacker.rollout?5-attacker.rollout:0)*(attacker.defenseCurl?2:1);
 if(key==='SPIT_UP')bp=100*(attacker.stockpile??0);
 if(key==='WEATHER_BALL')bp=50; // The engine doubles it itself.
 if(key==='SPIT_UP'&&!bp)return {info,note:'Fails without Stockpile.'};
 if(((defender.status3&64)&&['GUST','TWISTER'].includes(key))||((defender.status3&128)&&['EARTHQUAKE','MAGNITUDE'].includes(key))||((defender.status3&0x40000)&&['SURF','WHIRLPOOL'].includes(key)))bp*=2;
 function calc(power=bp,hits){
  const move=new Move(gen,name,{isCrit:critical,...(hits?{hits}:{}),overrides:{basePower:power,type}});
  return calculate(gen,battlePokemon(attacker),battlePokemon(defender),move,field());
 }
 let result=calc(),dist=rolls(result.damage);
 if(key==='MAGNITUDE')dist=mix([[10,.05],[30,.1],[50,.2],[70,.3],[90,.2],[110,.1],[150,.05]].map(([p,w])=>[rolls(calc(p*(defender.status3&128?2:1)).damage),w]));
 if(key==='PRESENT'){dist=mix([[40,.4],[80,.3],[120,.1]].map(([p,w])=>[rolls(calc(p).damage),w]).concat([[new Map([[0,1]]),.2]]));notes.push('Includes the 20% healing outcome as 0 damage; it heals the target by ¼ max HP.');}
 const moveData=find(gen.moves,name);
 if(Array.isArray(moveData?.multihit)&&key!=='TRIPLE_KICK'){
  dist=mix([[2,3/8],[3,3/8],[4,1/8],[5,1/8]].map(([hits,w])=>[rolls(calc(bp,hits).damage),w]));notes.push('Includes the Gen 3 distribution of 2–5 hits.');
 }
 let tripleHits;
 if(key==='TRIPLE_KICK'){
  const kick=power=>{const move=new Move(gen,'Low Kick',{isCrit:critical,hits:1,overrides:{basePower:power,type:'Fighting'}});move.name='Triple Kick hit';return rolls(calculate(gen,battlePokemon(attacker),battlePokemon(defender),move,field()).damage);};
  const one=kick(10),two=convolve(one,kick(20)),three=convolve(two,kick(30));tripleHits=[one,two,three];notes.push('Includes the second and third kicks missing; hit chance shown is for the first kick.');
 }
 const immune=[...dist.keys()].every(d=>d===0);
 if(!immune){
  if(key==='SUPER_FANG')dist=new Map([[Math.max(1,Math.floor(defender.hp/2)),1]]);
  if(key==='ENDEAVOR')dist=new Map([[Math.max(0,defender.hp-attacker.hp),1]]);
  if(key==='PSYWAVE'){dist=new Map();for(let roll=0;roll<=10;roll++){const d=Math.floor(attacker.level*(50+10*roll)/100);dist.set(d,(dist.get(d)??0)+1/11);}}
 }
 if(['FISSURE','HORN_DRILL','GUILLOTINE','SHEER_COLD'].includes(key)){dist=new Map([[immune||defender.ability==='Sturdy'||attacker.level<defender.level?0:defender.hp,1]]);notes.push('One-hit KO move; level-based accuracy, blocked by Sturdy.');}
 if(key==='SPIT_UP'){
  // FireRed multiplies the post-formula 100-power damage by Stockpile,
  // then applies STAB/types, without the usual random damage multiplier.
  const source=battlePokemon(attacker),target=battlePokemon(defender);source.types=['???'];target.types=['???'];
  const move=new Move(gen,name,{isCrit:false,overrides:{basePower:100,type}});
  const base=Math.max(...rolls(calculate(gen,source,target,move,field()).damage).keys());
  let value=base*(attacker.stockpile??0);if(attacker.types.includes(type))value=Math.floor(value*1.5);
  for(const t of defender.types)value=Math.floor(value*(gen.types.get(id(type))?.effectiveness[t]??1));
  dist=new Map([[immune?0:value,1]]);notes.push('FireRed Spit Up: fixed roll for the current Stockpile count; no critical hit.');
 }
 if(defender.substituteHp)notes.push(`Damage targets the ${defender.substituteHp} HP Substitute; excess does not reach the Pokémon.`);
 if(slot.pp===0)notes.push('No PP remaining.');if(attacker.disabledMove===slot.id)notes.push('Currently disabled.');
 if(attacker.status2&0x400000)notes.push('The attacker must recharge before moving.');
 if(['FOCUS_PUNCH','SNORE','DREAM_EATER','FAKE_OUT'].includes(key))notes.push('Requires the move’s condition to succeed.');
 if(['HYPER_BEAM','BLAST_BURN','HYDRO_CANNON','FRENZY_PLANT'].includes(key))notes.push('Requires a recharge turn after a successful hit.');
 if(['SELF_DESTRUCT','EXPLOSION'].includes(key))notes.push('The user faints after using this move.');
 if(['SOLAR_BEAM','SKULL_BASH','SKY_ATTACK','RAZOR_WIND','FLY','DIG','DIVE','BOUNCE'].includes(key))notes.push('Damage is for the attacking turn; charging/invulnerability may take another turn.');
 let stage=(attacker.stages?.[6]??0)-((defender.status2&0x20000000)?0:(defender.stages?.[7]??0));stage=Math.max(-6,Math.min(6,stage));
 const fractions=[.33,.36,.43,.5,.6,.75,1,1.33,1.66,2,2.33,2.66,3];
 let accuracy=Math.floor((key==='THUNDER'&&abilityWeather==='Sun'?50:info.accuracy)*fractions[stage+6]);
 if(attacker.ability==='Compound Eyes')accuracy=Math.floor(accuracy*1.3);
 if(defender.ability==='Sand Veil'&&abilityWeather==='Sand')accuracy=Math.floor(accuracy*.8);
 if(attacker.ability==='Hustle'&&result.move.category==='Physical')accuracy=Math.floor(accuracy*.8);
 if(['Brightpowder','Bright Powder'].includes(defender.item))accuracy=Math.floor(accuracy*.9);
 if(defender.item==='Lax Incense')accuracy=Math.floor(accuracy*.95);accuracy=Math.min(1,accuracy/100);
 if(!info.accuracy||(key==='THUNDER'&&abilityWeather==='Rain')||['SWIFT','AERIAL_ACE','FAINT_ATTACK','MAGICAL_LEAF','SHOCK_WAVE','VITAL_THROW'].includes(key))accuracy=1;
 if(['FISSURE','HORN_DRILL','GUILLOTINE','SHEER_COLD'].includes(key))accuracy=Math.min(1,Math.max(0,(30+attacker.level-defender.level)/100));
 if(defender.status3&64&&!['GUST','TWISTER','THUNDER','SKY_UPPERCUT'].includes(key))accuracy=0;
 if(defender.status3&128&&!['EARTHQUAKE','MAGNITUDE'].includes(key))accuracy=0;
 if(defender.status3&0x40000&&!['SURF','WHIRLPOOL'].includes(key))accuracy=0;
 if(tripleHits)dist=mix([[tripleHits[0],1-accuracy],[tripleHits[1],accuracy*(1-accuracy)],[tripleHits[2],accuracy*accuracy]]);
 const min=Math.min(...dist.keys()),max=Math.max(...dist.keys()),average=[...dist].reduce((s,[d,p])=>s+d*p,0);
 const recovery=result.recovery(),recoil=result.recoil();
 return {info,min,max,average,accuracy,ko:chance(dist,targetHp),twoHit:chance(convolve(dist,dist),targetHp),dist:[...dist].sort((a,b)=>a[0]-b[0]),recovery:recovery.text,recoil:recoil.text,recoveryRange:recovery.recovery,recoilRange:recoil.recoil,notes,substitute:!!defender.substituteHp,type:result.move.type,attackerSpeed:effectiveSpeed(attacker,abilityWeather),defenderSpeed:effectiveSpeed(defender,abilityWeather)};
}
