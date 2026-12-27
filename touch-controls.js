import {reference} from './team-reference.js';
import {findStatus} from './game-link.js';
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const landscape=()=>matchMedia('(pointer: coarse) and (orientation: landscape) and (max-height: 500px)').matches;

export function createTouchMenuReader(emulator,seed){
 let base=-1;
 return ()=>{
  const heap=emulator.getEmscriptenModule().HEAPU8;
  if(base<0){const marker=findStatus(heap,seed>>>0);if(marker<0)return null;base=marker-(reference.symbols.sStatus-0x02000000);}
  const offset=base+reference.symbols.gDailyRedTouch-0x02000000;
  const bytes=heap.slice(offset,offset+8);
  if(bytes.length!==8||bytes[0]<1||bytes[0]>5||!bytes[2]||bytes[2]>8)return null;
  const [kind,cursor,count,columns,x,y,width,rowHeight]=bytes;
  return {kind,cursor,count,columns,x,y,width,rowHeight,key:[kind,count,columns,x,y,width,rowHeight].join(':')};
 };
}
export function menuTarget(menu,x,y){
 if(!menu)return null;
 if(menu.kind===4){
  if(x>=184&&y>=136)return {cancel:true};
  if(x<88&&y>=16&&y<104)return {index:0};
  if(x>=88&&x<240&&y>=8&&y<128){const index=1+Math.floor((y-8)/24);return index<menu.count?{index}:null;}
  return null;
 }
 const row=Math.floor((y-menu.y)/menu.rowHeight),col=Math.floor((x-menu.x)/(menu.width/menu.columns));
 const index=row*menu.columns+col;
 if(x<menu.x||x>=menu.x+menu.width||y<menu.y||col<0||col>=menu.columns||index<0||index>=menu.count)return null;
 return menu.kind===5?{index,cycle:x>=146?(x>=184?'right':'left'):null}:{index};
}

export function createLandscapeTouch({consoleElement,app,toggle,getEmulator,isPaused,setDirection}){
 const surface=document.createElement('div');surface.className='landscape-touch';surface.setAttribute('aria-hidden','true');consoleElement.append(surface);
 const stick=document.createElement('span');stick.className='touch-stick';surface.append(stick);
 let enabled=false,reader=null,gesture=null,epoch=0,busy=false;
 try{enabled=localStorage.getItem('dailyred-landscape-touch')==='true';}catch{}
 const active=()=>enabled&&landscape()&&app.dataset.state==='playing'&&!isPaused();
 const release=()=>{gesture=null;stick.hidden=true;setDirection(null);};
 function refresh(){release();epoch++;consoleElement.classList.toggle('touch-mode',enabled);toggle.setAttribute('aria-pressed',String(enabled));toggle.textContent=enabled?'Buttons':'Touch mode';toggle.hidden=!landscape()||app.dataset.state!=='playing';
 }
 toggle.addEventListener('click',()=>{toggle.blur();enabled=!enabled;try{localStorage.setItem('dailyred-landscape-touch',String(enabled));}catch{}refresh();});
 matchMedia('(orientation: landscape)').addEventListener('change',refresh);
 window.addEventListener('blur',()=>{release();epoch++;});
 document.addEventListener('visibilitychange',refresh);
 async function pulse(key,token){
  if(token!==epoch||!active())return false;
  const emulator=getEmulator();if(!emulator)return false;
  emulator.pressDown(key);try{await wait(65);}finally{if(getEmulator()===emulator)emulator.pressUp(key);}
  await wait(45);return token===epoch&&active();
 }
 async function choose(menu,target){
  if(busy||!target)return;busy=true;const token=epoch;
  try{
   if(target.cancel){await pulse('b',token);return;}
   for(let step=0;step<12;step++){
    if(token!==epoch||!active())return;
    let current=reader?.();
    for(let attempt=0;!current&&attempt<4;attempt++){await wait(16);current=reader?.();}
    if(!current||current.key!==menu.key)return;
    if(current.cursor===target.index){
     if(current.kind===5){if(target.index===6)await pulse('b',token);else if(target.cycle)await pulse(target.cycle,token);}
     else await pulse('a',token);return;
    }
    let key;
    if(current.kind===4){key=current.cursor===7?'down':current.cursor<target.index?'down':'up';}
    else if(current.columns===2){key=(current.cursor%2)!==(target.index%2)?(target.index%2?'right':'left'):target.index>current.cursor?'down':'up';}
    else key=target.index>current.cursor?'down':'up';
    if(!await pulse(key,token))return;
   }
  }finally{busy=false;}
 }
 const coordinates=event=>{
  const canvas=consoleElement.querySelector('canvas');if(!canvas)return null;
  const rect=canvas.getBoundingClientRect();
  const x=(event.clientX-rect.left)*240/rect.width,y=(event.clientY-rect.top)*160/rect.height;
  return x>=0&&x<240&&y>=0&&y<160?{x,y}:null;
 };
 surface.addEventListener('pointerdown',event=>{
  if(!active()||busy||gesture)return;event.preventDefault();surface.setPointerCapture(event.pointerId);
  const menu=reader?.(),point=coordinates(event);
  gesture={id:event.pointerId,x:event.clientX,y:event.clientY,menu,target:point&&menuTarget(menu,point.x,point.y),moving:false};
 });
 surface.addEventListener('pointermove',event=>{
  if(!gesture||gesture.id!==event.pointerId||!active()||gesture.menu)return;
  const dx=event.clientX-gesture.x,dy=event.clientY-gesture.y;
  if(Math.hypot(dx,dy)<12){setDirection(null);return;}
  gesture.moving=true;setDirection(Math.abs(dx)>Math.abs(dy)?(dx>0?'right':'left'):(dy>0?'down':'up'));
  const box=surface.getBoundingClientRect();stick.hidden=false;stick.style.left=`${gesture.x-box.left}px`;stick.style.top=`${gesture.y-box.top}px`;
 });
 surface.addEventListener('pointerup',event=>{
  if(!gesture||gesture.id!==event.pointerId)return;const previous=gesture;release();
  if(!active())return;
  if(previous.menu){if(Math.hypot(event.clientX-previous.x,event.clientY-previous.y)<16)choose(previous.menu,previous.target);}
  else if(!previous.moving)pulse('a',epoch);
 });
 surface.addEventListener('pointercancel',()=>{release();epoch++;});
 surface.addEventListener('lostpointercapture',release);
 refresh();
 return {attach(emulator,seed){reader=createTouchMenuReader(emulator,seed);refresh();},reset(){reader=null;epoch++;release();},refresh,cancel(){epoch++;if(gesture)release();},get menu(){return reader?.();}};
}
