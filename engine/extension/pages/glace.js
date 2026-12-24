import { start, tick } from '../lib/glace.js';

const $ = id => document.getElementById(id);
const query = new URLSearchParams(location.search);
const errors = {
  dnsNotFound: ['Site introuvable', 'Vérifie l’orthographe de l’adresse et ta connexion.'],
  netOffline: ['Hors connexion', 'Vérifie le Wi-Fi ou le câble réseau, puis réessaie.'],
  connectionFailure: ['Connexion refusée', 'Le serveur ne répond pas sur cette adresse. Vérifie le site ou réessaie plus tard.'],
  netTimeout: ['Délai dépassé', 'Le serveur a mis trop de temps à répondre.'],
  netReset: ['Connexion réinitialisée', 'La connexion a été coupée pendant le chargement.'],
  netInterrupt: ['Connexion interrompue', 'La page n’a pas pu finir de se charger.'],
};
const reason = query.get('reason');
if (Object.hasOwn(errors, reason)) {
  $('network').hidden = false;
  $('back').hidden = true;
  const [title, hint] = errors[reason];
  $('error').textContent = title;
  $('hint').textContent = hint;
  addEventListener('online', () => { $('hint').textContent = 'Le réseau est de nouveau disponible. Tu peux réessayer.'; });
  addEventListener('offline', () => { $('hint').textContent = errors.netOffline[1]; });
  for (const id of ['details', 'retry']) $(id).onclick = () => browser.pouleyPrivate.finishNetworkScene(query.get('id'), id === 'retry');
}

const canvas = document.querySelector('canvas');
const c = canvas.getContext('2d', { alpha: false });
const sprites = window.PouleySprites;
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
const project = (x, z, y = 0) => {
  const scale = 1 / (1 - z / 740);
  return [480 + x * scale, 269 + (.72 * z - y) * scale, scale];
};
function poly(ctx, color, ...points) {
  ctx.fillStyle = color;
  ctx.beginPath();
  for (const [x,y] of points) ctx.lineTo(x,y);
  ctx.closePath();
  ctx.fill();
}
function oval(ctx, color, x, y, w, h = w) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.ellipse(x,y,w,h,0,0,Math.PI * 2);
  ctx.fill();
}
function gradient(ctx, top, bottom, ...stops) {
  const g = ctx.createLinearGradient(0, top, 0, bottom);
  stops.forEach((v,i) => g.addColorStop(i / (stops.length - 1), v));
  return g;
}

// Le décor est calculé une fois, y compris les facettes et la tranche de la glace.
const scenery = document.createElement('canvas');
scenery.width = 960;
scenery.height = 432;
function landscape() {
  const g = scenery.getContext('2d', { alpha: false });
  let seed = 193;
  const rand = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  g.fillStyle = gradient(g,0,290,'#0b122c','#253669','#8876a4','#142846');
  g.fillRect(0,0,960,432);
  for (let i=0;i<165;i++) oval(g,'#d7f0ff95',rand()*960,rand()*155,rand()+.25);
  for (const r of [78,57,43,35]) oval(g,'#ccf7ff0e',676,81,r);
  oval(g,'#ebfbff',676,81,31);
  for (const [x,y,w] of [[85,73,170],[247,38,190],[393,93,163],[542,68,164],[826,51,196],[945,97,135]]) {
    poly(g,'#3a507d',[x-w,187],[x,y],[x+w,187]);
    poly(g,'#253968',[x,y],[x+w,187],[x-w*.25,187]);
    const d = (187-y)*.34;
    poly(g,'#b3cde4',[x-w*.34,y+d],[x,y],[x+w*.34,y+d],[x+w*.09,y+d*.58],[x,y+d*.85],[x-w*.07,y+d*.5]);
  }
  g.fillStyle = gradient(g,174,432,'#254364','#102541','#0a1326');
  g.fillRect(0,174,960,258);
  function pine(x,y,h,color) {
    for(let i=0;i<3;i++) {
      const w=h*(.12+i*.045), b=y-h*(.52-i*.26);
      poly(g,color,[x-w,b],[x,b-h*.48],[x+w,b]);
      poly(g,'#badef94d',[x-w,b],[x,b-h*.48],[x-w*.4,b-h*.11]);
    }
  }
  for (let x=0;x<980;x+=7) pine(x,173+rand()*6,16+rand()*52,'#172a49');
  for (let i=0;i<120;i++) {
    const x=rand()*960;
    if (x<180 || x>780) pine(x,190+rand()*60,38+rand()*128,'#0b1930');
  }
  // La cabane vide, de l’autre côté du lac.
  g.fillStyle='#19233a'; g.fillRect(426,139,92,42);
  g.fillStyle='#101b31'; g.fillRect(490,104,10,26);
  poly(g,'#101827',[410,144],[452,109],[502,111],[533,144]);
  poly(g,'#d3e6fb',[410,145],[452,107],[504,108],[534,141],[481,140],[452,116]);
  g.fillStyle='#ffbb65';
  for(const x of [439,492]) for(const y of [149,156]) { g.fillRect(x,y,5,6); g.fillRect(x+7,y,5,6); }
  g.fillStyle='#0a1326'; g.fillRect(461,150,15,31);
  const a=project(-414,-131), b=project(414,-131), d=project(-414,131), e=project(414,131);
  poly(g,gradient(g,369,420,'#3f7ca5','#112444'),d,e,[e[0],421],[d[0],421]);
  for(let i=0;i<42;i++) {
    const x=rand()*960;
    poly(g,'#83ecff40',[x,d[1]],[x+rand()*28,d[1]],[x-8,400+rand()*22]);
  }
  poly(g,gradient(g,188,384,'#93cbe5','#578fbb','#31598b'),a,b,e,d);
  g.save(); g.clip();
  for(let j=0;j<90;j++) {
    const x=rand()*960, y=186+rand()*200;
    poly(g,'#b3edff19',[x,y],[x+rand()*175,y-7],[x+rand()*80,y+rand()*19]);
  }
  for(let i=0;i<60;i++) {
    g.fillStyle='#ffffff38'; g.fillRect(rand()*960,190+rand()*190,rand()*88,1.3);
  }
  for(const dir of [-1,1]) {
    const point = (x,z) => project(dir*x,z);
    poly(g,'#ccf4ff85',point(414,33),point(240,57),point(282,64),point(146,98),point(297,65),point(256,58));
    poly(g,'#d5faff90',point(330,45),point(280,21),point(328,47));
  }
  g.restore();
  poly(g,'#ccf8ff',d,e,[e[0],e[1]+4],[d[0],d[1]+4]);
}
landscape();

// Un sprite extrudé en petits blocs, précalculé pour chaque pose et direction.
const frames = new Map();
function sprite(pixels, flip) {
  if (!frames.has(pixels)) frames.set(pixels, []);
  const cache = frames.get(pixels);
  if (cache[+flip]) return cache[+flip];
  const image = document.createElement('canvas');
  image.width = image.height = 104;
  const g = image.getContext('2d');
  for (let layer=6; layer>=0; layer--) {
    pixels.forEach((row, y) => [...row].forEach((ch, x) => {
      if (ch === '.') return;
      const col = flip ? row.length-1-x : x;
      g.fillStyle = sprites.PALETTE[ch];
      const px=48+(col-row.length/2)*6+layer, py=6+y*6-layer;
      g.fillRect(px,py,6,6);
      if (layer) {
        g.fillStyle = pixels[y-1]?.[x] === '.' ? '#ffffff44' : '#0a164955';
        g.fillRect(px,py,6,6);
      }
    }));
  }
  return cache[+flip] = image;
}
let game=start(), phase='ready', frame=0, last=0, death=0;
let best=Number(localStorage.getItem('glace-record')) || 0;
const held = new Set();
let jump=false, pointer=null;
function draw() {
  c.drawImage(scenery,0,0);
  const t=game.t;
  const items = [...game.foxes, ...game.prizes, game].sort((a,b) => a.z-b.z);
  for (const a of items) {
    const [x,y,k]=project(a.x,a.z);
    const hen=a===game;
    const fox=!!a.dir;
    const bite=hen && game.caught ? Math.min(1,death*4) : 0;
    if(bite===1) continue;
    const h=(a.y || 0)*k;
    const bob=reduced.matches ? 0 : Math.sin(t*(fox ? 19 : 6));
    oval(c,'#10204166',x,y+3,(fox ? 32 : hen ? 23 : 13)*k,6*k);
    if (!fox && !hen) {
      const egg=a.kind==='egg', color=egg?'#ffde63':'#67ebff';
      c.save(); c.translate(x,y-16+bob*3); c.scale(k,k);
      oval(c,color+'33',0,0,22); oval(c,color+'33',0,0,16);
      if (egg) {
        oval(c,color,0,0,10,13); oval(c,'#fff6b8',-2,-3,6,9);
      } else {
        poly(c,color,[0,-15],[11,0],[0,15],[-11,0]);
        poly(c,'#edffff',[0,-15],[0,3],[-11,0]);
      }
      c.restore(); continue;
    }
    const pose = !reduced.matches && (fox || Math.abs(game.vx)+Math.abs(game.vz)>28) ? Math.floor(t*9)%2 : 0;
    const pic=sprite((hen ? sprites.POULE_RUN : sprites.RENARD)[pose],hen ? game.vx>0 : a.dir>0);
    c.save();
    c.translate(x,y-h+(fox ? bob*2 : 0));
    c.scale(k*(1-bite),k*(1-bite));
    if(hen && game.shield) { oval(c,'#ffe87438',0,-24,39); c.strokeStyle='#ffea90'; c.lineWidth=2; c.stroke(); }
    if(hen && !reduced.matches) c.rotate(game.vx/2100+bite*2);
    c.drawImage(pic,-34,hen ? -59 : -49,68,68);
    c.restore();
  }
  if(game.caught && !reduced.matches) {
    for(let j=0;j<15;j++) {
      const [x,y]=project(game.x,game.z);
      c.fillStyle=j%3?'#ffe100':'#f8f2d9';
      c.fillRect(x+Math.sin(j*24)*death*110,y-20-death*(110+j*7)+165*death*death,5,4);
    }
  }
  if(!reduced.matches) for(let j=0;j<68;j++) {
    oval(c,'#ebf7ff88',(j*137+t*14)%960,(j*83+t*(12+j%23))%432,j%3*.45+.45);
  }
  const score=Math.floor(t*10)+' m';
  if($('score').textContent!==score) $('score').textContent=score;
  const bonus=[game.shield ? 'Bouclier' : '',game.slow ? 'Ralenti '+Math.ceil(game.slow)+' s' : ''].filter(Boolean).join(' · ');
  if($('bonus').textContent!==bonus) $('bonus').textContent=bonus;
}
function state(next,title,story,label) {
  phase=next;
  held.clear(); pointer=null; jump=false;
  $('chapter').textContent=title;
  $('story').textContent=story;
  $('play').textContent=label;
  $('play').disabled=next==='caught';
  $('best').textContent=best ? 'Record '+best+' m' : '';
}
function pause() {
  if(phase!=='run') return;
  cancelAnimationFrame(frame);
  state('paused','La meute attend','Le temps est arrêté. Reprends quand tu es prêt.','Reprendre');
}
function animate(now) {
  const dt=Math.max(0,Math.min(.05,(now-last)/1000));
  last=now;
  if(phase==='run') {
    const key=(...keys)=>Number(keys.some(k=>held.has(k)));
    const input={x:key('arrowright','d')-key('arrowleft','q','a'),z:key('arrowdown','s')-key('arrowup','z','w'),jump};
    if(pointer) {
      const [x,y]=project(game.x,game.z);
      input.x=(pointer.x-x)/65; input.z=(pointer.y-y)/55;
    }
    const count=Math.ceil(dt*120);
    for(let i=0;i<count;i++) { tick(game,input,dt/count); input.jump=jump=false; }
    if(game.caught) {
      death=reduced.matches ? .7 : 0;
      state('caught','Un cri dans la nuit','Le renard a croqué Pouley. Sur le lac, il ne reste que quelques plumes jaunes.','Rejouer');
    }
  }
  if(phase==='caught' && (death+=dt)>=.7) {
    best=Math.max(best,Math.floor(game.t*10));
    localStorage.setItem('glace-record',String(best));
    state('over','Le lac retombe dans le silence','Le renard a dévoré Pouley. Il ne reste que ses plumes sur la glace.','Rejouer');
  }
  draw();
  if(phase==='run'||phase==='caught') frame=requestAnimationFrame(animate);
}
function play() {
  if(phase==='run') return pause();
  if(phase==='caught') return;
  if(phase!=='paused') { game=start(); death=0; }
  state('run','Tiens le plus longtemps possible','Anticipe la glissade. Change de direction pour freiner ou saute juste avant la morsure.','Pause');
  canvas.focus({preventScroll:true});
  last=performance.now();
  frame=requestAnimationFrame(animate);
}
$('play').onclick=play;
addEventListener('keydown',e=>{
  if(e.ctrlKey||e.altKey||e.metaKey||e.target.closest('button,a')) return;
  const k=e.key.toLowerCase();
  if(!['p',' ','enter','arrowleft','arrowright','arrowdown','arrowup','z','q','s','d','w','a'].includes(k)) return;
  e.preventDefault();
  if(e.repeat) return;
  if(k==='p'||k==='enter'||phase!=='run') return play();
  if(k===' ') jump=true;
  held.add(k);
});
addEventListener('keyup',e=>held.delete(e.key.toLowerCase()));
function target(e) {
  const rect=canvas.getBoundingClientRect();
  pointer={id:e.pointerId,x:(e.clientX-rect.left)*960/rect.width,y:(e.clientY-rect.top)*432/rect.height};
}
canvas.onpointerdown=e=>{
  if(e.button!==0) return;
  if(phase!=='run') play();
  if(pointer) { jump=true; return; }
  canvas.setPointerCapture(e.pointerId);
  target(e);
};
canvas.onpointermove=e=>{ if(pointer?.id===e.pointerId) target(e); };
canvas.onlostpointercapture=e=>{ if(pointer?.id===e.pointerId) pointer=null; };
addEventListener('blur',pause);
document.addEventListener('visibilitychange',()=>{ if(document.hidden) pause(); });
$('best').textContent=best ? 'Record '+best+' m' : '';
draw();
