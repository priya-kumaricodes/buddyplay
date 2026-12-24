"use strict";
/* ============================================================
   PLAY WITH FRIEND — single-file private 2-player Ludo
   Online transport: PeerJS (WebRTC, encrypted device-to-device)
   ============================================================ */
const $ = id => document.getElementById(id);
const $$ = sel => Array.from(document.querySelectorAll(sel));
const delay = ms => new Promise(r => setTimeout(r, ms));
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const clamp = (v,a,b)=>Math.max(a,Math.min(b,v));
// Build DOM nodes with textContent only (never innerHTML with user data).
const mkEl=(tag,cls,text)=>{ const e=document.createElement(tag); if(cls) e.className=cls; if(text!=null) e.textContent=text; return e; };
// Convert a legacy app string (tags + esc()-encoded user text) to plain text safely.
function htmlToPlain(html){
  return String(html??'').replace(/<br\s*\/?>/gi,'\n').replace(/<\/?(strong|b|em|span|div|i)>/gi,'')
    .replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&quot;/g,'"').replace(/&#39;/g,"'").replace(/&amp;/g,'&');
}
function randHex(bytes=16){
  try{
    const arr=new Uint8Array(bytes); crypto.getRandomValues(arr);
    return Array.from(arr).map(x=>x.toString(16).padStart(2,'0')).join('');
  }catch(e){
    let s=''; for(let i=0;i<bytes*2;i++) s+='0123456789abcdef'[Math.floor(Math.random()*16)]; return s;
  }
}
function hash32(str){
  let h=0x811c9dc5; const s=String(str);
  for(let i=0;i<s.length;i++){ h^=s.charCodeAt(i); h=Math.imul(h,0x01000193); }
  h^=h>>>16; h=Math.imul(h,0x7feb352d); h^=h>>>15; h=Math.imul(h,0x846ca68b); h^=h>>>16;
  return h>>>0;
}
async function sha256Hex(text){
  try{
    if(window.crypto && crypto.subtle && crypto.subtle.digest){
      const buf=await crypto.subtle.digest('SHA-256', new TextEncoder().encode(String(text)));
      return Array.from(new Uint8Array(buf)).map(x=>x.toString(16).padStart(2,'0')).join('');
    }
  }catch(e){ /* fall through */ }
  let out=''; let s=String(text);
  for(let i=0;i<8;i++){ out+=hash32(s+'#'+i).toString(16).padStart(8,'0'); }
  return out;
}
function sanitizeName(v, fallback){
  const s=String(v||'').replace(/[<>"'\u0000-\u001F\u007F]/g,'').replace(/\s+/g,' ').trim().slice(0,24);
  return s || fallback;
}
async function copyText(text, label){
  try{ await navigator.clipboard.writeText(text); toast(`✅ ${label||'Copied'} to clipboard.`,'success'); }
  catch(e){
    const ta=document.createElement('textarea'); ta.value=text; document.body.appendChild(ta);
    ta.select(); try{document.execCommand('copy'); toast(`✅ ${label||'Copied'} to clipboard.`,'success');}
    catch(_){ toast('Copy failed — long-press the text to copy it manually.','error'); }
    ta.remove();
  }
}

/* ---------------- Audio (tiny synth, no files) ---------------- */
let audioCtx=null, soundOn=true;
function ensureAudio(){
  try{
    if(!audioCtx) audioCtx=new (window.AudioContext||window.webkitAudioContext)();
    if(audioCtx.state==='suspended') audioCtx.resume();
    return audioCtx;
  }catch(e){ return null; }
}
function tone(freq, dur=0.12, type='sine', vol=0.12, when=0, slideTo=null){
  const ctx=ensureAudio(); if(!ctx) return;
  const t=ctx.currentTime+when;
  const o=ctx.createOscillator(), g=ctx.createGain();
  o.type=type; o.frequency.setValueAtTime(freq,t);
  if(slideTo) o.frequency.exponentialRampToValueAtTime(Math.max(30,slideTo), t+dur);
  g.gain.setValueAtTime(vol,t); g.gain.exponentialRampToValueAtTime(0.001,t+dur);
  o.connect(g).connect(ctx.destination); o.start(t); o.stop(t+dur+0.02);
}
function playSound(kind){
  if(!soundOn) return;
  try{
    if(kind==='roll'){ tone(320,.07,'triangle',.1); tone(520,.07,'triangle',.1,.08); tone(700,.1,'triangle',.12,.16); }
    else if(kind==='step'){ tone(540,.05,'sine',.06); }
    else if(kind==='capture'){ tone(700,.25,'sawtooth',.12,0,120); tone(180,.2,'square',.08,.12,70); }
    else if(kind==='home'){ [523,659,784,1046].forEach((f,i)=>tone(f,.16,'triangle',.13,i*.09)); }
    else if(kind==='ladder'){ [400,520,660,840].forEach((f,i)=>tone(f,.13,'sine',.11,i*.07)); }
    else if(kind==='snake'){ tone(600,.5,'sine',.12,0,110); }
    else if(kind==='dare'){ tone(880,.14,'square',.09); tone(880,.14,'square',.09,.2); tone(1174,.22,'square',.1,.4); }
    else if(kind==='win'){ [523,659,784,1046,784,1046,1318].forEach((f,i)=>tone(f,.2,'triangle',.13,i*.12)); }
    else if(kind==='click'){ tone(700,.05,'sine',.07); }
    else if(kind==='pop'){ tone(500,.12,'sine',.12,0,900); }
  }catch(e){}
}

/* ---------------- Background music (generated, toggleable) ---------------- */
let musicOn=true;
try{ musicOn=localStorage.getItem('pwfMusicOn')!=='0'; }catch(e){}
let musicTimer=null, musicStep=0;
function updateMusicBtn(){
  const b=$('musicToggleBtn');
  if(b) b.textContent=musicOn?'🎵 Music On':'🔇 Music Off';
}
function startMusic(){
  if(!musicOn||musicTimer) return;
  if(!ensureAudio()) return;
  const chords=[[130.81,261.63,329.63,392.00],[110.00,220.00,261.63,329.63],[87.31,174.61,220.00,261.63],[98.00,196.00,246.94,293.66]];
  const melody=[3,2,1,2,3,1,2,1];
  musicTimer=setInterval(()=>{
    if(!musicOn) return;
    try{
      const chord=chords[Math.floor(musicStep/8)%4];
      if(musicStep%8===0) tone(chord[0],1.1,'triangle',0.05);
      const note=chord[melody[musicStep%8]];
      tone(note,0.42,'sine',0.038);
      if(musicStep%16===8) tone(chord[3]*2,0.5,'sine',0.02);
    }catch(e){}
    musicStep++;
  },330);
}
function stopMusic(){ if(musicTimer){ clearInterval(musicTimer); musicTimer=null; } }
function setMusic(on){
  musicOn=!!on;
  try{ localStorage.setItem('pwfMusicOn', musicOn?'1':'0'); }catch(e){}
  updateMusicBtn();
  if(musicOn){ ensureAudio(); startMusic(); playSound('pop'); }
  else stopMusic();
}

/* ---------------- Toasts / confetti ---------------- */
function toast(text, type=''){
  const box=$('toasts'); const el=document.createElement('div');
  el.className='toast '+type; el.textContent=htmlToPlain(text);
  box.appendChild(el);
  setTimeout(()=>{ el.style.opacity='0'; el.style.transition='opacity .35s'; setTimeout(()=>el.remove(),380); }, 3600);
  while(box.children.length>4) box.firstChild.remove();
}
function launchConfetti(count=90){
  const colors=['#ef4444','#f59e0b','#22c55e','#3b82f6','#ec4899','#a855f7','#fff'];
  for(let i=0;i<count;i++){
    const p=document.createElement('div'); p.className='confetti-piece';
    const sz=6+Math.random()*8;
    p.style.left=(Math.random()*100)+'vw';
    p.style.width=sz+'px'; p.style.height=(sz*0.55)+'px';
    p.style.background=colors[i%colors.length];
    p.style.setProperty('--drift', ((Math.random()*220)-110)+'px');
    p.style.setProperty('--rot', ((Math.random()*720)-180)+'deg');
    p.style.animationDuration=(2.1+Math.random()*1.6)+'s';
    p.style.animationDelay=(Math.random()*0.35)+'s';
    document.body.appendChild(p);
    setTimeout(()=>p.remove(), 4400);
  }
}

/* ---------------- Board geometry ---------------- */
// 52-square main track, clockwise from Red start (6,1). Coordinates are [row,col].
const PATH=[
 [6,1],[6,2],[6,3],[6,4],[6,5],[5,6],[4,6],[3,6],[2,6],[1,6],[0,6],[0,7],
 [0,8],[1,8],[2,8],[3,8],[4,8],[5,8],[6,9],[6,10],[6,11],[6,12],[6,13],[6,14],
 [7,14],[8,14],[8,13],[8,12],[8,11],[8,10],[8,9],[9,8],[10,8],[11,8],[12,8],[13,8],
 [14,8],[14,7],[14,6],[13,6],[12,6],[11,6],[10,6],[9,6],[8,5],[8,4],[8,3],[8,2],
 [8,1],[8,0],[7,0],[6,0]
];
const SAFE_ABS=new Set([0,8,13,21,26,34,39,47]);
// Classic Snakes & Ladders board (separate game, numbers 1-100)
const SNAKE_LADDERS={3:38, 8:14, 9:31, 15:26, 21:42, 28:84, 36:44, 51:67, 71:91, 78:98, 87:94}; // from reference board photo
const SNAKE_SNAKES={16:6, 46:25, 49:11, 62:19, 64:60, 74:53, 89:68, 92:88, 95:75, 99:80}; // from reference board photo
let selectedGameType='ludo';
let roomGameType='ludo';
function gameTypeLabel(gt){ return gt==='snakes'?'Snakes & Ladders':'Classic Ludo'; }
function updateGameChoiceUI(){
  $$('.game-choice').forEach(el=>el.classList.toggle('selected', el.dataset.gameType===selectedGameType));
}
function setSelectedGameType(gt){
  selectedGameType=(gt==='snakes')?'snakes':'ludo';
  updateGameChoiceUI();
}
const COLORS={
  red:{key:'red',label:'Red',offset:0,hex:'#ef4444',dark:'#991b1b',
    home:[[7,1],[7,2],[7,3],[7,4],[7,5]],
    base:[[2,2],[4,2],[2,4],[4,4]], center:[6.55,7.5]},
  green:{key:'green',label:'Green',offset:13,hex:'#22c55e',dark:'#14532d',
    home:[[1,7],[2,7],[3,7],[4,7],[5,7]],
    base:[[11,2],[13,2],[11,4],[13,4]], center:[7.5,6.55]},
  yellow:{key:'yellow',label:'Yellow',offset:26,hex:'#eab308',dark:'#854d0e',
    home:[[7,13],[7,12],[7,11],[7,10],[7,9]],
    base:[[11,11],[13,11],[11,13],[13,13]], center:[8.45,7.5]},
  blue:{key:'blue',label:'Blue',offset:39,hex:'#3b82f6',dark:'#1e3a8a',
    home:[[13,7],[12,7],[11,7],[10,7],[9,7]],
    base:[[2,11],[4,11],[2,13],[4,13]], center:[7.5,8.45]}
};
const ALL_COLORS=['red','yellow','green','blue'];
const COLOR_LABELS={red:'Red',yellow:'Yellow',green:'Green',blue:'Blue'};
const OPPOSITE_COLOR={red:'yellow',yellow:'red',green:'blue',blue:'green'};
let hostColor='red', guestColor=null, guestChosenColor=null;
let quickP1Color='red', quickP2Color='yellow';
function colorLabel(c){ return COLOR_LABELS[c]||c||'—'; }
function paintColorChoices(){
  const paint=(id,selected,taken)=>{
    const el=$(id); if(!el) return;
    el.classList.add('has-labels');
    el.textContent='';
    ALL_COLORS.forEach(c=>{
      const b=mkEl('button','color-swatch c-'+c+(c===selected?' selected':'')+(taken&&taken.includes(c)?' taken':''));
      b.type='button'; b.dataset.colorPick=c; b.dataset.colorGroup=id;
      b.title=COLOR_LABELS[c]; b.setAttribute('aria-label','Choose '+COLOR_LABELS[c]);
      b.appendChild(mkEl('span','cname',COLOR_LABELS[c].toUpperCase()));
      el.appendChild(b);
    });
  };
  paint('hostColorChoices',hostColor,(guestColor&&connApproved)?[guestColor]:null);
  paint('guestColorChoices',guestChosenColor,[hostColor]);
  paint('botColorChoices',quickP1Color,null);
  paint('localP1ColorChoices',quickP1Color,null);
  paint('localP2ColorChoices',quickP2Color,null);
}
function updateStartButton(){
  const sb=$('startOnlineGameBtn'); if(!sb||!isHost) return;
  if(handshakeReady&&connApproved&&guestColor){
    sb.disabled=false;
    sb.textContent=`🎲 Start — ${hostPlayerName} (${colorLabel(hostColor)}) vs ${guestPlayerName} (${colorLabel(guestColor)})`;
  } else if(handshakeReady&&connApproved){
    sb.disabled=true; sb.textContent='🎲 Waiting for friend’s colour…';
  }
}
function setHostColor(c){
  if(!ALL_COLORS.includes(c)) return;
  if(guestColor&&connApproved&&c===guestColor){ toast('That colour is already taken by your friend.','error'); return; }
  const changed=hostColor!==c;
  hostColor=c;
  if(changed&&guestColor&&connApproved){ guestColor=null; updateStartButton(); }
  paintColorChoices();
  if(changed&&isHost&&activeConn&&connApproved) sendMsg({t:'HOST_COLOR',color:c});
}
function setGuestChosenColor(c,send=true){
  if(!ALL_COLORS.includes(c)||c===hostColor) return;
  guestChosenColor=c;
  paintColorChoices();
  const hint=$('guestColorHint');
  if(hint) hint.textContent=`You chose ${colorLabel(c)} — waiting for the host to start.`;
  if(send&&connApproved) sendMsg({t:'COLOR_CHOICE',color:c});
}
function handleColorPick(group,color){
  if(group==='hostColorChoices') setHostColor(color);
  else if(group==='guestColorChoices'){ setGuestChosenColor(color,true); setGuestStatus(`🎨 You chose <strong>${colorLabel(color)}</strong> tokens. Waiting for ${esc(hostPlayerName||'the host')} to press Start…`); }
  else if(group==='botColorChoices'){ quickP1Color=color; paintColorChoices(); }
  else if(group==='localP1ColorChoices'){ if(color===quickP2Color) quickP2Color=quickP1Color; quickP1Color=color; paintColorChoices(); }
  else if(group==='localP2ColorChoices'){ if(color===quickP1Color) quickP1Color=quickP2Color; quickP2Color=color; paintColorChoices(); }
}
function absOf(playerIdx, progress){
  const off=COLORS[state.players[playerIdx].color].offset;
  return ((off+progress)%52+52)%52;
}
function buildBoardSVG(){
  const C=40; // px per cell, board 600x600
  let s='';
  const rect=(x,y,w,h,fill,extra='')=>`<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${fill}" ${extra}/>`;
  // Base quadrants
  s+=rect(0,0,240,240,COLORS.red.hex);
  s+=rect(360,0,240,240,COLORS.green.hex);
  s+=rect(360,360,240,240,COLORS.yellow.hex);
  s+=rect(0,360,240,240,COLORS.blue.hex);
  // Inner white base boxes
  const inner=(x,y,col)=>{
    let o=`<rect x="${x+42}" y="${y+42}" width="156" height="156" rx="22" fill="#fff" stroke="rgba(15,23,42,.18)" stroke-width="3"/>`;
    COLORS[col].base.forEach(([bx,by])=>{
      o+=`<circle cx="${bx*C}" cy="${by*C}" r="24" fill="#fff" stroke="${COLORS[col].hex}" stroke-width="5"/>`;
      o+=`<circle cx="${bx*C}" cy="${by*C}" r="7" fill="${COLORS[col].hex}" opacity=".35"/>`;
    });
    return o;
  };
  s+=inner(0,0,'red')+inner(360,0,'green')+inner(360,360,'yellow')+inner(0,360,'blue');
  // Track + home cells
  const startColor={0:'red',13:'green',26:'yellow',39:'blue'};
  const homeFill={};
  Object.values(COLORS).forEach(cfg=>cfg.home.forEach(([r,c])=>homeFill[r+','+c]=cfg.hex));
  for(let r=0;r<15;r++) for(let c=0;c<15;c++){
    const inBase=(r<6&&c<6)||(r<6&&c>8)||(r>8&&c<6)||(r>8&&c>8);
    const inCenter=(r>=6&&r<=8&&c>=6&&c<=8);
    if(inBase||inCenter) continue;
    const key=r+','+c;
    let fill='#ffffff';
    if(homeFill[key]) fill=homeFill[key];
    const absIdx=PATH.findIndex(([pr,pc])=>pr===r&&pc===c);
    if(absIdx>=0 && startColor[absIdx]) fill=COLORS[startColor[absIdx]].hex;
    s+=`<rect x="${c*C}" y="${r*C}" width="${C}" height="${C}" fill="${fill}" stroke="#cbd5e1" stroke-width="2"/>`;
    if(absIdx>=0 && SAFE_ABS.has(absIdx)){
      const isStart=!!startColor[absIdx];
      s+=`<text x="${c*C+20}" y="${r*C+28}" font-size="22" text-anchor="middle" fill="${isStart?'#ffffff':'#f59e0b'}">★</text>`;
    }
  }
  // Home-entry arrows
  const arrow=(points,fill)=>`<polygon points="${points}" fill="${fill}" opacity=".9"/>`;
  s+=arrow(`258,288 282,300 258,312`,'#ef4444');          // red entry (7,0) ->
  s+=arrow(`288,18 300,42 312,18`,'#22c55e');            // green entry (0,7) down (at top)
  s+=arrow(`342,288 318,300 342,312`,'#eab308');         // yellow entry (7,14) <-
  s+=arrow(`288,582 300,558 312,582`,'#3b82f6');         // blue entry (14,7) up
  // Center triangles
  s+=`<polygon points="240,240 360,240 300,300" fill="${COLORS.green.hex}" stroke="#fff" stroke-width="3"/>`;
  s+=`<polygon points="360,240 360,360 300,300" fill="${COLORS.yellow.hex}" stroke="#fff" stroke-width="3"/>`;
  s+=`<polygon points="360,360 240,360 300,300" fill="${COLORS.blue.hex}" stroke="#fff" stroke-width="3"/>`;
  s+=`<polygon points="240,360 240,240 300,300" fill="${COLORS.red.hex}" stroke="#fff" stroke-width="3"/>`;
  s+=`<text x="300" y="309" font-size="26" text-anchor="middle" fill="#ffffff">★</text>`;
  // Classic Ludo board: no snakes or ladders on this board.
  return `<svg viewBox="0 0 600 600" width="100%" height="100%" aria-label="Ludo board">${s}</svg>`;
}

/* ---------------- Snakes & Ladders board (separate classic 1-100 game) ---------------- */
function buildSnakesSVG(){
  const C=60;
  const center=pos=>{ const [x,y]=boardPosToXY(pos); return [x*C,y*C]; };
  const palette=['#fde68a','#f9a8d4','#93c5fd','#86efac','#fca5a5','#c4b5fd','#5eead4','#fdba74'];
  let s='';
  for(let topRow=0;topRow<10;topRow++){
    const rowB=9-topRow;
    for(let c=0;c<10;c++){
      const pos=rowB%2===0 ? rowB*10+c+1 : rowB*10+(9-c)+1;
      const fill=palette[(c+topRow*3)%palette.length];
      s+=`<rect x="${c*C}" y="${topRow*C}" width="${C}" height="${C}" fill="${fill}" stroke="rgba(15,23,42,.28)" stroke-width="2"/>`;
      if(pos===100){
        s+=`<text x="${c*C+30}" y="${topRow*C+40}" font-size="30" text-anchor="middle">🏠</text>`;
        s+=`<text x="${c*C+6}" y="${topRow*C+16}" font-size="12" font-weight="900" fill="rgba(15,23,42,.65)">100</text>`;
      } else {
        s+=`<text x="${c*C+6}" y="${topRow*C+16}" font-size="13" font-weight="800" fill="rgba(15,23,42,.62)">${pos}</text>`;
      }
    }
  }
  // Ladders
  Object.entries(SNAKE_LADDERS).forEach(([from,to])=>{
    const [x1,y1]=center(+from),[x2,y2]=center(+to);
    const dx=x2-x1,dy=y2-y1,len=Math.hypot(dx,dy)||1,px=-dy/len,py=dx/len,off=8;
    s+=`<line x1="${x1+px*off}" y1="${y1+py*off}" x2="${x2+px*off}" y2="${y2+py*off}" stroke="#92400e" stroke-width="5" stroke-linecap="round"/>`;
    s+=`<line x1="${x1-px*off}" y1="${y1-py*off}" x2="${x2-px*off}" y2="${y2-py*off}" stroke="#92400e" stroke-width="5" stroke-linecap="round"/>`;
    for(let d=15;d<len-4;d+=16){
      const t=d/len,cx=x1+dx*t,cy=y1+dy*t;
      s+=`<line x1="${cx+px*off}" y1="${cy+py*off}" x2="${cx-px*off}" y2="${cy-py*off}" stroke="#b45309" stroke-width="3.5" stroke-linecap="round"/>`;
    }
  });
  // Snakes
  const snakeCols=['#16a34a','#9333ea','#ea580c','#dc2626','#0891b2','#db2777','#65a30d','#2563eb','#ca8a04','#0d9488'];
  Object.entries(SNAKE_SNAKES).forEach(([head,tail],idx)=>{
    const [x1,y1]=center(+head),[x2,y2]=center(+tail);
    const dx=x2-x1,dy=y2-y1,len=Math.hypot(dx,dy)||1,px=-dy/len,py=dx/len;
    const col=snakeCols[idx%snakeCols.length];
    let d='',n=16;
    for(let i=0;i<=n;i++){
      const t=i/n,off=Math.sin(t*Math.PI*3)*15*(0.35+0.65*Math.sin(t*Math.PI));
      const x=x1+dx*t+px*off, y=y1+dy*t+py*off;
      d+=(i===0?'M':'L')+x.toFixed(1)+','+y.toFixed(1);
    }
    s+=`<path d="${d}" fill="none" stroke="${col}" stroke-width="10" stroke-linecap="round" stroke-linejoin="round" opacity="0.94"/>`;
    // head
    const dirx=dx/len,diry=dy/len;
    s+=`<circle cx="${x1}" cy="${y1}" r="12" fill="${col}" stroke="#fff" stroke-width="2.5"/>`;
    [-4,4].forEach(o=>{
      const ex=x1+px*o+dirx*3, ey=y1+py*o+diry*3;
      s+=`<circle cx="${ex}" cy="${ey}" r="3" fill="#fff"/><circle cx="${ex+dirx}" cy="${ey+diry}" r="1.4" fill="#111"/>`;
    });
    const tx1=x1-dirx*11,ty1=y1-diry*11,tx2=x1-dirx*21,ty2=y1-diry*21;
    s+=`<line x1="${tx1}" y1="${ty1}" x2="${tx2}" y2="${ty2}" stroke="#ef4444" stroke-width="2.5" stroke-linecap="round"/>`;
    s+=`<line x1="${tx2}" y1="${ty2}" x2="${tx2-dirx*5+px*4}" y2="${ty2-diry*5+py*4}" stroke="#ef4444" stroke-width="2" stroke-linecap="round"/>`;
    s+=`<line x1="${tx2}" y1="${ty2}" x2="${tx2-dirx*5-px*4}" y2="${ty2-diry*5-py*4}" stroke="#ef4444" stroke-width="2" stroke-linecap="round"/>`;
  });
  return `<svg viewBox="0 0 600 600" width="100%" height="100%" aria-label="Snakes and Ladders board">${s}</svg>`;
}

/* ---------------- Dare pool ---------------- */
function defaultDarePool(){ return []; } // khali library — players khud likhenge
let darePool=defaultDarePool();
const DARE_TAGS=['fun','truth','silly','fitness'];
function sanitizeDare(d){
  if(!d||typeof d!=='object') return null;
  const text=String(d.text||'').replace(/\s+/g,' ').trim().slice(0,220);
  if(!text) return null;
  const kind=d.kind==='truth'?'truth':'dare';
  let tag=DARE_TAGS.includes(d.tag)?d.tag:(kind==='truth'?'truth':'fun');
  let id=String(d.id||('u'+Date.now().toString(36)+Math.floor(Math.random()*9999))).slice(0,40);
  return {id,text,tag,kind};
}
function renderDareLists(){
  const build=el=>{
    if(!el) return;
    el.textContent='';
    darePool.forEach(d=>{
      const item=mkEl('div','dare-item');
      item.appendChild(mkEl('span','tag kind-'+(d.kind==='truth'?'truth':'dare'), d.kind==='truth'?'🤐 TRUTH':'🎯 DARE'));
      item.appendChild(mkEl('span','tag', String(d.tag||'fun')));
      item.appendChild(mkEl('span','txt', String(d.text||'')));
      const del=mkEl('button','delete-dare','✕'); del.type='button'; del.dataset.deleteDare=d.id; del.title='Delete challenge';
      item.appendChild(del);
      el.appendChild(item);
    });
  };
  build($('dareListLobby')); build($('dareListGame'));
  const cl=$('dareCountLobby'); if(cl) cl.textContent=darePool.length;
}
function addDareLocal(text,tag,kind){
  const d=sanitizeDare({text,tag,kind:kind||'dare',id:'u'+Date.now().toString(36)+Math.floor(Math.random()*99999)});
  if(!d) return null;
  if(darePool.length>=60){ toast('Challenge library is full (60 max).','error'); return null; }
  darePool.push(d); renderDareLists();
  if(gameMode==='online' && (connApproved || isHostActiveRoom())) sendMsg({t:'DARE_POOL_ADD', dare:d});
  return d;
}
function removeDareLocal(id){
  darePool=darePool.filter(d=>d.id!==id); renderDareLists();
  if(gameMode==='online' && (connApproved || isHostActiveRoom())) sendMsg({t:'DARE_POOL_REMOVE', id});
}
function resetDaresLocal(broadcast=true){
  darePool=defaultDarePool(); renderDareLists();
  if(broadcast && gameMode==='online' && (connApproved||isHostActiveRoom())) sendMsg({t:'DARE_POOL_RESET'});
}

/* ---------------- Game state ---------------- */
let state=null;
let gameMode='local'; // local | bot | online
let logs=[];
let chatMessages=[];
let chatUnread=0;
let activeTab='chatPanel';
let rolling=false;
let botTimer=null;
let laterTimers=[];
function later(fn,ms){ const id=setTimeout(fn,ms); laterTimers.push(id); return id; }
function clearAllTimers(){ laterTimers.forEach(clearTimeout); laterTimers=[]; if(botTimer)clearTimeout(botTimer); botTimer=null; }
// Log tab removed by user request — addLog is now a no-op kept for existing call sites.
function addLog(){}
function renderLogs(){}
function createInitialState(playersMeta, seedStr, gameNumber, gameType){
  return {
    gameNumber: gameNumber||1,
    gameType: gameType==='snakes'?'snakes':'ludo',
    seedStr: String(seedStr||randHex(16)),
    rngState: hash32(String(seedStr||'')+':game:'+(gameNumber||1)+':dice'),
    rngCalls:0,
    players: playersMeta.map((p,i)=>({
      idx:i, name:p.name, color:p.color, isBot:!!p.isBot,
      tokens: gameType==='snakes'?[0]:[-1,-1,-1,-1],
      stats:{captures:0,timesCaptured:0,homes:0,ladders:0,snakes:0,daresDone:0,daresSkipped:0}
    })),
    turn: ((gameNumber||1)-1)%2, // Game 1 host starts, Game 2 guest starts… fair alternation
    phase:'roll', // roll | move | animating | dare | wait-pass | finished
    dice:null, sixCount:0,
    pendingDare:null, nextTurnAfterDare:null, pendingWinnerAfterDare:null,
    winner:null, grandDare:null,
    dareCounter:0, dareHistory:[],
    paused:false, movingToken:null, moveSeq:0
  };
}
function nextDiceFromState(st){
  st.rngState=(st.rngState+0x6D2B79F5)>>>0;
  let t=st.rngState;
  t=Math.imul(t^(t>>>15), t|1);
  t^=t+Math.imul(t^(t>>>7), t|61);
  const v=((t^(t>>>14))>>>0)/4294967296;
  st.rngCalls++;
  return 1+Math.floor(v*6);
}
function fairFingerprint(){
  if(!state) return '—';
  const h=hash32(state.seedStr+':fingerprint').toString(16).toUpperCase().padStart(8,'0');
  return '#'+h.slice(0,4)+'-'+h.slice(4,8);
}
function getMovableTokens(p, dice){
  if(!state||dice==null||state.gameType==='snakes') return [];
  const pl=state.players[p]; const out=[];
  pl.tokens.forEach((prog,idx)=>{
    let dest;
    if(prog===-1){ if(dice!==6) return; dest=0; }
    else if(prog===56){ return; }
    else{ dest=prog+dice; if(dest>56) return; }
    if(dest>=0 && dest<=50){
      const abs=absOf(p,dest);
      if(!SAFE_ABS.has(abs)){
        const opp=state.players[1-p];
        const cnt=opp.tokens.filter(tp=>tp>=0&&tp<=50&&absOf(1-p,tp)===abs).length;
        if(cnt>=2) return; // block — cannot land
      }
    }
    out.push(idx);
  });
  return out;
}
function simulateLanding(p, tokenIdx, dice){
  const pl=state.players[p]; const prog=pl.tokens[tokenIdx];
  let dest = prog===-1 ? 0 : prog+dice;
  let ladder=false, snake=false, capture=false, captureToken=-1;
  let fin=dest;
  if(dest>=0&&dest<=50){
    let abs=absOf(p,dest);
    if(!SAFE_ABS.has(abs)){
      const opp=state.players[1-p];
      const found=[];
      opp.tokens.forEach((tp,oi)=>{ if(tp>=0&&tp<=50&&absOf(1-p,tp)===abs) found.push(oi); });
      if(found.length===1){ capture=true; captureToken=found[0]; }
    }
  }
  return {from:prog,dest,fin,ladder,snake,capture,captureToken,home:fin===56};
}
function canActAs(p){
  if(!state||state.paused) return false;
  if(gameMode==='local') return true;
  if(gameMode==='bot') return true; // internal actor check; UI buttons separately gated
  return myPlayerIdx===p;
}
function humanCanControl(p){
  if(!state) return false;
  if(gameMode==='local') return true;
  if(gameMode==='bot') return p===0 && !state.players[0].isBot;
  return myPlayerIdx===p;
}

/* ---------------- Rendering ---------------- */
function boardPosToXY(pos){
  if(pos<=0) return [0.45,9.55];
  const rowB=Math.floor((pos-1)/10); const idx=(pos-1)%10;
  const col=rowB%2===0?idx:9-idx;
  return [col+0.5,(9-rowB)+0.5];
}
function tokenCoord(p, tokenIdx){
  const pl=state.players[p]; const prog=pl.tokens[tokenIdx]; const cfg=COLORS[pl.color];
  if(state.gameType==='snakes'){ if(slideOverride&&slideOverride.p===p) return {x:slideOverride.x,y:slideOverride.y,key:'slide-'+p,cat:'main'}; const [x,y]=boardPosToXY(prog); return {x,y,key:'spos-'+prog,cat:prog===0?'start':'main'}; }
  if(prog===-1){ const [x,y]=cfg.base[tokenIdx]; return {x,y,key:pl.color+'-base-'+tokenIdx,cat:'base'}; }
  if(prog>=0&&prog<=50){ const abs=absOf(p,prog); const [r,c]=PATH[abs]; return {x:c+0.5,y:r+0.5,key:'abs-'+abs,cat:'main'}; }
  if(prog>=51&&prog<=55){ const [r,c]=cfg.home[prog-51]; return {x:c+0.5,y:r+0.5,key:pl.color+'-home-'+prog,cat:'home'}; }
  // finished
  const [cx,cy]=cfg.center;
  const offs=[[-0.17,-0.17],[0.17,-0.17],[-0.17,0.17],[0.17,0.17]];
  const [ox,oy]=offs[tokenIdx]||[0,0];
  return {x:cx+ox,y:cy+oy,key:pl.color+'-done-'+tokenIdx,cat:'done'};
}
function renderTokens(){
  const layer=$('tokensLayer'); if(!layer||!state) return;
  const movable=(state.phase==='move') ? getMovableTokens(state.turn,state.dice) : [];
  const boardSize=state.gameType==='snakes'?10:15;
  const myTurnControl=humanCanControl(state.turn);
  // group overlapping main/home tokens
  const groups={};
  state.players.forEach((pl,p)=>pl.tokens.forEach((_,ti)=>{
    const co=tokenCoord(p,ti); (groups[co.key]=groups[co.key]||[]).push({p,ti,co});
  }));
  layer.textContent='';
  state.players.forEach((pl,p)=>{
    pl.tokens.forEach((prog,ti)=>{
      const co=tokenCoord(p,ti);
      const g=groups[co.key]||[]; const gi=g.findIndex(x=>x.p===p&&x.ti===ti);
      let ox=0,oy=0,sizeCls='';
      if(g.length===2){ ox=(gi===0?-0.21:0.21); sizeCls='small'; }
      else if(g.length===3){ ox=(gi===0?-0.21:gi===1?0.21:0); oy=(gi===2?0.2:-0.13); sizeCls='small'; }
      else if(g.length>=4){ ox=(gi%2===0?-0.19:0.19); oy=(gi<2?-0.19:0.19); sizeCls='tiny'; }
      if(co.cat==='done') sizeCls='finished';
      const isMovable = movable.includes(ti) && state.turn===p && myTurnControl && state.phase==='move';
      const isMoving = state.movingToken && state.movingToken.p===p && state.movingToken.t===ti;
      const left=((co.x+ox)/boardSize*100).toFixed(3), top=((co.y+oy)/boardSize*100).toFixed(3);
      const z=isMoving?80:isMovable?70:(co.cat==='main'?30+ti:20);
      const tok=mkEl('div','token '+pl.color+' '+sizeCls+(isMovable?' movable':'')+(isMoving?' moving':''));
      tok.dataset.tokenPlayer=String(p); tok.dataset.tokenIdx=String(ti);
      tok.style.left=left+'%'; tok.style.top=top+'%'; tok.style.zIndex=String(z);
      tok.title=pl.name+' token '+(ti+1);
      tok.appendChild(mkEl('span','pawn','♟'));
      layer.appendChild(tok);
    });
  });
}
function fillPlayerBanner(el,p){
  const pl=state.players[p]; const cfg=COLORS[pl.color];
  const homeCount=pl.tokens.filter(t=>t===56).length;
  const metaHome=state.gameType==='snakes'?(pl.tokens[0]||0)+'/100':(homeCount+'/4 HOME');
  const active=state.turn===p && state.winner==null;
  el.textContent='';
  el.appendChild(mkEl('div','avatar '+pl.color, (pl.name||'?').trim().charAt(0).toUpperCase()||'?'));
  const mid=mkEl('div');
  const pname=mkEl('div','pname', pl.name+' ');
  pname.style.color = cfg.hex==='#eab308' ? '#fde047' : '#fff';
  const sub=mkEl('span','', '• '+cfg.label+(pl.isBot?' • BOT':'')+(((gameMode==='online'&&myPlayerIdx===p)||(gameMode==='bot'&&p===0))?' • YOU':''));
  sub.style.color='var(--muted)'; sub.style.fontWeight='700'; sub.style.fontSize='12px';
  pname.appendChild(sub); mid.appendChild(pname);
  mid.appendChild(mkEl('div','pmeta', metaHome+'  •  '+(state.gameType==='snakes' ? ('🪜 '+pl.stats.ladders+' ladders • 🐍 '+pl.stats.snakes+' bites') : ('⚔️ '+pl.stats.captures+' captures'))));
  el.appendChild(mid);
  el.appendChild(mkEl('div','turn-pill'+(active?' on':''), state.winner!=null?'Finished':active?'● PLAYING':'Waiting'));
}
function renderPlayers(){
  if(!state) return;
  const bottomIdx = gameMode==='local' ? 0 : (myPlayerIdx||0);
  const topIdx = 1-bottomIdx;
  const tb=$('topPlayerBar'), bb=$('bottomPlayerBar');
  if(tb){ fillPlayerBanner(tb,topIdx); tb.classList.toggle('active', state.turn===topIdx&&state.winner==null); }
  if(bb){ fillPlayerBanner(bb,bottomIdx); bb.classList.toggle('active', state.turn===bottomIdx&&state.winner==null); }
  const sc=$('scoreCards');
  if(sc){
    sc.textContent='';
    state.players.forEach((pl,p)=>{
      const home=pl.tokens.filter(t=>t===56).length;
      const out=pl.tokens.filter(t=>t>=51&&t<56).length;
      const isSnk=state.gameType==='snakes'; const posN=pl.tokens[0]||0;
      const homeText=isSnk?(posN+'/100'):(home+'/4 HOME');
      const line2=isSnk?('🪜 '+pl.stats.ladders+' ladders • 🐍 '+pl.stats.snakes+' bites'):('⚔️ '+pl.stats.captures+' captures • Cut '+pl.stats.timesCaptured+'×');
      const card=mkEl('div','score-card'+(state.turn===p&&state.winner==null?' active':''));
      const sname=mkEl('div','sname'); sname.appendChild(mkEl('span','dot '+pl.color)); sname.appendChild(document.createTextNode(pl.name));
      card.appendChild(sname);
      const sstats=mkEl('div','sstats');
      sstats.appendChild(document.createTextNode('🏠 '));
      const strong=mkEl('strong','',homeText); strong.style.color='#fff'; sstats.appendChild(strong);
      sstats.appendChild(document.createTextNode((isSnk?'':' • Lane: '+out)+'\n'+line2+'\n🎯 Done '+pl.stats.daresDone+' • Skip '+pl.stats.daresSkipped));
      card.appendChild(sstats);
      const prog=mkEl('div','progress'); const bar=mkEl('div'); bar.style.width=(isSnk?posN:home*25)+'%'; prog.appendChild(bar);
      card.appendChild(prog);
      sc.appendChild(card);
    });
  }
}
const PIPS={1:[4],2:[0,8],3:[0,4,8],4:[0,2,6,8],5:[0,2,4,6,8],6:[0,2,3,5,6,8]};
const DICE_FACE_ROT={1:[0,0],2:[0,90],3:[0,-90],4:[90,0],5:[-90,0],6:[0,180]};
let diceRotX=0, diceRotY=0;
function buildDiceCube(){
  const cube=$('diceEl'); if(!cube||cube.dataset.built) return;
  cube.dataset.built='1';
  cube.innerHTML=[1,2,3,4,5,6].map(v=>{
    const on=new Set(PIPS[v]);
    let pips=''; for(let i=0;i<9;i++) pips+=`<span class="pip ${on.has(i)?'on':''}"></span>`;
    return `<div class="dice-face f${v}">${pips}</div>`;
  }).join('');
}
function setDiceFace(v){
  const el=$('diceEl'); if(!el) return;
  buildDiceCube();
  const [rx,ry]=DICE_FACE_ROT[v]||[0,0];
  diceRotX=rx; diceRotY=ry;
  el.classList.add('no-transition');
  el.style.transform=`rotateX(${rx}deg) rotateY(${ry}deg)`;
  el.setAttribute('aria-label','Dice showing '+(v||''));
  void el.offsetWidth;
  el.classList.remove('no-transition');
}
async function animateDice(finalVal, duration=700){
  const el=$('diceEl'); if(!el) return;
  buildDiceCube();
  const scene=$('diceScene');
  const [tx,ty]=DICE_FACE_ROT[finalVal]||[0,0];
  const baseX=Math.floor(diceRotX/360)*360;
  const baseY=Math.floor(diceRotY/360)*360;
  diceRotX=baseX+720+tx;
  diceRotY=baseY+720+ty;
  el.style.transition=`transform ${Math.max(420,duration)}ms cubic-bezier(.18,.84,.26,1.08)`;
  if(scene) scene.classList.add('rolling');
  el.style.transform=`rotateX(${diceRotX}deg) rotateY(${diceRotY}deg)`;
  el.setAttribute('aria-label','Dice showing '+finalVal);
  await delay(Math.max(420,duration));
  if(scene) scene.classList.remove('rolling');
}
function applyDiceColor(color){
  const el=$('diceEl'); if(el) el.dataset.color=color||'classic';
  const sel=$('diceColorSelect'); if(sel) sel.value=color||'classic';
  try{ localStorage.setItem('pwfDiceColor', color||'classic'); }catch(e){}
}
function renderTurn(){
  if(!state) return;
  const title=$('turnTitle'), hint=$('gameHint'), btn=$('rollBtn');
  const cur=state.players[state.turn];
  const opp=state.players[1-state.turn];
  let heading='', sub='', btnText='🎲 ROLL DICE', btnDisabled=true;
  if(state.winner!=null){
    heading='🏆 '+state.players[state.winner].name+' wins!';
    sub='Game finished. Start a rematch from the trophy popup, or leave to the lobby.';
    btnText='🏆 GAME OVER';
  } else if(state.paused){
    heading='⏸️ Paused';
    sub='Waiting for the host to resume the game.';
    btnText='⏸ PAUSED';
  } else if(state.phase==='dare'&&state.pendingDare){
    const pd=state.pendingDare;
    heading='🎯 Dare Time!';
    sub=`${state.players[pd.victim].name} must complete the dare. ${state.players[pd.by].name} will confirm it.`;
    btnText='🎯 DARE PENDING';
  } else if(state.phase==='animating'){
    heading='♟ Moving…';
    sub=cur.name+'’s token is on the move —'+(state.movingToken?` token ${state.movingToken.t+1}`:'')+'.';
    btnText='♟ MOVING…';
  } else if(state.phase==='wait-pass'){
    heading='⏳ '+cur.name+'’s turn';
    sub='No move possible — passing the turn…';
    btnText='⏳ PASSING…';
  } else if(state.phase==='move'){
    const mine=humanCanControl(state.turn);
    const mvCount=getMovableTokens(state.turn,state.dice).length;
    if(state.gameType==='snakes'){
      heading='♟ Auto move…';
      sub=`${cur.name} rolled ${state.dice} — token will move automatically on the Snakes & Ladders board.`;
    } else if(mvCount===1){
      heading='♟ Auto move…';
      sub=`${cur.name} rolled ${state.dice} — only one token can go, so it moves automatically.`;
    } else {
      heading=mine?'👆 Tap a glowing token':cur.name+' is moving';
      sub=`${cur.name} rolled ${state.dice}. Tap a pulsing token to move it ${state.dice} step${state.dice>1?'s':''}.`;
    }
    btnText='🎲 ROLLED '+state.dice;
    btnDisabled=true;
  } else { // roll phase
    const mine=humanCanControl(state.turn);
    if(gameMode==='bot'&&state.turn===1){
      heading='🤖 Bot’s turn'; sub='Bot is thinking of a roll…'; btnText='🤖 BOT TURN';
    } else if(gameMode==='online'&&!mine){
      heading='⏳ '+cur.name+'’s turn'; sub='Waiting for '+opp.name+' to roll. Chat with them meanwhile! 💬'; btnText='⏳ OPPONENT TURN';
    } else {
      heading=(gameMode==='local'?cur.name+'’s turn (tap Roll!)':mine?'🎲 Your turn — roll!':'⏳ '+cur.name+'’s turn');
      sub= state.gameType==='snakes' ? 'Tap ROLL DICE — your token moves automatically. Exact roll needed to reach 100! 🪜🐍' : (state.sixCount>0 ? `You rolled a 6 last time (${state.sixCount} in a row — three 6s cancels the turn!)` : 'Tap ROLL DICE. A 6 lets you bring a new token out.');
      btnText= gameMode==='local' ? '🎲 ROLL DICE' : '🎲 ROLL DICE';
      btnDisabled=!mine||rolling;
    }
  }
  if(title) title.textContent=heading;
  if(hint) hint.textContent=sub;
  if(btn){ btn.textContent=btnText; btn.disabled=btnDisabled; }
  const ds=$('diceScene'); if(ds){ ds.classList.toggle('roll-ready',!btnDisabled); ds.title=btnDisabled?'Dice':'Click the dice to roll! 🎲'; }
  const pb=$('pausedBanner');
  if(pb){ pb.classList.toggle('hidden', !state.paused); const rb=$('resumeGameBtn'); if(rb) rb.classList.toggle('hidden', !(state.paused&&canTogglePause())); const pbt=$('pausedBannerText'); if(pbt) pbt.textContent=gameMode==='online'?'Game is paused by the host.':'Game is paused.'; }
  const fp=$('pauseGameBtn'); if(fp) fp.textContent=state.paused?'▶ Resume':'⏸ Pause';
  const ap=$('adminPauseBtn'); if(ap) ap.textContent=state.paused?'▶ Resume Game':'⏸ Pause Game';
  const ub=$('undoBtn');
  if(ub){ const canU=canUndoNow(); ub.disabled=!canU; ub.textContent=canU?'↩️ Undo Last Roll (both OK)':'↩️ Undo Last Roll'; }
}
function canTogglePause(){
  if(!state) return false;
  if(gameMode==='online') return isHost;
  return true;
}
function renderScoreboardOnly(){ renderPlayers(); }
function renderDareHistory(){
  const el=$('dareHistoryList'); if(!el||!state) return;
  el.textContent='';
  if(!state.dareHistory.length){ el.appendChild(mkEl('div','log-item','No challenges completed yet. Capture a token, reach HOME, hit a snake or climb a ladder to trigger the first Truth or Dare!')); return; }
  state.dareHistory.slice().reverse().forEach(h=>{
    const item=mkEl('div','log-item dare');
    item.appendChild(mkEl('strong','',String(h.resultLabel||'')));
    item.appendChild(document.createTextNode(' '+(h.kind==='truth'?'🤐 Truth':'🎯 Dare')+' — '+h.victimName+': “'+h.text+'” ('+h.reasonLabel+')'));
    el.appendChild(item);
  });
}
let dareModalDismissedId=null, lastSeenDareId=null;
function renderDare(){
  const modal=$('dareModal');
  if(!state||!state.pendingDare){
    if(modal) modal.classList.remove('open');
    const b=$('dareBanner'); if(b) b.classList.add('hidden');
    const arb=$('adminResolveDareBtn'); if(arb) arb.classList.add('hidden');
    return;
  }
  const pd=state.pendingDare;
  if(lastSeenDareId!==pd.id){ lastSeenDareId=pd.id; dareModalDismissedId=null; }
  const victim=state.players[pd.victim], by=state.players[pd.by];
  const isTruth=pd.kind==='truth';
  const cfgText={capture:['⚔️ CAPTURE','⚔️',victim.name+'’s token was captured by '+by.name+'!'],home:['🏠 HOME','🏠',by.name+' got a token HOME — so '+victim.name+' faces the challenge!'],'final-home':['🏆 FINAL HOME','🏆',by.name+' brought the LAST token home! '+victim.name+', one grand challenge for you!'],snake:['🐍 SNAKE BITE','🐍',victim.name+' landed on a snake head!'],ladder:['🪜 LADDER CLIMB','🪜',by.name+' climbed a ladder — so '+victim.name+' faces the challenge!'],final:['🏆 REACHED 100','🏆',by.name+' reached 100! '+victim.name+', one grand challenge for you!']};
  const [tier,icon]=cfgText[pd.reason]||cfgText.capture;
  if($('dareTierText')) $('dareTierText').textContent=(isTruth?'🤐 TRUTH':'🎯 DARE')+' • '+tier;
  if($('dareIcon')) $('dareIcon').textContent=isTruth?'🤐':icon;
  if($('dareTitle')) $('dareTitle').textContent = isTruth ? 'Truth Time!' : (pd.reason==='capture' ? 'Token Cut! Dare Time!' : pd.reason==='snake' ? 'Snake Bite! 🐍' : pd.reason==='ladder' ? 'Ladder Climb! 🪜' : pd.reason==='final' ? '🏠 Reached 100!' : 'HOME! Dare Time!');
  if($('dareReason')) $('dareReason').textContent = (cfgText[pd.reason]||cfgText.capture)[2]+' '+victim.name+(isTruth?' must answer honestly:':' must complete this dare:');
  const needsText=!pd.text;
  const amChallenger = gameMode==='local' ? true : gameMode==='bot' ? pd.by===0 : myPlayerIdx===pd.by;
  // In bot games the human always writes the Truth/Dare in the popup (no app-made defaults).
  const humanWrites = amChallenger || gameMode==='bot';
  const customRow=$('customChallengeRow');
  if(customRow) customRow.classList.toggle('hidden', !(needsText&&humanWrites));
  if($('dareTextEl')) $('dareTextEl').textContent = needsText ? (humanWrites ? ('✍️ Write a Truth or Dare for '+victim.name+' — there are no ready-made challenges!') : (by.name+' is writing your challenge…')) : ('“'+pd.text+'”');
  const victimIsLocalHuman = gameMode==='local' ? true : gameMode==='bot' ? pd.victim===0 : myPlayerIdx===pd.victim;
  const challengerIsLocalHuman = gameMode==='local' ? true : gameMode==='bot' ? pd.victim===1 : myPlayerIdx===pd.by;
  const doneBtn=$('dareDoneBtn'), skipBtn=$('dareSkipBtn'), confBtn=$('dareConfirmBtn'), rejBtn=$('dareRejectBtn'), admBtn=$('dareAdminBtn');
  const st=$('dareStatusText');
  const adminCan = gameMode==='online' ? isHost : true;
  if(pd.status==='pending'){
    if(needsText){
      if(st) st.textContent=humanWrites?('✍️ Write your Truth/Dare, then tap “Set Challenge”.'):('⏳ '+by.name+' is writing your Truth/Dare…');
    } else if(st) st.textContent=isTruth?('🤐 '+victim.name+', answer honestly (in chat or aloud), then tap “I Answered”.'):('🎯 '+victim.name+', complete the challenge above, then tap “I Completed”.');
    if(doneBtn) doneBtn.classList.toggle('hidden', !victimIsLocalHuman||needsText);
    if(skipBtn) skipBtn.classList.toggle('hidden', !victimIsLocalHuman||needsText);
    if(confBtn) confBtn.classList.add('hidden');
    if(rejBtn) rejBtn.classList.add('hidden');
    if(!needsText&&gameMode==='bot'&&pd.victim===1&&st) st.textContent=isTruth?'🤖 Bot is answering… watch the chat! 👀':'🤖 Bot is doing the challenge… watch the chat! 👀';
  } else {
    if(st) st.textContent='✅ '+victim.name+' says DONE! '+by.name+', confirm it — or make them do it again!';
    if(doneBtn) doneBtn.classList.add('hidden');
    if(skipBtn) skipBtn.classList.add('hidden');
    if(confBtn) confBtn.classList.toggle('hidden', !challengerIsLocalHuman);
    if(rejBtn) rejBtn.classList.toggle('hidden', !challengerIsLocalHuman);
  }
  if(doneBtn) doneBtn.textContent=isTruth?'🤐 I Answered Honestly':'✅ I Completed the Dare';
  if(skipBtn) skipBtn.textContent=isTruth?'😅 Skip Truth':'😅 Skip Dare';
  if(admBtn) admBtn.classList.toggle('hidden', !adminCan);
  const arb=$('adminResolveDareBtn'); if(arb) arb.classList.toggle('hidden', !adminCan);
  const banner=$('dareBanner');
  if(banner){
    if(dareModalDismissedId===pd.id){
      banner.classList.remove('hidden');
      $('dareBannerText').textContent=`${isTruth?'🤐 Truth':'🎯 Dare'} pending for ${victim.name}: “${pd.text}”`;
    } else banner.classList.add('hidden');
  }
  if(modal) modal.classList.toggle('open', dareModalDismissedId!==pd.id);
}
function renderAdmin(){
  if(!state) return;
  const isAdm = gameMode==='online' ? isHost : true;
  const only=$('adminOnlyPanel'), locked=$('adminLockedPanel');
  if(only) only.classList.toggle('hidden', !isAdm);
  if(locked) locked.classList.toggle('hidden', isAdm);
  const roomTxt = gameMode==='online' ? `Mode: Online private (end-to-end encrypted) • Players: ${state.players[0].name} vs ${state.players[1].name}` : `Mode: ${gameMode==='bot'?'Vs Bot':'Pass & Play'} • ${state.players[0].name} vs ${state.players[1].name}`;
  const ri=$('adminRoomInfo'); if(ri){ ri.textContent=roomTxt; ri.style.whiteSpace='pre-line'; }
  const fair=`Fair Dice ID: ${fairFingerprint()}\nOnline rolls use a fresh commit–reveal for every single roll — neither player can know or rig the result in advance. Game #${state.gameNumber}, rolls so far: ${state.rngCalls}.`;
  const ai=$('adminFairInfo'); if(ai){ ai.textContent=fair; ai.style.whiteSpace='pre-line'; }
  const gi=$('guestFairInfo'); if(gi){ gi.textContent='⚖️ Fair Dice ID: '+fairFingerprint()+' — every roll is committed and revealed fairly by both phones.'; gi.style.whiteSpace='pre-line'; }
  const fc=$('fairChipText'); if(fc) fc.textContent='Fair Dice ID: '+fairFingerprint();
}
const DEFAULT_TITLE=document.title;
let lastChatPopIndex=-1;
let chatTitleTimer=null;
function stopChatTitleFlash(){
  if(chatTitleTimer){ clearInterval(chatTitleTimer); chatTitleTimer=null; }
  document.title=DEFAULT_TITLE;
}
function flashChatTitle(){
  if(chatTitleTimer) return;
  if(activeTab==='chatPanel'&&!document.hidden) return;
  let flip=false;
  chatTitleTimer=setInterval(()=>{
    if(activeTab==='chatPanel'&&!document.hidden){ stopChatTitleFlash(); return; }
    flip=!flip;
    document.title=flip?('💬 ('+Math.max(1,chatUnread)+') New message!'):DEFAULT_TITLE;
  },900);
}
function renderChat(){
  const el=$('chatMessages'); if(!el) return;
  el.textContent='';
  chatMessages.forEach((m,i)=>{
    if(m.kind==='system'){ el.appendChild(mkEl('div','msg system',String(m.text||''))); return; }
    const d=mkEl('div','msg '+(m.mine?'mine':'other')+(i===lastChatPopIndex?' pop':''));
    d.appendChild(mkEl('div','from', String(m.from||'')+' • '+String(m.time||'')));
    d.appendChild(document.createTextNode(String(m.text||'')));
    el.appendChild(d);
  });
  el.parentElement.scrollTop=el.parentElement.scrollHeight;
  const badge=$('chatBadge');
  if(badge){ badge.classList.toggle('hidden', chatUnread===0); badge.textContent=chatUnread; }
  const chatTab=badge?badge.closest('.tab-btn'):null;
  if(chatTab) chatTab.classList.toggle('attention', chatUnread>0);
}
function appendChat(msg){
  chatMessages.push(msg);
  if(chatMessages.length>250) chatMessages=chatMessages.slice(-250);
  const isChat=msg.kind==='chat';
  if(isChat) lastChatPopIndex=chatMessages.length-1;
  if(isChat){
    playSound('pop'); // soft pop so the other player notices a new message
    if(!msg.mine&&activeTab!=='chatPanel'){ chatUnread++; flashChatTitle(); }
  }
  renderChat();
}
function renderWin(){
  const modal=$('winModal');
  if(!state||state.winner==null){ if(modal) modal.classList.remove('open'); return; }
  const w=state.players[state.winner], l=state.players[1-state.winner];
  if($('winnerTitle')) $('winnerTitle').textContent='🏆 '+w.name+' Wins!';
  if($('winnerSub')) $('winnerSub').textContent=state.gameType==='snakes'?`${w.name} reached 100 on the Snakes & Ladders board! ${l.name}, you played well — but a champion’s game ends with a Grand Truth or Dare!`:`${w.name} brought all 4 tokens HOME. ${l.name}, you played well — but a champion’s game ends with a Grand Truth or Dare!`;
  const ws=$('winStats');
  if(ws){
    ws.textContent='';
    state.players.forEach(pl=>{
      const stats = state.gameType==='snakes'
        ? [[pl.stats.ladders+' 🪜', pl.name+' ladders'],[pl.stats.snakes+' 🐍', pl.name+' snake bites'],[pl.stats.daresDone+' 🎯', pl.name+' challenges done']]
        : [[pl.stats.captures+' ⚔️', pl.name+' captures'],[pl.stats.daresDone+' 🎯', pl.name+' challenges done']];
      stats.forEach(([v,l])=>{ const d=mkEl('div','win-stat'); d.appendChild(mkEl('b','',String(v))); d.appendChild(mkEl('span','',String(l))); ws.appendChild(d); });
    });
  }
  if($('grandDareText')) $('grandDareText').textContent=state.grandDare?((state.grandDare.kind==='truth'?'🤐 ':'🎯 ')+'“'+state.grandDare.text+'”'):'—';
  const rb=$('rematchBtn');
  if(rb){ rb.disabled=rematchMe; rb.textContent= rematchMe ? '✓ You’re Ready — Waiting…' : '🔄 Rematch (Both Ready)'; }
  const rs=$('rematchStatus');
  if(rs) rs.textContent = gameMode==='online' ? (rematchMe&&rematchPeer?'Starting rematch…':rematchMe?'You are ready! Waiting for your opponent to tap Rematch.':rematchPeer?'Your opponent is ready! Tap Rematch to start.':'Both players tap Rematch below. The starting player alternates each game — fair!') : 'Tap Rematch to play again instantly.';
  if(modal) modal.classList.add('open');
}
function renderGameTypeUI(){
  if(!state) return;
  const snk=state.gameType==='snakes';
  const lh=$('boardSvgHolder'), sh=$('snakesBoardHolder'), ll=$('ludoLegend'), sl=$('snakesLegend');
  if(lh) lh.classList.toggle('hidden',snk);
  if(sh) sh.classList.toggle('hidden',!snk);
  if(ll) ll.classList.toggle('hidden',snk);
  if(sl) sl.classList.toggle('hidden',!snk);
}
function renderAll(){
  if(!state) return;
  renderGameTypeUI();
  renderTokens(); renderPlayers(); renderTurn(); renderDare(); renderDareHistory(); renderAdmin(); renderWin();
}

/* ---------------- Core turn flow ---------------- */
function logRoll(p,dice){
  const pl=state.players[p];
  addLog(`<strong>${esc(pl.name)}</strong> rolled a <strong>${dice}</strong>${dice===6?' 🎲✨':''}`);
}
function endTurn(fromPlayer){
  if(!state||state.winner!=null||state.pendingDare) return;
  state.dice=null; state.sixCount=0;
  state.turn=1-fromPlayer; state.phase='roll';
  addLog(`<strong>${esc(state.players[state.turn].name)}</strong>’s turn.`);
  renderAll(); scheduleBot();
}
function applyRollResult(p, dice){
  if(!state) return;
  state.dice=dice;
  logRoll(p,dice);
  if(dice===6) state.sixCount++; else state.sixCount=0;
  playSound('roll');
  if(state.gameType==='snakes'){
    state.sixCount=0;
    const dest=state.players[p].tokens[0]+dice;
    if(dest>100){
      addLog(`<strong>${esc(state.players[p].name)}</strong> needs exactly ${100-state.players[p].tokens[0]} to reach 100 — token stays.`,'dare');
      state.phase='wait-pass';
      renderAll();
      later(()=>{ if(state&&state.phase==='wait-pass'&&state.turn===p) endTurn(p); },1150);
    } else {
      state.phase='move';
      renderAll();
      if(humanCanControl(p)) later(()=>{ if(state&&state.phase==='move'&&state.turn===p&&state.dice===dice) doSnakesMove(p); },720);
      else if(gameMode==='bot'&&p===1) scheduleBot();
    }
    return;
  }
  if(state.sixCount>=3){
    addLog(`<strong>${esc(state.players[p].name)}</strong> rolled three 6s in a row! Turn cancelled. 😬`,'capture');
    toast(`🎲 Three 6s! ${esc(state.players[p].name)}’s turn is skipped.`,'error');
    state.phase='wait-pass';
    renderAll();
    later(()=>{ if(state&&state.phase==='wait-pass'&&state.turn===p&&!state.paused) endTurn(p); else if(state&&state.paused&&state.phase==='wait-pass'&&state.turn===p) later(()=>{ if(state&&state.phase==='wait-pass'&&state.turn===p) endTurn(p); },800); },1150);
    return;
  }
  const movable=getMovableTokens(p,dice);
  if(movable.length===0){
    if(dice===6){
      addLog(`<strong>${esc(state.players[p].name)}</strong> rolled 6 but no token can move — roll again!`,'home');
      state.dice=null; state.phase='roll';
      renderAll(); scheduleBot();
    } else {
      addLog(`<strong>${esc(state.players[p].name)}</strong> has no movable token. Turn passes.`,'capture');
      state.phase='wait-pass';
      renderAll();
      later(()=>{ if(state&&state.phase==='wait-pass'&&state.turn===p) endTurn(p); },1150);
    }
    return;
  }
  state.phase='move';
  renderAll();
  if(movable.length===1 && humanCanControl(p)){
    const autoToken=movable[0]; const rolledDice=dice;
    later(()=>{ if(state&&state.phase==='move'&&state.turn===p&&state.dice===rolledDice) doMove(p,autoToken); },760);
  } else if(gameMode==='bot'&&p===1) scheduleBot();
}
async function doRoll(p){
  if(!state||rolling||state.phase!=='roll'||state.paused||state.winner!=null) return;
  if(state.turn!==p) return;
  if(gameMode==='online'&&myPlayerIdx!==p) return;
  captureUndoSnapshot();
  if(gameMode==='online'){
    if(!handshakeReady||!sessionSendKey){ toast('Secure connection is not ready yet.','error'); return; }
    const seq=state.rngCalls;
    const hist=rollHistory[seq];
    const rRollerB64=(hist&&hist.player===p&&hist.value!=null)?hist.rRoller:bytesToB64(crypto.getRandomValues(new Uint8Array(32)));
    const commit=await commitForRoll(seq,p,b64ToBytes(rRollerB64));
    pendingDiceProto={seq:seq,player:p,role:'roller',rOwn:rRollerB64,commit:commit,done:false};
    rolling=true; renderTurn();
    await sendMsg({t:'DICE_COMMIT',seq:seq,player:p,commit:commit});
    diceWatchdog(seq);
    return;
  }
  rolling=true; renderTurn();
  const dice=nextDiceFromState(state);
  await animateDice(dice, gameMode==='bot'&&p===1?480:680);
  rolling=false;
  applyRollResult(p,dice);
}
async function animateProgressSteps(p,t,from,to,perStep=185){
  const pl=state.players[p];
  if(from===-1&&to===0){ pl.tokens[t]=0; renderTokens(); playSound('pop'); await delay(360); return; }
  const dir=to>from?1:-1;
  for(let s=from+dir; dir>0? s<=to : s>=to; s+=dir){
    pl.tokens[t]=s; renderTokens(); playSound('step');
    await delay(perStep);
  }
}
function pickDareObject(victim,by,reason){
  const pool=darePool;
  if(!pool.length){
    const empty={id:`dare-${state.gameNumber}-${state.dareCounter}-${reason}-${victim}`,victim,by,reason,text:'',tag:'fun',kind:'dare',status:'pending'};
    state.dareCounter++;
    return empty;
  }
  const idx=hash32(state.seedStr+':dare:'+state.gameNumber+':'+state.dareCounter+':'+reason+':'+victim)%pool.length;
  const d=pool[idx];
  const obj={
    id:`dare-${state.gameNumber}-${state.dareCounter}-${reason}-${victim}`,
    victim, by, reason, text:d.text, tag:d.tag, kind:d.kind||'dare', status:'pending'
  };
  state.dareCounter++;
  return obj;
}
function createGrandDare(winner,fallbackText){
  if(!darePool.length) return {text:fallbackText||'Ask the winner for one final challenge in the chat!',tag:'fun',kind:'dare',victim:1-winner,by:winner};
  const pool=darePool;
  const idx=hash32(state.seedStr+':grand:'+state.gameNumber+':'+winner)%pool.length;
  return {text:pool[idx].text, tag:pool[idx].tag, kind:pool[idx].kind||'dare', victim:1-winner, by:winner};
}
async function performMove(p,t){
  if(!state||state.phase!=='move') return;
  const dice=state.dice;
  const pl=state.players[p]; const oppIdx=1-p; const opp=state.players[oppIdx];
  const movable=getMovableTokens(p,dice);
  if(!movable.includes(t)) return;
  state.phase='animating';
  state.movingToken={p,t};
  state.moveSeq++;
  renderAll();
  const from=pl.tokens[t];
  const intended = from===-1?0:from+dice;
  await animateProgressSteps(p,t,from,intended,185);
  let finalProgress=pl.tokens[t];
  const wasSix=(dice===6);
  let extraTurn=wasSix;
  let extraReason=wasSix?'a 6':'';
  let trigger=null;

  // Classic Ludo: no snakes/ladders on this track.

  // Capture check after final landing
  let captured=false;
  if(finalProgress>=0&&finalProgress<=50){
    const abs=absOf(p,finalProgress);
    if(!SAFE_ABS.has(abs)){
      const oppHere=[];
      opp.tokens.forEach((tp,oi)=>{ if(tp>=0&&tp<=50&&absOf(oppIdx,tp)===abs) oppHere.push(oi); });
      if(oppHere.length===1){
        captured=true;
        const oi=oppHere[0];
        opp.tokens[oi]=-1;
        pl.stats.captures++; opp.stats.timesCaptured++;
        extraTurn=true; extraReason=extraReason?extraReason+' and a capture':'a capture';
        playSound('capture');
        addLog(`⚔️ <strong>${esc(pl.name)}</strong> CAPTURED ${esc(opp.name)}’s token! It goes back to base.`,'capture');
        toast(`⚔️ Capture! ${esc(opp.name)}’s token goes home to base.`,'error');
        trigger=pickDareObject(oppIdx,p,'capture');
      } else if(oppHere.length>=2){
        addLog(`🧱 ${esc(opp.name)}’s block holds firm — no capture on a safe block.`,'home');
      }
    }
  }

  // HOME check
  let homeNow=false;
  if(finalProgress===56){
    homeNow=true;
    pl.stats.homes++;
    extraTurn=true; extraReason=extraReason?extraReason+' and HOME':'HOME';
    playSound('home');
    launchConfetti(70);
    addLog(`🏠 <strong>${esc(pl.name)}</strong> brought a token HOME! (${pl.stats.homes}/4)`,'home');
    toast(`🏠 HOME! ${esc(pl.name)} scored — ${esc(opp.name)} gets a dare!`,'success');
    const isFinal=pl.tokens.every(x=>x===56);
    trigger=pickDareObject(oppIdx,p,isFinal?'final-home':'home');
    if(isFinal) state.pendingWinnerAfterDare=p;
  }

  state.movingToken=null;
  state.dice=null;
  if(trigger){
    state.pendingDare=trigger;
    state.phase='dare';
    state.nextTurnAfterDare = extraTurn ? p : oppIdx;
    playSound('dare');
    addLog(`🎯 <strong>DARE</strong> for ${esc(state.players[trigger.victim].name)} (${trigger.reason==='capture'?'token captured':trigger.reason==='final-home'?'FINAL home':'token home'}).`,'dare');
    toast(`${trigger.kind==='truth'?'🤐 Truth Time!':'🎯 Dare Time!'} ${esc(state.players[trigger.victim].name)} must ${trigger.kind==='truth'?'answer honestly':'complete it'}: “${esc(trigger.text)}”`);
    lastSeenDareId=null; // force fresh modal on both sides
    renderAll();
    scheduleBotDare();
    return;
  }
  completeTurnAfterMove(p,extraTurn,extraReason);
}
function completeTurnAfterMove(p,extraTurn,extraReason){
  if(!state) return;
  if(extraTurn){
    state.turn=p; state.phase='roll';
    if(extraReason) addLog(`<strong>${esc(state.players[p].name)}</strong> gets an extra turn for ${esc(extraReason)}.`,'home');
    renderAll(); scheduleBot();
  } else {
    endTurn(p);
  }
}
async function doMove(p,t){
  if(!state||state.gameType!=='ludo'||state.phase!=='move'||state.turn!==p) return;
  if(gameMode==='online'&&myPlayerIdx!==p) return;
  if(gameMode==='online') sendMsg({t:'MOVE',player:p,token:t});
  await performMove(p,t);
}

/* ---------------- Snakes & Ladders move engine ---------------- */
let slideOverride=null;
async function slideSnakesToken(p,fromCell,toCell,kind){
  const pl=state.players[p];
  const [x0,y0]=boardPosToXY(fromCell); const [x1,y1]=boardPosToXY(toCell);
  const dx=x1-x0, dy=y1-y0; const dist=Math.hypot(dx,dy)||1;
  // perpendicular offset so the token follows a gentle arc (snake body / ladder lean)
  const px=-dy/dist, py=dx/dist; const amp=kind==='snake'?dist*0.16:dist*0.05;
  const cx=(x0+x1)/2+px*amp, cy=(y0+y1)/2+py*amp;
  const duration=kind==='snake'?980:820; const frames=26; const stepMs=Math.round(duration/frames);
  await delay(280); // pause on the landing cell so the player sees where they landed
  pl.tokens[0]=fromCell; renderTokens();
  for(let i=1;i<=frames;i++){
    const t=i/frames; const u=1-t;
    const x=u*u*x0+2*u*t*cx+t*t*x1, y=u*u*y0+2*u*t*cy+t*t*y1;
    slideOverride={p,x,y}; renderTokens();
    if(i%5===0) playSound('step');
    await delay(stepMs);
  }
  slideOverride=null; pl.tokens[0]=toCell; renderTokens();
}
async function animateSnakesSteps(p,from,to,perStep=320){
  const pl=state.players[p];
  const dir=to>from?1:-1;
  for(let v=from+dir; dir>0? v<=to : v>=to; v+=dir){
    pl.tokens[0]=v; renderTokens(); playSound('step');
    await delay(perStep);
  }
}
async function performSnakesMove(p){
  if(!state||state.gameType!=='snakes'||state.phase!=='move') return;
  const dice=state.dice;
  const pl=state.players[p]; const oppIdx=1-p;
  state.phase='animating';
  state.movingToken={p,t:0};
  state.moveSeq++;
  renderAll();
  const from=pl.tokens[0];
  await animateSnakesSteps(p,from,from+dice,320);
  let finalPos=pl.tokens[0];
  let trigger=null;
  if(finalPos===100){
    playSound('home'); launchConfetti(80);
    addLog(`🏠 <strong>${esc(pl.name)}</strong> reached 100!`,'home');
    toast(`🏠 ${esc(pl.name)} reached 100!`,'success');
    trigger=pickDareObject(oppIdx,p,'final');
    state.pendingWinnerAfterDare=p;
  } else if(SNAKE_SNAKES[finalPos]!==undefined){
    const tail=SNAKE_SNAKES[finalPos];
    pl.stats.snakes++;
    playSound('snake');
    addLog(`🐍 <strong>${esc(pl.name)}</strong> landed on a snake head at ${finalPos} and slides to ${tail}!`,'capture');
    toast(`🐍 Snake bite! ${esc(pl.name)} slides down to ${tail}.`,'error');
    await slideSnakesToken(p,finalPos,tail,'snake');
    finalPos=pl.tokens[0];
    trigger=pickDareObject(p,oppIdx,'snake');
  } else if(SNAKE_LADDERS[finalPos]!==undefined){
    const top=SNAKE_LADDERS[finalPos];
    pl.stats.ladders++;
    playSound('ladder');
    addLog(`🪜 <strong>${esc(pl.name)}</strong> climbed a ladder from ${finalPos} to ${top}!`,'home');
    toast(`🪜 Ladder! ${esc(pl.name)} climbs to ${top}.`,'success');
    await slideSnakesToken(p,finalPos,top,'ladder');
    finalPos=pl.tokens[0];
    if(top===100){
      launchConfetti(80);
      trigger=pickDareObject(oppIdx,p,'final');
      state.pendingWinnerAfterDare=p;
    } else {
      trigger=pickDareObject(oppIdx,p,'ladder');
    }
  }
  state.movingToken=null;
  state.dice=null;
  if(trigger){
    state.pendingDare=trigger;
    state.phase='dare';
    state.nextTurnAfterDare=oppIdx;
    playSound('dare');
    const reasonLabel=trigger.reason==='snake'?'snake bite':trigger.reason==='ladder'?'ladder climb':'reached 100';
    addLog(`🎭 <strong>Truth/Dare</strong> for ${esc(state.players[trigger.victim].name)} (${reasonLabel}).`,'dare');
    toast(`🎭 Truth/Dare for ${esc(state.players[trigger.victim].name)} (${reasonLabel})!`);
    lastSeenDareId=null;
    renderAll();
    scheduleBotDare();
    return;
  }
  endTurn(p);
}
function doSnakesMove(p){
  if(!state||state.gameType!=='snakes'||state.phase!=='move'||state.turn!==p||state.paused) return;
  if(gameMode==='online'&&myPlayerIdx!==p) return;
  if(gameMode==='online') sendMsg({t:'MOVE_SNAKES',player:p});
  return performSnakesMove(p);
}

/* ---------------- Dare resolution ---------------- */
function recordDareResult(resultLabel){
  const pd=state.pendingDare; if(!pd) return;
  const victim=state.players[pd.victim];
  if(resultLabel==='completed') victim.stats.daresDone++;
  if(resultLabel==='skipped') victim.stats.daresSkipped++;
  const reasonLabel=pd.reason==='capture'?'Token captured':pd.reason==='final-home'?'Final HOME':'Token HOME';
  state.dareHistory.push({text:pd.text,kind:pd.kind||'dare',victimName:victim.name,result:resultLabel,resultLabel:resultLabel==='completed'?'✅ Completed':resultLabel==='skipped'?'😅 Skipped':'⚖️ Admin resolved',reasonLabel});
}
function resolveAfterDare(){
  const pd=state.pendingDare; if(!pd||!state) return;
  const mover=pd.by; const next=state.nextTurnAfterDare!=null?state.nextTurnAfterDare:(1-state.turn);
  state.pendingDare=null;
  if(state.pendingWinnerAfterDare!=null){
    const w=state.pendingWinnerAfterDare;
    state.pendingWinnerAfterDare=null;
    state.winner=w; state.grandDare=createGrandDare(w,pd.text); state.phase='finished';
    state.dice=null;
    playSound('win'); launchConfetti(130);
    addLog(`🏆 <strong>${esc(state.players[w].name)}</strong> WINS the game! ${esc(state.players[1-w].name)} faces the Grand Dare.`,'home');
    toast(`🏆 ${esc(state.players[w].name)} wins the game!`);
    rematchMe=false; rematchPeer=false;
    renderAll();
    return;
  }
  state.turn=next;
  if(next!==mover) state.sixCount=0;
  state.phase='roll'; state.dice=null;
  addLog(`🎲 Dare resolved. <strong>${esc(state.players[next].name)}</strong>’s turn${next===mover?' (extra turn)':''}.`,'dare');
  renderAll(); scheduleBot();
}
function applyDareClaim(){
  if(!state||!state.pendingDare||state.pendingDare.status==='claimed') return;
  state.pendingDare.status='claimed';
  playSound('click');
  addLog(`✅ <strong>${esc(state.players[state.pendingDare.victim].name)}</strong> claims it is DONE. ${esc(state.players[state.pendingDare.by].name)} to confirm.`,'dare');
  renderDare(); renderTurn();
  if(gameMode==='bot'&&state.pendingDare&&state.pendingDare.victim===0&&state.pendingDare.status==='claimed'){
    later(()=>{ if(state&&state.pendingDare&&state.pendingDare.status==='claimed'){ appendChat({kind:'chat',from:'🤖 Bot Buddy',text:'Hmm… I’ll accept it. Done is done! 😄',mine:false,time:nowTime()}); applyDareConfirm(true); } },1400);
  }
}
function applyDareConfirm(confirmed){
  if(!state||!state.pendingDare||state.pendingDare.status!=='claimed') return;
  if(!confirmed){
    state.pendingDare.status='pending';
    playSound('capture');
    addLog(`👎 <strong>${esc(state.players[state.pendingDare.by].name)}</strong> is not convinced — ${esc(state.players[state.pendingDare.victim].name)} must do it again!`,'dare');
    toast('👎 Not done! Do the dare again — opponent wasn’t convinced.','error');
    renderDare(); renderTurn();
    if(gameMode==='bot'&&state.pendingDare&&state.pendingDare.victim===1) scheduleBotDare(true);
    return;
  }
  recordDareResult('completed');
  addLog(`🎯 Dare confirmed complete. Well played!`,'dare');
  toast('✅ Dare confirmed complete!');
  resolveAfterDare();
}
function applyDareSkip(){
  if(!state||!state.pendingDare) return;
  recordDareResult('skipped');
  addLog(`😅 <strong>${esc(state.players[state.pendingDare.victim].name)}</strong> skipped the dare. Shame counter +1!`,'dare');
  toast('😅 Dare skipped. The shame is real.');
  resolveAfterDare();
}
function applyDareAdminResolve(){
  if(!state||!state.pendingDare) return;
  recordDareResult('admin');
  addLog(`⚖️ Admin resolved the pending dare.`,'dare');
  toast('⚖️ Admin resolved the dare.');
  resolveAfterDare();
}
const BOT_FALLBACK_CHALLENGES=[
 {kind:'dare',text:'Do 10 jumping jacks right now — no cheating!'},
 {kind:'dare',text:'Dance for 20 seconds with no music. Full energy!'},
 {kind:'truth',text:'What is your favourite song right now?'},
 {kind:'truth',text:'What is one thing you want to learn this month?'},
 {kind:'dare',text:'Speak like a news anchor for the next 30 seconds.'},
 {kind:'truth',text:'If you could visit any city tomorrow, where would you go?'}
];
function applyChallengeText(text,kind){
  if(!state||!state.pendingDare||state.pendingDare.text) return false;
  const clean=String(text||'').replace(/\s+/g,' ').trim().slice(0,220);
  if(!clean) return false;
  state.pendingDare.text=clean;
  state.pendingDare.kind=kind==='truth'?'truth':'dare';
  addLog(`✍️ ${state.players[state.pendingDare.by].name} set ${state.pendingDare.kind==='truth'?'a Truth':'a Dare'} for ${state.players[state.pendingDare.victim].name}.`,'dare');
  lastSeenDareId=null;
  playSound('pop');
  renderDare(); renderTurn();
  if(gameMode==='bot'&&state.pendingDare&&state.pendingDare.victim===1) scheduleBotDare();
  return true;
}
function setChallengeClicked(){
  if(!state||!state.pendingDare||state.pendingDare.text) return;
  const inp=$('customChallengeInput'); const sel=$('customChallengeKind');
  const text=inp?inp.value:''; const kind=sel?sel.value:'dare';
  if(!String(text).trim()){ toast('Write the challenge first — Truth or Dare! ✍️','error'); if(inp) inp.focus(); return; }
  if(gameMode==='online') sendMsg({t:'CHALLENGE_TEXT',text:String(text).trim().slice(0,220),kind});
  applyChallengeText(text,kind);
}
function scheduleBotDare(again=false){
  if(gameMode!=='bot'||!state||!state.pendingDare) return;
  const pd=state.pendingDare;
  if(!pd.text&&pd.by===1){
    // Bot caught the human: popup asks the human to write their own Truth/Dare.
    // The app never invents a challenge itself — no ready-made defaults.
    const dareId=pd.id;
    later(()=>{
      if(!state||!state.pendingDare||state.pendingDare.id!==dareId||state.pendingDare.text) return;
      appendChat({kind:'chat',from:'🤖 Bot Buddy',text:'Got you! 😈 No ready-made challenges here — write your own Truth/Dare in the popup! ✍️',mine:false,playerIdx:1,time:nowTime()});
      renderDare();
    },700);
    return;
  }
  if(pd.victim!==1) return;
  // Bot is the victim: wait until the human has actually written the challenge text,
  // only then claim it. Never claim an empty challenge.
  const dareId=pd.id; let tries=0;
  const attempt=()=>{
    if(!state||!state.pendingDare||state.pendingDare.id!==dareId||state.pendingDare.status!=='pending') return;
    if(!String(state.pendingDare.text||'').trim()){
      if(++tries<90) later(attempt,700); // ~63s patience while the human types
      return;
    }
    appendChat({kind:'chat',from:'🤖 Bot Buddy',text:again?'Fine fine… doing it AGAIN properly this time! 😤':'Okay okay, challenge accepted! Here goes… 🎯',mine:false,time:nowTime()});
    applyDareClaim();
  };
  later(attempt, again?1200:1600);
}
function dareDoneClicked(){
  if(!state||!state.pendingDare||state.dice==='') return;
  const pd=state.pendingDare;
  if(gameMode==='online'&&myPlayerIdx!==pd.victim) return;
  if(gameMode==='bot'&&pd.victim!==0) return;
  if(gameMode==='online') sendMsg({t:'DARE_CLAIM'});
  applyDareClaim();
}
function dareSkipClicked(){
  if(!state||!state.pendingDare) return;
  const pd=state.pendingDare;
  if(gameMode==='online'&&myPlayerIdx!==pd.victim) return;
  if(gameMode==='bot'&&pd.victim!==0) return;
  if(gameMode==='online') sendMsg({t:'DARE_SKIP'});
  applyDareSkip();
}
function dareConfirmClicked(confirmed){
  if(!state||!state.pendingDare) return;
  const pd=state.pendingDare;
  if(gameMode==='online'&&myPlayerIdx!==pd.by) return;
  if(gameMode==='bot'&&pd.victim!==1) return; // bot auto-confirms human
  if(gameMode==='online') sendMsg({t:'DARE_CONFIRM',confirmed:!!confirmed});
  applyDareConfirm(confirmed);
}
function dareAdminClicked(){
  if(!state||!state.pendingDare) return;
  if(gameMode==='online'&&!isHost) return;
  if(gameMode==='online') sendMsg({t:'DARE_ADMIN_RESOLVE'});
  applyDareAdminResolve();
}

/* ---------------- Undo (both players must agree) ---------------- */
let undoSnapshot=null, undoSnapshotMeta=null, undoRequestPending=null;
function resetUndo(){
  undoSnapshot=null; undoSnapshotMeta=null; undoRequestPending=null;
  const m=$('undoModal'); if(m) m.classList.remove('open');
}
function captureUndoSnapshot(){
  if(!state) return;
  try{
    undoSnapshot=JSON.parse(JSON.stringify(state));
    undoSnapshotMeta={player:state.turn,rngCalls:state.rngCalls,gameNumber:state.gameNumber};
  }catch(e){ undoSnapshot=null; undoSnapshotMeta=null; }
}
function canUndoNow(){
  return !!(state&&undoSnapshot&&undoSnapshotMeta&&undoSnapshotMeta.gameNumber===state.gameNumber&&state.winner==null&&!state.pendingDare&&!state.paused&&!rolling&&state.phase!=='animating'&&state.phase!=='dare');
}
function validUndoSnapshot(snap){
  if(!snap||!state) return false;
  if(snap.gameNumber!==state.gameNumber||snap.gameType!==state.gameType) return false;
  if(!Array.isArray(snap.players)||snap.players.length!==2) return false;
  if(snap.turn!==0&&snap.turn!==1) return false;
  if(!['roll','move','wait-pass'].includes(snap.phase)) return false;
  if(!Number.isInteger(snap.rngCalls)||snap.rngCalls<0||snap.rngCalls>state.rngCalls) return false;
  const isSnk=snap.gameType==='snakes';
  return snap.players.every((pl,i)=>{
    if(!pl||pl.name!==state.players[i].name||pl.color!==state.players[i].color) return false;
    if(!Array.isArray(pl.tokens)||pl.tokens.length!==(isSnk?1:4)) return false;
    if(!pl.tokens.every(t=>Number.isInteger(t)&&(isSnk?(t>=0&&t<=100):(t>=-1&&t<=56)))) return false;
    if(!pl.stats||typeof pl.stats!=='object') return false;
    return ['captures','timesCaptured','homes','ladders','snakes','daresDone','daresSkipped'].every(k=>Number.isFinite(pl.stats[k])&&pl.stats[k]>=0&&pl.stats[k]<=100000);
  });
}
function applyUndoSnapshot(snap){
  if(!validUndoSnapshot(snap)) return false;
  state=JSON.parse(JSON.stringify(snap));
  state.movingToken=null;
  resetUndo();
  setDiceFace(6);
  addLog('↩️ Last roll undone by mutual agreement — back to just before that roll.','dare');
  toast('↩️ Move undone by mutual agreement.');
  renderAll();
  if(gameMode==='bot') scheduleBot();
  return true;
}
function showUndoModal(byIdx){
  if(!state) return;
  const desc=$('undoDesc');
  if(desc) desc.textContent=state.players[byIdx].name+' wants to undo the last roll. Tokens and score go back one step. This only happens if both players agree.';
  const m=$('undoModal'); if(m) m.classList.add('open');
  playSound('dare');
}
function hideUndoModal(){ const m=$('undoModal'); if(m) m.classList.remove('open'); }
function requestUndo(){
  if(!canUndoNow()){ toast('Nothing to undo right now.','error'); return; }
  if(botTimer){ clearTimeout(botTimer); botTimer=null; }
  const myIdx = gameMode==='online' ? myPlayerIdx : gameMode==='bot' ? 0 : state.turn;
  undoRequestPending={by:myIdx};
  playSound('click');
  if(gameMode==='online'){
    sendMsg({t:'UNDO_REQUEST',by:myIdx});
    toast('↩️ Undo request sent — waiting for '+esc(state.players[1-myIdx].name)+' to agree.');
  } else if(gameMode==='bot'){
    appendChat({kind:'chat',from:'🤖 Bot Buddy',text:'Undo? Okay okay — accepted, take it back. 😄',mine:false,playerIdx:1,time:nowTime()});
    later(()=>acceptUndoRequest(),900);
  } else {
    showUndoModal(myIdx);
  }
  renderTurn();
}
function acceptUndoRequest(){
  if(!undoRequestPending||!undoSnapshot) return;
  let snap=null;
  try{ snap=JSON.parse(JSON.stringify(undoSnapshot)); }catch(e){ return; }
  hideUndoModal();
  if(gameMode==='online') sendMsg({t:'UNDO_RESTORE',snapshot:snap});
  applyUndoSnapshot(snap);
}
function rejectUndoRequest(){
  if(!undoRequestPending) { hideUndoModal(); return; }
  hideUndoModal();
  undoRequestPending=null;
  if(gameMode==='online') sendMsg({t:'UNDO_REJECTED'});
  addLog('↩️ Undo request declined — game continues.','dare');
  toast('Undo declined. Game continues.');
  renderTurn();
}

/* ---------------- Bot ---------------- */
function botChooseToken(p,dice){
  const movable=getMovableTokens(p,dice);
  if(!movable.length) return -1;
  let best=movable[0], bestScore=-1e9;
  movable.forEach(ti=>{
    const sim=simulateLanding(p,ti,dice);
    let score=Math.random()*4;
    if(sim.home) score+=120;
    if(sim.capture) score+=90;
    if(sim.ladder) score+=55;
    if(sim.snake) score-=80;
    if(sim.from===-1) score+=35;
    if(sim.fin>=51&&sim.fin<56) score+=45;
    score+=sim.fin*0.6;
    // danger: opponent within 1-6 behind on main track
    if(sim.fin>=0&&sim.fin<=50){
      const abs=absOf(p,sim.fin);
      if(SAFE_ABS.has(abs)) score+=18;
      state.players[1-p].tokens.forEach(tp=>{
        if(tp>=0&&tp<=50){
          const dist=((abs-absOf(1-p,tp))%52+52)%52;
          if(dist>=1&&dist<=6) score-=22;
        }
      });
    }
    if(score>bestScore){ bestScore=score; best=ti; }
  });
  return best;
}
function scheduleBot(){
  if(botTimer){ clearTimeout(botTimer); botTimer=null; }
  if(gameMode!=='bot'||!state||state.paused||state.winner!=null||state.pendingDare) return;
  if(state.turn!==1||state.players[1].isBot!==true) return;
  if(state.phase==='roll'){
    botTimer=setTimeout(()=>{ if(state&&state.turn===1&&state.phase==='roll'&&!state.paused) doRoll(1); },850);
  } else if(state.phase==='move'){
    botTimer=setTimeout(()=>{
      if(!state||state.turn!==1||state.phase!=='move'||state.paused) return;
      if(state.gameType==='snakes'){ doSnakesMove(1); return; }
      const t=botChooseToken(1,state.dice);
      if(t>=0) doMove(1,t);
    },920);
  }
}
const BOT_CHAT=[
 'Nice move! 😎','Hmm… my turn, watch this.','That dare face was priceless. 😂','Rolling… 🤞','I smell a capture coming. ⚔️','Home sweet home soon… 🏠','You are lucky that was a safe square!','Snake? What snake? 🐍😅'
];
function nowTime(){ return new Date().toLocaleTimeString([], {hour:'2-digit',minute:'2-digit'}); }

/* ---------------- Chat ---------------- */
function currentChatSender(){
  if(gameMode==='online'&&state) return {idx:myPlayerIdx,name:state.players[myPlayerIdx].name,mine:true};
  if(gameMode==='bot'&&state) return {idx:0,name:state.players[0].name,mine:true};
  if(state) return {idx:state.turn,name:state.players[state.turn].name,mine:true};
  return {idx:0,name:'You',mine:true};
}
function sendChatText(text){
  const clean=String(text||'').trim().slice(0,500);
  if(!clean) return;
  const sender=currentChatSender();
  appendChat({kind:'chat',from:sender.name,text:clean,mine:true,playerIdx:sender.idx,time:nowTime()});
  if(gameMode==='online') sendMsg({t:'CHAT',text:clean,playerIdx:sender.idx,name:sender.name});
  if(gameMode==='bot'){
    later(()=>{
      const reply=BOT_CHAT[Math.floor(Math.random()*BOT_CHAT.length)];
      appendChat({kind:'chat',from:'🤖 Bot Buddy',text:reply,mine:false,playerIdx:1,time:nowTime()});
    },900+Math.random()*700);
  }
}

/* ---------------- Pause / admin actions ---------------- */
function setPaused(v, announce=true){
  if(!state) return;
  state.paused=!!v;
  if(announce) addLog(v?`⏸️ Game <strong>paused</strong> by ${gameMode==='online'?(isHost?'the host':'your opponent'):'a player'}.`:'▶️ Game <strong>resumed</strong>.','dare');
  renderAll();
  if(!v) scheduleBot();
}
function togglePauseLocal(){
  if(!state) return;
  if(gameMode==='online'){
    if(!isHost){ toast('Only the host can pause/resume in online games.','error'); return; }
    const nv=!state.paused;
    sendMsg({t:'PAUSE',paused:nv});
    setPaused(nv);
  } else setPaused(!state.paused);
}
function forcePassTurn(){
  if(!state||state.winner!=null||state.pendingDare||state.phase==='animating') return;
  const cur=state.turn;
  addLog(`⏭️ <strong>Admin force-passed</strong> ${esc(state.players[cur].name)}’s turn.`,'dare');
  endTurn(cur);
}

/* ---------------- Secure online layer (E2E encrypted private rooms) ----------------
   Invite link: /#r=<128-bit room id>&k=<256-bit secret>. The fragment is never sent to
   any server. The PeerJS peer-id is SHA-256('pwf1-peer|' + r + k) — signalling only
   ever sees that hash, never the secret itself.
   Handshake: ML-KEM-768 (x2 encapsulations) + X25519 hybrid key exchange, ML-DSA-65
   identity signatures, and an HMAC proof of the link secret bound to the transcript.
   Session keys come from HKDF over both shared secrets || link secret || transcript.
   After the handshake every message is AES-256-GCM encrypted (separate key per
   direction, counter nonce that is never reused, strict sequence check so replays
   are rejected). Any crypto failure closes the connection — never plaintext fallback.
   Fair dice: fresh commit-reveal for EVERY roll (see DICE_COMMIT/DICE_VALUE/DICE_REVEAL).
*/
let peer=null, conn=null, pendingConn=null, activeConn=null;
let isHost=false, myPlayerIdx=null;
let roomCode=null; // legacy variable, no longer used for joining
let hostPlayerName='', guestPlayerName='';
let handshakeReady=false, connApproved=false;
let pendingGuestInfo=null;
let intentionalLeave=false;
let joinRejectedAt=0;
let roomLocked=false;
const PEER_CFG={debug:0, config:{iceServers:[{urls:'stun:stun.l.google.com:19302'}]}};
const MAX_RAW_CHARS=70000;
// Link secrets (memory only, from URL fragment)
let linkRoomIdBytes=null, linkSecretBytes=null;
// Handshake / session crypto (memory only, wiped on disconnect)
let idKeys=null, xKeys=null, kemKeys=null;
let hsPeer=null, hsTranscript1='', hsTranscript2='';
let hsMyNonceB64='';
let hsKem1Host=null;
let sessionSendKey=null, sessionRecvKey=null, sendSalt=null, recvSalt=null;
let sendCounter=0, recvCounter=-1;
let safetyCodeStr='', dareSeedHex='';
let hsFailedAttempts=0, lastHsFailAt=0;
let rateTokens=30, rateLastRefill=Date.now();
// Fair-dice commit-reveal state
let rollHistory={}; // seq -> {rRoller, rOther, value, player} (kept across Undo so a re-roll is identical)
let pendingDiceProto=null; // {seq, player, role, rOwn, commit, rOther, done}
const TE=new TextEncoder(), TD=new TextDecoder('utf-8',{fatal:true});
const SAFETY_EMOJI=['🦊','🐼','🦁','🐸','🦄','🐙','🦋','🐢','🦉','🐳','🦜','🦔','🐺','🦓','🦒','🐘','🦏','🐊','🦈','🐬','🦅','🦆','🦢','🦩','🍎','🍌','🍇','🍓','🍑','🍍','🥝','🍒','🚗','✈️','🚀','⛵','🚲','🎸','⚽','🏀','🎲','🎯','🔥','⭐','🌙','☀️','🌈','❄️','⚡','💎','🍀','🌸','🌊','🏔️','🎈','🍩','🍕','☕','🎧','📚','🔑','💡','🎁'];
function bytesToB64(u8){
  let s=''; for(let i=0;i<u8.length;i++) s+=String.fromCharCode(u8[i]);
  return btoa(s).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
}
function b64ToBytes(str,maxLen=6000){
  if(typeof str!=='string'||str.length>maxLen||!/^[A-Za-z0-9_-]*$/.test(str)) throw new Error('bad base64url');
  const b64=str.replace(/-/g,'+').replace(/_/g,'/'); const pad=b64.length%4;
  const bin=atob(pad?b64+'='.repeat(4-pad):b64);
  const out=new Uint8Array(bin.length); for(let i=0;i<bin.length;i++) out[i]=bin.charCodeAt(i);
  return out;
}
function concatBytes(...parts){
  let len=0; parts.forEach(x=>len+=x.length);
  const out=new Uint8Array(len); let off=0;
  parts.forEach(x=>{ out.set(x,off); off+=x.length; });
  return out;
}
function bytesEqual(a,b){
  if(!a||!b||a.length!==b.length) return false;
  let d=0; for(let i=0;i<a.length;i++) d|=a[i]^b[i];
  return d===0;
}
function anyNonZero(u8){ for(let i=0;i<u8.length;i++) if(u8[i]!==0) return true; return false; }
async function sha256Bytes(data){ return new Uint8Array(await crypto.subtle.digest('SHA-256',data)); }
async function hmacBytes(keyBytes,data){
  const k=await crypto.subtle.importKey('raw',keyBytes,{name:'HMAC',hash:'SHA-256'},false,['sign']);
  return new Uint8Array(await crypto.subtle.sign('HMAC',k,data));
}
async function hkdfBytes(ikm,salt,info,len=32){
  const key=await crypto.subtle.importKey('raw',ikm,{name:'HKDF'},false,['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({name:'HKDF',hash:'SHA-256',salt,info},key,len*8));
}
async function aesKey(raw){ return crypto.subtle.importKey('raw',raw,{name:'AES-GCM'},false,['encrypt','decrypt']); }
function genLinkSecrets(){
  linkRoomIdBytes=crypto.getRandomValues(new Uint8Array(16));
  linkSecretBytes=crypto.getRandomValues(new Uint8Array(32));
}
function hasLinkSecret(){ return !!(linkRoomIdBytes&&linkSecretBytes); }
function parseInviteText(text){
  try{
    const t=String(text||''); const hi=t.indexOf('#'); if(hi<0) return false;
    const params=new URLSearchParams(t.slice(hi+1));
    const r=params.get('r'), k=params.get('k'); if(!r||!k) return false;
    const rb=b64ToBytes(r), kb=b64ToBytes(k);
    if(rb.length!==16||kb.length!==32) return false;
    linkRoomIdBytes=rb; linkSecretBytes=kb; return true;
  }catch(e){ return false; }
}
async function peerIdFromLink(){
  const h=await sha256Bytes(concatBytes(TE.encode('pwf1-peer|'),linkRoomIdBytes,linkSecretBytes));
  return 'pwf1-'+Array.from(h).map(x=>x.toString(16).padStart(2,'0')).join('');
}
function inviteLink(){
  if(!hasLinkSecret()) return location.href.split('#')[0];
  return location.origin+location.pathname+'#r='+bytesToB64(linkRoomIdBytes)+'&k='+bytesToB64(linkSecretBytes);
}
function genHandshakeKeys(){
  wipeCryptoKeysOnly();
  idKeys=window.NoblePQ.ml_dsa65.keygen();
  xKeys=window.NobleCurves.x25519.keygen();
  kemKeys=window.NoblePQ.ml_kem768.keygen();
}
function wipeCryptoKeysOnly(){
  try{ if(idKeys&&idKeys.secretKey) idKeys.secretKey.fill(0); }catch(e){}
  try{ if(xKeys&&xKeys.secretKey) xKeys.secretKey.fill(0); }catch(e){}
  try{ if(kemKeys&&kemKeys.secretKey) kemKeys.secretKey.fill(0); }catch(e){}
  idKeys=null; xKeys=null; kemKeys=null;
}
function wipeCrypto(){
  sessionSendKey=null; sessionRecvKey=null; sendSalt=null; recvSalt=null;
  sendCounter=0; recvCounter=-1;
  hsPeer=null; hsTranscript1=''; hsTranscript2=''; hsKem1Host=null; hsMyNonceB64='';
  safetyCodeStr=''; dareSeedHex=''; pendingDiceProto=null;
  wipeCryptoKeysOnly();
}
function codeFromSafetyBytes(b){
  let out='';
  for(let i=0;i<4;i++){ const v=((b[i*2]<<8)|b[i*2+1])>>>0; out+=SAFETY_EMOJI[v%SAFETY_EMOJI.length]; }
  return out;
}
async function deriveSessionKeys(ssX,ssKem1,ssKem2){
  const ikm=concatBytes(ssX,ssKem1,ssKem2,linkSecretBytes,TE.encode(hsTranscript2));
  const salt=await sha256Bytes(TE.encode('pwf-session-salt|'+hsTranscript2));
  const h2g=await hkdfBytes(ikm,salt,TE.encode('pwf-enc-h2g'));
  const g2h=await hkdfBytes(ikm,salt,TE.encode('pwf-enc-g2h'));
  const sH=await hkdfBytes(ikm,salt,TE.encode('pwf-nonce-h2g'),4);
  const sG=await hkdfBytes(ikm,salt,TE.encode('pwf-nonce-g2h'),4);
  const safety=await hkdfBytes(ikm,salt,TE.encode('pwf-safety'),8);
  const dare=await hkdfBytes(ikm,salt,TE.encode('pwf-dare-seed'),16);
  if(isHost){ sessionSendKey=await aesKey(h2g); sessionRecvKey=await aesKey(g2h); sendSalt=sH; recvSalt=sG; }
  else{ sessionSendKey=await aesKey(g2h); sessionRecvKey=await aesKey(h2g); sendSalt=sG; recvSalt=sH; }
  sendCounter=0; recvCounter=-1;
  dareSeedHex=Array.from(dare).map(x=>x.toString(16).padStart(2,'0')).join('');
  safetyCodeStr=codeFromSafetyBytes(safety);
}
function makeNonce(){
  const n=new Uint8Array(12); n.set(sendSalt,0);
  const dv=new DataView(n.buffer, n.byteOffset, n.byteLength);
  dv.setUint32(4, Math.floor(sendCounter/4294967296)>>>0);
  dv.setUint32(8, sendCounter>>>0);
  return n;
}
async function encryptObj(obj){
  const nonce=makeNonce();
  const pt=TE.encode(JSON.stringify(obj));
  const ct=new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv:nonce,additionalData:TE.encode('pwf-enc-v1|'+(isHost?'h2g':'g2h'))},sessionSendKey,pt));
  sendCounter++;
  return {enc:1,n:bytesToB64(nonce),c:bytesToB64(ct)};
}
async function decryptEnv(env){
  const nonce=b64ToBytes(env.n); const ct=b64ToBytes(env.c,90000);
  if(nonce.length!==12||ct.length<17||ct.length>65000) throw new Error('envelope size');
  if(!bytesEqual(nonce.subarray(0,4),recvSalt)) throw new Error('nonce salt');
  const dv=new DataView(nonce.buffer,nonce.byteOffset,nonce.byteLength);
  const counter=dv.getUint32(4)*4294967296+dv.getUint32(8);
  if(counter!==recvCounter+1) throw new Error('replay or out-of-order');
  const pt=await crypto.subtle.decrypt({name:'AES-GCM',iv:nonce,additionalData:TE.encode('pwf-enc-v1|'+(isHost?'g2h':'h2g'))},sessionRecvKey,ct);
  recvCounter=counter;
  return JSON.parse(TD.decode(pt));
}
function peerTarget(){ return isHost ? (activeConn||pendingConn) : conn; }
function rawSend(str,target){
  const c=target||peerTarget(); if(!c) return false;
  try{ c.send(str); return true; }catch(e){ return false; }
}
async function sendMsg(obj,target){
  const c=target||peerTarget(); if(!c) return false;
  if(obj&&obj.hs===1) return rawSend(JSON.stringify(obj),c);
  if(sessionSendKey&&handshakeReady){
    try{ const env=await encryptObj(obj); return rawSend(JSON.stringify(env),c); }
    catch(e){ failClosed('Encryption failed — connection closed for safety.'); return false; }
  }
  return false; // fail closed: never send app data unencrypted
}
function isHostActiveRoom(){ return !!(isHost&&(pendingConn||activeConn)); }
function rateOk(){
  const now=Date.now();
  rateTokens=Math.min(30,rateTokens+((now-rateLastRefill)/1000)*10);
  rateLastRefill=now;
  if(rateTokens<1) return false;
  rateTokens--; return true;
}
function failClosed(reason){
  wipeCrypto(); handshakeReady=false; connApproved=false;
  const wasInGame=!!state&&gameMode==='online';
  destroyPeer();
  if(wasInGame){
    toast('🔒 '+(reason||'Secure connection failed — closed for safety.'),'error');
    leaveGame(false);
    return;
  }
  if(isHost) setHostStatus('⛔ '+(reason||'Secure connection failed and was closed.'));
  else setGuestStatus('⛔ '+(reason||'Secure connection failed and was closed.'));
  const jb=$('joinRoomBtn'); if(jb) jb.disabled=false;
  const sb=$('startOnlineGameBtn'); if(sb&&isHost){ sb.disabled=true; sb.textContent='🎲 Start Game (waiting…)'; }
}
function strike(c,why){
  const ours=isHost?(c===pendingConn||c===activeConn):(c===conn);
  if(ours) failClosed(why);
  else{ try{ c.close(); }catch(e){} }
}
function destroyPeer(){
  intentionalLeave=true;
  try{ if(conn) conn.close(); }catch(e){}
  try{ if(activeConn&&activeConn!==conn) activeConn.close(); }catch(e){}
  try{ if(pendingConn&&pendingConn!==activeConn) pendingConn.close(); }catch(e){}
  try{ if(peer) peer.destroy(); }catch(e){}
  peer=null; conn=null; pendingConn=null; activeConn=null;
  wipeCrypto();
  setTimeout(()=>{ intentionalLeave=false; },400);
}
function wireConnection(c){
  c.on('data',raw=>{ onWireData(raw,c); });
  c.on('close',()=>handleConnectionClosed(c));
  c.on('error',()=>{});
}
async function onWireData(raw,c){
  try{
    if(typeof raw!=='string'){ strike(c,'Invalid message format — connection closed.'); return; }
    if(raw.length>MAX_RAW_CHARS){ strike(c,'Oversized message — connection closed.'); return; }
    if(!rateOk()){ failClosed('Too many messages — connection closed for safety.'); return; }
    let obj; try{ obj=JSON.parse(raw); }catch(e){ strike(c,'Invalid message — connection closed.'); return; }
    if(!obj||typeof obj!=='object'){ strike(c); return; }
    if(obj.enc===1){
      const expected=isHost?(activeConn||pendingConn):conn;
      if(c!==expected) return; // ignore strangers completely
      if(!sessionRecvKey){ strike(c,'Encrypted message before handshake — closed.'); return; }
      let msg;
      try{ msg=await decryptEnv(obj); }
      catch(e){ failClosed('A message failed its security check (tampered or replayed) — connection closed.'); return; }
      handleSecureMessage(msg,c);
      return;
    }
    if(obj.hs===1){
      if(isHost) await hostHandshakeStep(obj,c); else await guestHandshakeStep(obj,c);
      return;
    }
    // Any other plaintext after connecting is a protocol violation: fail closed.
    const connecting=isHost?(c===pendingConn||c===activeConn):(c===conn);
    if(connecting) failClosed('Unencrypted message received — connection closed for safety.');
    else strike(c);
  }catch(e){
    try{ failClosed('Connection error — closed for safety.'); }catch(_){}
  }
}
function lockRoomAfterFailures(){
  setHostStatus('⛔ Room locked: too many failed join attempts ('+hsFailedAttempts+'). Create a fresh room and send a new invite link.');
  destroyPeer();
  const sb=$('startOnlineGameBtn'); if(sb){ sb.disabled=true; sb.textContent='🎲 Start Game (waiting…)'; }
}
function hostHandshakeFail(c,why){
  hsFailedAttempts++; lastHsFailAt=Date.now();
  const wasPending=c===pendingConn;
  if(wasPending) pendingConn=null;
  try{ c.close(); }catch(e){}
  wipeCrypto(); handshakeReady=false;
  if(hsFailedAttempts>=5) lockRoomAfterFailures();
  else setHostStatus('🛡️ A join attempt failed its security check and was closed ('+hsFailedAttempts+'/5). Room is still live — waiting for your friend.');
}
async function hostHandshakeStep(obj,c){
  if(c!==pendingConn) return;
  const pq=window.NoblePQ, cv=window.NobleCurves;
  if(obj.type==='HELLO'){
    try{
      const idPub=b64ToBytes(obj.idPub), xPub=b64ToBytes(obj.xPub), kemPub=b64ToBytes(obj.kemPub), nonceG=b64ToBytes(obj.nonce);
      if(idPub.length!==1952||xPub.length!==32||kemPub.length!==1184||nonceG.length!==32) throw new Error('sizes');
      hsPeer={idPub,xPub,kemPub};
      const nonceH=bytesToB64(crypto.getRandomValues(new Uint8Array(32)));
      const enc=pq.ml_kem768.encapsulate(kemPub);
      hsKem1Host=enc.sharedSecret;
      hsTranscript1=['v1',obj.nonce,obj.idPub,obj.xPub,obj.kemPub,nonceH,bytesToB64(idKeys.publicKey),bytesToB64(xKeys.publicKey),bytesToB64(kemKeys.publicKey),bytesToB64(enc.cipherText)].join('|');
      const sig=pq.ml_dsa65.sign(TE.encode('pwf-hs-host|'+hsTranscript1),idKeys.secretKey);
      const proof=await hmacBytes(linkSecretBytes,TE.encode('pwf-proof-host|'+hsTranscript1));
      await sendMsg({hs:1,type:'HELLO_REPLY',idPub:bytesToB64(idKeys.publicKey),xPub:bytesToB64(xKeys.publicKey),kemPub:bytesToB64(kemKeys.publicKey),nonce:nonceH,kemCt:bytesToB64(enc.cipherText),sig:bytesToB64(sig),proof:bytesToB64(proof)},c);
    }catch(e){ hostHandshakeFail(c); }
  } else if(obj.type==='HS2'){
    try{
      if(!hsPeer||!hsTranscript1||!hsKem1Host) throw new Error('state');
      const kemCt2=b64ToBytes(obj.kemCt); if(kemCt2.length!==1088) throw new Error('kemct size');
      hsTranscript2=hsTranscript1+'|'+obj.kemCt;
      const sig=b64ToBytes(obj.sig);
      if(sig.length!==3309) throw new Error('sig size');
      if(!pq.ml_dsa65.verify(sig,TE.encode('pwf-hs-guest|'+hsTranscript2),hsPeer.idPub)) throw new Error('signature');
      const ssX=cv.x25519.getSharedSecret(xKeys.secretKey,hsPeer.xPub);
      if(!anyNonZero(ssX)) throw new Error('weak x25519');
      const ssKem2=pq.ml_kem768.decapsulate(kemCt2,kemKeys.secretKey);
      await deriveSessionKeys(ssX,hsKem1Host,ssKem2);
      handshakeReady=true;
      setHostStatus('🔐 Secure handshake complete. Your friend’s name was sent encrypted — compare the safety emojis, then approve below.');
    }catch(e){ hostHandshakeFail(c); }
  } else {
    hostHandshakeFail(c);
  }
}
async function guestHandshakeStep(obj,c){
  if(c!==conn) return;
  const pq=window.NoblePQ, cv=window.NobleCurves;
  if(obj.type!=='HELLO_REPLY'){ failClosed('Unexpected handshake message — connection closed.'); return; }
  try{
    const idPubH=b64ToBytes(obj.idPub), xPubH=b64ToBytes(obj.xPub), kemPubH=b64ToBytes(obj.kemPub);
    const kemCt1=b64ToBytes(obj.kemCt), sigH=b64ToBytes(obj.sig), proofH=b64ToBytes(obj.proof);
    if(idPubH.length!==1952||xPubH.length!==32||kemPubH.length!==1184||kemCt1.length!==1088||sigH.length!==3309||proofH.length!==32) throw new Error('sizes');
    hsTranscript1=['v1',hsMyNonceB64,bytesToB64(idKeys.publicKey),bytesToB64(xKeys.publicKey),bytesToB64(kemKeys.publicKey),obj.nonce,obj.idPub,obj.xPub,obj.kemPub,obj.kemCt].join('|');
    if(!pq.ml_dsa65.verify(sigH,TE.encode('pwf-hs-host|'+hsTranscript1),idPubH)) throw new Error('host signature');
    const expectProof=await hmacBytes(linkSecretBytes,TE.encode('pwf-proof-host|'+hsTranscript1));
    if(!bytesEqual(expectProof,proofH)) throw new Error('link secret proof');
    const ssKem1=pq.ml_kem768.decapsulate(kemCt1,kemKeys.secretKey);
    const enc2=pq.ml_kem768.encapsulate(kemPubH);
    hsTranscript2=hsTranscript1+'|'+bytesToB64(enc2.cipherText);
    const sigG=pq.ml_dsa65.sign(TE.encode('pwf-hs-guest|'+hsTranscript2),idKeys.secretKey);
    const ssX=cv.x25519.getSharedSecret(xKeys.secretKey,xPubH);
    if(!anyNonZero(ssX)) throw new Error('weak x25519');
    await deriveSessionKeys(ssX,ssKem1,enc2.sharedSecret);
    handshakeReady=true;
    const sc=$('guestSafetyCode'); if(sc) sc.textContent=safetyCodeStr;
    const sb=$('guestSafetyBox'); if(sb) sb.classList.remove('hidden');
    await sendMsg({hs:1,type:'HS2',kemCt:bytesToB64(enc2.cipherText),sig:bytesToB64(sigG)},c);
    await sendMsg({t:'INTRO',name:guestPlayerName,customDares:darePool},c);
    setGuestStatus('🔐 Secure handshake complete.\nRead your 4 safety emojis (above) to the host. The host will approve you only if both phones match.\nWaiting for approval… keep this tab open.');
  }catch(e){
    failClosed('Secure handshake failed. Make sure you opened the exact invite link your host sent.');
  }
}
function handleConnectionClosed(c){
  if(intentionalLeave) return;
  if(Date.now()-joinRejectedAt<3000&&!state&&!(isHost&&c===activeConn)){
    if(isHost&&c===pendingConn) pendingConn=null;
    return;
  }
  const ours=isHost?(c===pendingConn||c===activeConn):(c===conn);
  if(!ours) return;
  const wasPending=isHost&&c===pendingConn;
  const wasInGame=!!state&&gameMode==='online';
  const hadPeerHello=!!hsPeer; const wasHsReady=handshakeReady;
  wipeCrypto(); handshakeReady=false;
  if(isHost){
    if(wasPending){
      pendingConn=null; pendingGuestInfo=null;
      const pp=$('pendingJoinPanel'); if(pp) pp.classList.add('hidden');
      if(hadPeerHello&&!wasHsReady){
        hsFailedAttempts++; lastHsFailAt=Date.now();
        if(hsFailedAttempts>=5){ lockRoomAfterFailures(); return; }
        setHostStatus('🛡️ A join attempt ended before completing its security handshake ('+hsFailedAttempts+'/5). Room is still live — waiting for your friend.');
      } else {
        setHostStatus('Guest disconnected before approval. Waiting for a player…');
      }
      return;
    }
    activeConn=null; conn=null; connApproved=false; roomLocked=false;
    const pp=$('pendingJoinPanel'); if(pp) pp.classList.add('hidden');
    setHostStatus('⚠️ Guest disconnected. Game ended — create a new room or ask them to join with a fresh invite link.');
    const sb=$('startOnlineGameBtn'); if(sb){ sb.disabled=true; sb.textContent='🎲 Start Game (waiting…)'; }
  }
  if(wasInGame){
    toast('⚠️ Your opponent disconnected. Returning to lobby…','error');
    leaveGame(false);
  } else if(!isHost){
    setGuestStatus('Connection closed. If you were rejected, ask the host to approve your retry — or open a fresh invite link and join again.');
    const jb=$('joinRoomBtn'); if(jb) jb.disabled=false;
  }
}
function setHostStatus(text){
  const el=$('hostStatusText'); if(el) el.textContent=htmlToPlain(text);
}
function setGuestStatus(text){
  const el=$('guestStatusText'); if(el) el.textContent=htmlToPlain(text);
}
function inviteMessage(){
  return '🎲 Join my private Play with Friend game!\nOpen this link: '+inviteLink()+'\n\nThe link itself is the key — keep it private. After you join, read your 4 safety emojis to me so I can approve you. Keep the tab open while we play! 🔐';
}
function updateHostRoomUI(){
  const lt=$('shareLinkText'); if(lt) lt.textContent=inviteLink();
  $('hostWaitingPanel').classList.remove('hidden');
  $('createRoomBtn').disabled=true;
}
async function createRoom(attempt=0){
  ensureAudio(); playSound('click');
  if(peer){ destroyPeer(); await delay(250); }
  wipeCrypto();
  const name=sanitizeName($('hostName').value,'Host');
  hostPlayerName=name;
  genLinkSecrets();
  hsFailedAttempts=0; lastHsFailAt=0; roomLocked=false;
  handshakeReady=false; connApproved=false; guestColor=null; guestChosenColor=null; rollHistory={};
  roomGameType=selectedGameType;
  paintColorChoices();
  if(!window.Peer||!window.NoblePQ||!window.NobleCurves){
    toast('Online library failed to load. Check your internet and tap Create again — Bot/Pass & Play work offline.','error');
    setHostStatus('❌ Online library failed to load. Check internet and tap Create again.');
    return;
  }
  try{ genHandshakeKeys(); }catch(e){ toast('Secure key generation failed on this browser.','error'); return; }
  isHost=true; myPlayerIdx=0; gameMode='online';
  setHostStatus('Creating your private room…');
  updateHostRoomUI();
  let pid;
  try{ pid=await peerIdFromLink(); peer=new Peer(pid,PEER_CFG); }
  catch(e){ toast('Failed to create room. Please try again.','error'); return; }
  peer.on('open',()=>{
    updateHostRoomUI();
    setHostStatus('✅ Room is live!\nShare the invite link with your friend in a private chat. Waiting for them to join — you will compare safety emojis and approve them below.');
    playSound('pop');
  });
  peer.on('connection',c=>{
    if(activeConn||pendingConn||roomLocked){ try{ c.close(); }catch(e){} return; }
    if(Date.now()-lastHsFailAt<800){ try{ c.close(); }catch(e){} return; }
    pendingConn=c;
    wireConnection(c);
  });
  peer.on('disconnected',()=>{ setHostStatus('⚠️ Signaling disconnected. Trying to reconnect…'); try{ peer.reconnect(); }catch(e){} });
  peer.on('error',err=>{
    const type=err&&err.type;
    if(type==='unavailable-id'&&attempt<5){
      toast('That room address was taken — generating a fresh invite link…');
      try{ peer.destroy(); }catch(e){}
      peer=null; wipeCrypto();
      setTimeout(()=>createRoom(attempt+1),350);
      return;
    }
    if(type==='peer-unavailable'){ setHostStatus('⚠️ Peer unavailable.'); return; }
    if(attempt===0) setHostStatus('⚠️ Connection hiccup. If the invite link above still shows, your friend can still try joining.');
  });
}
async function joinRoom(){
  ensureAudio(); playSound('click');
  if(peer){ destroyPeer(); await delay(250); }
  wipeCrypto();
  const name=sanitizeName($('guestName').value,'Guest');
  const pasted=$('joinLinkInput')?$('joinLinkInput').value:'';
  if(pasted&&String(pasted).trim()&&!parseInviteText(pasted)){
    toast('That is not a valid invite link. Open the exact link your friend sent.','error');
    setGuestStatus('❌ Invalid invite link. It should look like the link your host sent (ending with #r=…&k=…). A room code or PIN alone no longer works.');
    return;
  }
  if(!hasLinkSecret()&&!parseInviteText(location.href)){
    toast('No invite link found. Please open the full invite link your friend sent you.','error');
    setGuestStatus('❌ No valid invite link found.\nOpen the exact link your host sent — it ends with #r=…&k=… — then add your name and tap join. Short codes and PINs no longer work.');
    const jb=$('joinRoomBtn'); if(jb) jb.disabled=false;
    return;
  }
  guestPlayerName=name; rollHistory={};
  handshakeReady=false; connApproved=false; guestColor=null; guestChosenColor=null; hostColor='red';
  roomGameType='ludo'; selectedGameType='ludo'; updateGameChoiceUI(); paintColorChoices();
  const gp=$('guestColorPanel'); if(gp) gp.classList.add('hidden');
  const gsb=$('guestSafetyBox'); if(gsb) gsb.classList.add('hidden');
  if(!window.Peer||!window.NoblePQ||!window.NobleCurves){
    toast('Online library failed to load. Check your internet and try again.','error');
    setGuestStatus('❌ Online library failed to load. Check your internet, then tap Request to Join again.');
    return;
  }
  try{ genHandshakeKeys(); }catch(e){ toast('Secure key generation failed on this browser.','error'); return; }
  hsMyNonceB64=bytesToB64(crypto.getRandomValues(new Uint8Array(32)));
  isHost=false; myPlayerIdx=1; gameMode='online';
  $('joinRoomBtn').disabled=true;
  setGuestStatus('Connecting securely to the host…');
  try{ peer=new Peer(PEER_CFG); }
  catch(e){ toast('Failed to join. Please try again.','error'); $('joinRoomBtn').disabled=false; return; }
  peer.on('open',async()=>{
    setGuestStatus('Found the room. Starting the secure handshake…');
    let pid; try{ pid=await peerIdFromLink(); }catch(e){ failClosed('Invalid invite link.'); return; }
    const c=peer.connect(pid,{reliable:true});
    conn=c;
    wireConnection(c);
    c.on('open',async()=>{
      await sendMsg({hs:1,type:'HELLO',idPub:bytesToB64(idKeys.publicKey),xPub:bytesToB64(xKeys.publicKey),kemPub:bytesToB64(kemKeys.publicKey),nonce:hsMyNonceB64},c);
      setGuestStatus('⏳ Secure handshake sent. Waiting for the host… Keep this tab open.');
    });
  });
  peer.on('error',err=>{
    const type=err&&err.type;
    if(type==='peer-unavailable'){
      setGuestStatus('❌ Room not found. The host may be offline, or this invite link is old. Ask your friend to create a fresh room and send a new link.');
      toast('Room not found — host is offline or invite link expired.','error');
      $('joinRoomBtn').disabled=false;
      wipeCrypto();
    }
  });
}
function approveGuest(){
  if(!isHost||!pendingConn||!pendingGuestInfo||!handshakeReady) return;
  const chk=$('safetyConfirmChk');
  if(chk&&!chk.checked){ toast('First compare the safety emojis with your friend.','error'); return; }
  activeConn=pendingConn; conn=activeConn; pendingConn=null;
  connApproved=true; roomLocked=true;
  const customs=Array.isArray(pendingGuestInfo.customDares)?pendingGuestInfo.customDares:[];
  customs.forEach(cd=>{
    const sd=sanitizeDare(cd);
    if(sd&&!darePool.some(d=>d.text.toLowerCase()===sd.text.toLowerCase())&&darePool.length<60) darePool.push(sd);
  });
  renderDareLists();
  sendMsg({t:'JOIN_APPROVED',hostName:hostPlayerName,darePool:darePool,hostColor:hostColor,gameType:roomGameType},activeConn);
  $('pendingJoinPanel').classList.add('hidden');
  playSound('pop');
  setHostStatus('✅ '+pendingGuestInfo.name+' approved and connected! 🔐\nPick/confirm colours, then press Start Game when you are both ready.');
  toast('✅ '+pendingGuestInfo.name+' approved. Secure connection established.','success');
  pendingGuestInfo=null;
}
function rejectGuest(reason){
  if(!isHost) return;
  joinRejectedAt=Date.now();
  const c=pendingConn||activeConn;
  if(c&&handshakeReady) sendMsg({t:'JOIN_REJECTED',reason:reason||'The host did not approve this request.'},c);
  if(c) setTimeout(()=>{ try{ c.close(); }catch(e){} },350);
  pendingConn=null; pendingGuestInfo=null;
  const pp=$('pendingJoinPanel'); if(pp) pp.classList.add('hidden');
  wipeCrypto(); handshakeReady=false; connApproved=false;
  setHostStatus('⛔ Join request rejected. Room is still live — waiting for your friend…');
  toast('Request rejected.');
}
function cleanDarePoolInput(arr){
  if(!Array.isArray(arr)) return [];
  const out=[];
  for(const d of arr.slice(0,60)){
    if(!d||typeof d!=='object'||typeof d.text!=='string'||d.text.length>220) continue;
    const sd=sanitizeDare(d); if(sd) out.push(sd);
  }
  return out;
}
function initOnlineState(meta){
  gameMode='online';
  myPlayerIdx=isHost?0:1;
  const hc=ALL_COLORS.includes(meta.hostColor)?meta.hostColor:(ALL_COLORS.includes(hostColor)?hostColor:'red');
  let gc=ALL_COLORS.includes(meta.guestColor)?meta.guestColor:(ALL_COLORS.includes(guestColor)?guestColor:OPPOSITE_COLOR[hc]);
  if(gc===hc) gc=OPPOSITE_COLOR[hc];
  hostColor=hc; guestColor=gc;
  state=createInitialState([
    {name:meta.hostName||hostPlayerName||'Host',color:hc},
    {name:meta.guestName||guestPlayerName||'Guest',color:gc}
  ], meta.seedHex||dareSeedHex||randHex(16), meta.gameNumber||1, meta.gameType||roomGameType);
  hostPlayerName=state.players[0].name; guestPlayerName=state.players[1].name; roomGameType=state.gameType;
  rollHistory={}; pendingDiceProto=null;
  logs=[]; chatMessages=[]; chatUnread=0; renderChat();
  resetTransientUI();
}
function resetTransientUI(){
  clearAllTimers();
  resetUndo();
  rolling=false; rematchMe=false; rematchPeer=false;
  pendingDiceProto=null;
  lastSeenDareId=null; dareModalDismissedId=null;
  const wm=$('winModal'); if(wm) wm.classList.remove('open');
  const dm=$('dareModal'); if(dm) dm.classList.remove('open');
  const rb=$('rematchBtn'); if(rb){ rb.disabled=false; rb.textContent='🔄 Rematch (Both Ready)'; }
  const rs=$('rematchStatus'); if(rs) rs.textContent='';
  switchTab('chatPanel');
}
function enterGameScreen(){
  $('lobbyScreen').classList.add('hidden');
  $('gameScreen').classList.remove('hidden');
  const chip=$('gameRoomChip');
  if(chip) chip.textContent = gameMode==='online' ? ('🔐 Encrypted • '+gameTypeLabel(state.gameType)) : (gameTypeLabel(state.gameType)+' • '+(gameMode==='bot'?'Vs Bot':'Pass & Play'));
  const cs=$('connStatusText');
  if(cs) cs.textContent = gameMode==='online' ? '🔐 Encrypted • Connected' : '● Local game';
  renderChat(); renderAll();
  window.scrollTo({top:0,behavior:'smooth'});
  const kick=$('kickBtn'); if(kick) kick.classList.toggle('hidden', !(gameMode==='online'&&isHost));
}
function startOnlineGameHost(){
  if(!isHost||!handshakeReady||!connApproved||!guestColor){ toast('Waiting for approval, the secure handshake and your friend’s colour choice…','error'); return; }
  initOnlineState({hostName:hostPlayerName,guestName:guestPlayerName,gameNumber:1,seedHex:dareSeedHex});
  sendMsg({t:'GAME_START',hostName:hostPlayerName,guestName:guestPlayerName,darePool:darePool,gameNumber:1,hostColor:hostColor,guestColor:guestColor,gameType:roomGameType});
  enterGameScreen();
  appendChat({kind:'system',text:`🔐 ${gameTypeLabel(state.gameType)} — Private encrypted game started. ${state.players[0].name} (${colorLabel(state.players[0].color)}) vs ${state.players[1].name} (${colorLabel(state.players[1].color)}). Good luck!`,time:nowTime()});
  playSound('home');
  renderAll();
}
/* ---- Fair dice: fresh commit-reveal for every roll ---- */
async function commitForRoll(seq,player,rRollerBytes){
  const h=await sha256Bytes(concatBytes(TE.encode('pwf-dice-commit|'+seq+'|'+player+'|'),rRollerBytes));
  return bytesToB64(h);
}
async function computeDiceValue(rRollerBytes,rOtherBytes,seq,player){
  const material=await sha256Bytes(concatBytes(TE.encode('pwf-dice-value|'+seq+'|'+player+'|'),rRollerBytes,rOtherBytes));
  for(let idx=0;;idx++){
    const block=await sha256Bytes(concatBytes(material,TE.encode(':'+idx)));
    for(let i=0;i<block.length;i++){ if(block[i]<252) return (block[i]%6)+1; }
  }
}
function diceWatchdog(seq){
  later(()=>{
    if(pendingDiceProto&&pendingDiceProto.seq===seq&&!pendingDiceProto.done&&state&&gameMode==='online'){
      toast('⌛ That dice roll never completed — closing for safety.','error');
      failClosed('Dice roll did not complete (opponent disconnected or tampered).');
    }
  },25000);
}
function finishRollLocal(p,value){
  pendingDiceProto=null;
  animateDice(value,480);
  later(()=>{ if(state&&state.phase==='roll'&&state.turn===p) applyRollResult(p,value); },510);
}
function handleSecureMessage(msg,c){
  if(!msg||typeof msg!=='object'||typeof msg.t!=='string'||msg.t.length>40) return;
  const senderIdx=isHost?1:0;
  if(isHost&&!connApproved&&msg.t!=='INTRO') return;
  if(!isHost&&!connApproved&&msg.t!=='JOIN_REJECTED'&&msg.t!=='JOIN_APPROVED') return;
  switch(msg.t){
    case 'INTRO': {
      if(!isHost||connApproved) return;
      const gName=sanitizeName(msg.name,'Guest');
      pendingGuestInfo={name:gName,customDares:cleanDarePoolInput(msg.customDares)};
      guestPlayerName=gName;
      $('pendingGuestName').textContent=gName;
      const scode=$('pendingSafetyCode'); if(scode) scode.textContent=safetyCodeStr;
      const chk=$('safetyConfirmChk'); if(chk) chk.checked=false;
      const ab=$('approveGuestBtn'); if(ab) ab.disabled=true;
      $('pendingJoinPanel').classList.remove('hidden');
      setHostStatus('🛡️ '+gName+' is requesting to join.\nCompare the 4 safety emojis with your friend, tick the box, then approve — only if it really is your friend!');
      playSound('dare');
      toast('🛡️ Join request from '+gName+'. Compare safety emojis, then approve in the Admin Portal.');
      break;
    }
    case 'JOIN_APPROVED': {
      if(isHost||connApproved) return;
      hostPlayerName=sanitizeName(msg.hostName,'Host');
      const clean=cleanDarePoolInput(msg.darePool);
      if(clean.length) darePool=clean;
      renderDareLists();
      connApproved=true;
      hostColor=ALL_COLORS.includes(msg.hostColor)?msg.hostColor:'red';
      roomGameType=msg.gameType==='snakes'?'snakes':'ludo';
      selectedGameType=roomGameType; updateGameChoiceUI();
      guestChosenColor=OPPOSITE_COLOR[hostColor];
      const gp=$('guestColorPanel'); if(gp) gp.classList.remove('hidden');
      paintColorChoices();
      setGuestStatus('✅ '+hostPlayerName+' approved you! 🔐\nRead your safety emojis to the host if you have not yet, pick your colour below, then wait for the host to press Start.');
      playSound('pop');
      toast('✅ '+hostPlayerName+' approved you. Secure connection established.','success');
      if(guestChosenColor) sendMsg({t:'COLOR_CHOICE',color:guestChosenColor});
      break;
    }
    case 'JOIN_REJECTED': {
      if(isHost||connApproved) return;
      joinRejectedAt=Date.now();
      const reason=typeof msg.reason==='string'?msg.reason.slice(0,200):'The host did not approve this request.';
      setGuestStatus('⛔ Join rejected: '+reason+'\nAsk the host to double-check the invite link, then join again with a fresh link.');
      toast('⛔ '+reason,'error');
      const jb=$('joinRoomBtn'); if(jb) jb.disabled=false;
      wipeCrypto(); handshakeReady=false;
      setTimeout(()=>{ try{ if(conn) conn.close(); }catch(e){} },400);
      break;
    }
    case 'HOST_COLOR': {
      if(isHost||!connApproved) return;
      if(!ALL_COLORS.includes(msg.color)) return;
      hostColor=msg.color;
      if(guestChosenColor===hostColor){
        guestChosenColor=OPPOSITE_COLOR[hostColor];
        sendMsg({t:'COLOR_CHOICE',color:guestChosenColor});
      }
      paintColorChoices();
      const hint=$('guestColorHint');
      if(hint) hint.textContent=(hostPlayerName||'Host')+' chose '+colorLabel(hostColor)+' — pick any other colour.';
      setGuestStatus('🎨 '+(hostPlayerName||'Host')+' changed to '+colorLabel(hostColor)+'. Your colour: '+colorLabel(guestChosenColor)+'. Waiting for host to start…');
      break;
    }
    case 'COLOR_CHOICE': {
      if(!isHost||!connApproved) return;
      const col=msg.color;
      if(!ALL_COLORS.includes(col)||col===hostColor){
        sendMsg({t:'COLOR_REJECTED',color:col},c);
        updateStartButton();
        break;
      }
      guestColor=col;
      paintColorChoices();
      updateStartButton();
      setHostStatus('✅ '+guestPlayerName+' is approved & connected as '+colorLabel(guestColor)+'.\nYou play '+colorLabel(hostColor)+'. Press Start Game when ready.');
      toast('🎨 '+guestPlayerName+' chose '+colorLabel(guestColor)+' tokens.','success');
      break;
    }
    case 'COLOR_REJECTED': {
      if(isHost||!connApproved) return;
      guestChosenColor=null;
      paintColorChoices();
      setGuestStatus('🎨 That colour was just taken by '+(hostPlayerName||'the host')+'. Please tap another colour above.');
      toast('🎨 Colour taken — please choose another.','error');
      break;
    }
    case 'GAME_START': {
      if(isHost||!connApproved) return;
      if(typeof msg.hostName!=='string'||typeof msg.guestName!=='string'||msg.hostName.length>40||msg.guestName.length>40) return;
      const gn=Number.isInteger(msg.gameNumber)&&msg.gameNumber>=1&&msg.gameNumber<=1000?msg.gameNumber:1;
      const clean=cleanDarePoolInput(msg.darePool);
      if(clean.length) darePool=clean;
      renderDareLists();
      initOnlineState({hostName:msg.hostName,guestName:msg.guestName,gameNumber:gn,hostColor:msg.hostColor,guestColor:msg.guestColor,gameType:msg.gameType,seedHex:dareSeedHex});
      enterGameScreen();
      appendChat({kind:'system',text:`🔐 ${gameTypeLabel(state.gameType)} — Private encrypted game started. ${state.players[0].name} (${colorLabel(state.players[0].color)}) vs ${state.players[1].name} (${colorLabel(state.players[1].color)}). Good luck!`,time:nowTime()});
      playSound('home');
      renderAll();
      break;
    }
    case 'CHAT': {
      if(!connApproved||!state) return;
      if(typeof msg.text!=='string') return;
      const text=msg.text.slice(0,500);
      const fromName=state.players[senderIdx].name;
      appendChat({kind:'chat',from:fromName,text:cleanTextCtrl(text),mine:false,playerIdx:senderIdx,time:nowTime()});
      if(activeTab!=='chatPanel') toast('💬 '+fromName+': '+text);
      break;
    }
    case 'DICE_COMMIT': {
      if(!state||gameMode!=='online'||!connApproved) return;
      const p=senderIdx;
      let commitBytes; try{ commitBytes=b64ToBytes(msg.commit); }catch(e){ failClosed('Invalid dice commitment — closed.'); return; }
      if(commitBytes.length!==32){ failClosed('Invalid dice commitment — closed.'); return; }
      if(p!==state.turn) return; // sender is authenticated by the encrypted channel; p is authoritative
      if(!Number.isInteger(msg.seq)||msg.seq!==state.rngCalls) return;
      if(state.phase!=='roll'||state.paused||state.winner!=null||pendingDiceProto) return;
      const hist=rollHistory[msg.seq];
      const rOtherB64=(hist&&hist.player===p)?hist.rOther:bytesToB64(crypto.getRandomValues(new Uint8Array(32)));
      pendingDiceProto={seq:msg.seq,player:p,role:'other',rOwn:rOtherB64,commit:msg.commit,done:false};
      sendMsg({t:'DICE_VALUE',seq:msg.seq,val:rOtherB64});
      diceWatchdog(msg.seq);
      break;
    }
    case 'DICE_VALUE': {
      if(!state||gameMode!=='online'||!connApproved) return;
      const pd=pendingDiceProto;
      if(!pd||pd.role!=='roller'||msg.seq!==pd.seq||pd.done) return;
      handleDiceValue(pd,msg);
      break;
    }
    case 'DICE_REVEAL': {
      if(!state||gameMode!=='online'||!connApproved) return;
      const pd=pendingDiceProto;
      if(!pd||pd.role!=='other'||msg.seq!==pd.seq||pd.done) return;
      handleDiceReveal(pd,msg);
      break;
    }
    case 'MOVE_SNAKES': {
      if(!state||gameMode!=='online'||!connApproved||state.gameType!=='snakes') return;
      const p=senderIdx;
      if(msg.player!==p||state.turn!==p||state.phase!=='move'||state.dice==null) return;
      performSnakesMove(p);
      break;
    }
    case 'MOVE': {
      if(!state||gameMode!=='online'||!connApproved||state.gameType!=='ludo') return;
      const p=senderIdx;
      if(msg.player!==p||state.turn!==p||state.phase!=='move'||state.dice==null) return;
      if(!Number.isInteger(msg.token)||msg.token<0||msg.token>3) return;
      performMove(p,msg.token);
      break;
    }
    case 'CHALLENGE_TEXT': {
      if(!state||!state.pendingDare||gameMode!=='online'||!connApproved) return;
      if(senderIdx!==state.pendingDare.by) return;
      if(typeof msg.text!=='string'||msg.text.length>220) return;
      applyChallengeText(msg.text,msg.kind==='truth'?'truth':'dare');
      break;
    }
    case 'DARE_CLAIM': {
      if(!state||!state.pendingDare||gameMode!=='online'||!connApproved) return;
      if(senderIdx===state.pendingDare.victim) applyDareClaim();
      break;
    }
    case 'DARE_CONFIRM': {
      if(!state||!state.pendingDare||gameMode!=='online'||!connApproved) return;
      if(senderIdx===state.pendingDare.by) applyDareConfirm(msg.confirmed===true);
      break;
    }
    case 'DARE_SKIP': {
      if(!state||!state.pendingDare||gameMode!=='online'||!connApproved) return;
      if(senderIdx===state.pendingDare.victim) applyDareSkip();
      break;
    }
    case 'DARE_ADMIN_RESOLVE': {
      if(!state||!state.pendingDare||gameMode!=='online'||!connApproved) return;
      if(isHost) return; // only the guest accepts this from the host; a guest-sent one is dropped
      applyDareAdminResolve();
      break;
    }
    case 'DARE_POOL_ADD': {
      if(!connApproved&&!handshakeReady) return;
      if(!msg.dare||typeof msg.dare!=='object'||typeof msg.dare.text!=='string'||msg.dare.text.length>220) return;
      const d=sanitizeDare(msg.dare);
      if(d&&!darePool.some(x=>x.id===d.id||x.text.toLowerCase()===d.text.toLowerCase())&&darePool.length<60){ darePool.push(d); renderDareLists(); }
      break;
    }
    case 'DARE_POOL_REMOVE': {
      if(!connApproved&&!handshakeReady) return;
      if(typeof msg.id!=='string'||msg.id.length>40) return;
      darePool=darePool.filter(x=>x.id!==msg.id); renderDareLists();
      break;
    }
    case 'DARE_POOL_RESET': {
      if(!connApproved&&!handshakeReady) return;
      darePool=defaultDarePool(); renderDareLists();
      break;
    }
    case 'PAUSE': {
      if(!state||gameMode!=='online'||isHost||!connApproved) return;
      if(msg.paused!==true&&msg.paused!==false) return;
      setPaused(msg.paused,false);
      break;
    }
    case 'ADMIN_FORCE_PASS': {
      if(!state||gameMode!=='online'||isHost||!connApproved) return;
      if(state.pendingDare||state.phase==='animating'||state.winner!=null) return;
      toast('⏭️ Host force-passed the turn.');
      endTurn(state.turn);
      break;
    }
    case 'UNDO_REQUEST': {
      if(!state||gameMode!=='online'||!connApproved) return;
      if(state.winner!=null) return;
      undoRequestPending={by:senderIdx};
      showUndoModal(senderIdx);
      break;
    }
    case 'UNDO_REJECTED': {
      if(gameMode!=='online'||!connApproved) return;
      if(!undoRequestPending||undoRequestPending.by!==myPlayerIdx) return;
      undoRequestPending=null;
      toast('↩️ Opponent declined the undo.');
      renderTurn();
      break;
    }
    case 'UNDO_RESTORE': {
      if(!state||gameMode!=='online'||!connApproved) return;
      if(!undoRequestPending||undoRequestPending.by!==myPlayerIdx) return;
      applyUndoSnapshot(msg.snapshot);
      break;
    }
    case 'REMATCH_READY': {
      if(!state||gameMode!=='online'||!connApproved) return;
      if(state.winner==null) return;
      rematchPeer=true;
      appendChat({kind:'system',text:(isHost?guestPlayerName:hostPlayerName)+' is ready for a rematch! 🔄',time:nowTime()});
      renderWin();
      maybeHostStartRematch();
      break;
    }
    case 'START_REMATCH': {
      if(isHost||!state||!connApproved) return;
      const gn=Number.isInteger(msg.gameNumber)&&msg.gameNumber>=1&&msg.gameNumber<=1000?msg.gameNumber:((state.gameNumber||1)+1);
      startRematchLocal(gn);
      break;
    }
    case 'KICKED': {
      if(isHost) return;
      toast('⛔ The host closed the room. Returning to lobby…','error');
      setTimeout(()=>leaveGame(false),700);
      break;
    }
    case 'BYE': {
      if(!connApproved&&!state) return;
      toast('⚠️ Your opponent left the game. Returning to lobby…','error');
      setTimeout(()=>leaveGame(false),500);
      break;
    }
    default:
      return; // unknown message types are dropped
  }
}
async function handleDiceValue(pd,msg){
  try{
    const rOtherBytes=b64ToBytes(msg.val);
    if(rOtherBytes.length!==32){ failClosed('Invalid dice value — closed.'); return; }
    pd.rOther=msg.val; pd.done=true;
    rollHistory[pd.seq]={rRoller:pd.rOwn,rOther:msg.val,value:null,player:pd.player};
    await sendMsg({t:'DICE_REVEAL',seq:pd.seq,val:pd.rOwn});
    const value=await computeDiceValue(b64ToBytes(pd.rOwn),rOtherBytes,pd.seq,pd.player);
    rollHistory[pd.seq].value=value;
    if(state) state.rngCalls++;
    await animateDice(value,600);
    if(state&&state.phase==='roll'&&state.turn===pd.player) applyRollResult(pd.player,value);
    rolling=false;
    pendingDiceProto=null;
    renderTurn();
  }catch(e){ failClosed('Dice protocol failed — closed.'); }
}
async function handleDiceReveal(pd,msg){
  try{
    const rRollerBytes=b64ToBytes(msg.val);
    if(rRollerBytes.length!==32){ failClosed('Invalid dice reveal — closed.'); return; }
    const expectCommit=await commitForRoll(pd.seq,pd.player,rRollerBytes);
    if(expectCommit!==pd.commit){ failClosed('Dice reveal did not match its commitment — closed.'); return; }
    pd.done=true;
    const value=await computeDiceValue(rRollerBytes,b64ToBytes(pd.rOwn),pd.seq,pd.player);
    rollHistory[pd.seq]={rRoller:msg.val,rOther:pd.rOwn,value:value,player:pd.player};
    if(state) state.rngCalls++;
    finishRollLocal(pd.player,value);
  }catch(e){ failClosed('Dice protocol failed — closed.'); }
}
function cleanTextCtrl(text){
  return String(text||'').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g,'');
}
// Backwards-compatible alias (older internal callers)
function handlePeerMessage(msg,c){ return handleSecureMessage(msg,c); }


/* ---------------- Local / Bot start ---------------- */
function startLocalGame(mode){
  ensureAudio(); playSound('click');
  destroyPeer();
  gameMode=mode;
  isHost=false; myPlayerIdx=0; connApproved=false; handshakeReady=false;
  roomCode=null; wipeCrypto(); linkRoomIdBytes=null; linkSecretBytes=null; rollHistory={};
  const p1=sanitizeName($('soloName').value||$('hostName').value,'Player 1');
  const p2= mode==='bot' ? 'Bot Buddy' : sanitizeName($('localP2Name').value,'Player 2');
  const seed=randHex(16);
  const c1=ALL_COLORS.includes(quickP1Color)?quickP1Color:'red';
  let c2;
  if(mode==='bot'){
    const rem=ALL_COLORS.filter(c=>c!==c1);
    c2=rem[Math.floor(Math.random()*rem.length)];
  } else {
    c2=(ALL_COLORS.includes(quickP2Color)&&quickP2Color!==c1)?quickP2Color:OPPOSITE_COLOR[c1];
  }
  state=createInitialState([
    {name:p1,color:c1,isBot:false},
    {name:p2,color:c2,isBot:mode==='bot'}
  ],seed,1,selectedGameType);
  logs=[]; chatMessages=[]; chatUnread=0; renderChat();
  resetTransientUI();
  enterGameScreen();
  appendChat({kind:'system',text: mode==='bot' ? `🤖 ${gameTypeLabel(state.gameType)} vs Bot started. You are ${colorLabel(state.players[0].color)}, Bot chose ${colorLabel(state.players[1].color)}. First turn: ${state.players[state.turn].name}.` : `📱 ${gameTypeLabel(state.gameType)} Pass & Play started. ${state.players[0].name} (${colorLabel(state.players[0].color)}) vs ${state.players[1].name} (${colorLabel(state.players[1].color)}). Pass the device after your turn!`,time:nowTime()});
  addLog(`🎲 ${mode==='bot'?'Bot game':'Pass & Play'} started. Fair dice ID ${esc(fairFingerprint())}.`,'home');
  addLog(`👑 <strong>${esc(state.players[state.turn].name)}</strong> starts first.`,'home');
  if(mode==='bot') later(()=>appendChat({kind:'chat',from:'🤖 Bot Buddy',text:state.gameType==='snakes'?`Hey ${p1}! Snakes & Ladders time — dodge the snakes, climb the ladders… and Truth/Dare whenever there's drama! 🐍🪜`:`Hey ${p1}! One rule here: cut my token or I cut yours — Truth or Dare time! 😎`,mine:false,playerIdx:1,time:nowTime()}),650);
  renderAll();
  if(mode==='bot') scheduleBot();
}

/* ---------------- Rematch ---------------- */
let rematchMe=false, rematchPeer=false;
function startRematchLocal(nextGame){
  if(!state) return;
  const names=state.players.map(p=>({name:p.name,color:p.color,isBot:p.isBot}));
  const gt=state.gameType;
  const seedStr=state.seedStr;
  const poolSnapshot=darePool.slice();
  state=createInitialState(names,seedStr,nextGame,gt);
  if(gameMode==='online'){ rollHistory={}; pendingDiceProto=null; }
  resetUndo();
  darePool=poolSnapshot; renderDareLists();
  rematchMe=false; rematchPeer=false;
  lastSeenDareId=null; dareModalDismissedId=null;
  const wm=$('winModal'); if(wm) wm.classList.remove('open');
  const dm=$('dareModal'); if(dm) dm.classList.remove('open');
  appendChat({kind:'system',text:`🔄 Rematch — Game #${nextGame}! ${state.players[state.turn].name} starts first this time.`,time:nowTime()});
  addLog(`🔄 Rematch Game #${nextGame} started fairly. <strong>${esc(state.players[state.turn].name)}</strong> first.`,'home');
  rolling=false;
  renderAll();
  if(gameMode==='bot') scheduleBot();
}
function maybeHostStartRematch(){
  if(gameMode!=='online'||!isHost||!state) return;
  if(rematchMe&&rematchPeer){
    const next=(state.gameNumber||1)+1;
    sendMsg({t:'START_REMATCH',gameNumber:next});
    startRematchLocal(next);
  }
}
function rematchClicked(){
  playSound('click');
  if(gameMode!=='online'){
    if(state) startRematchLocal((state.gameNumber||1)+1);
    return;
  }
  if(rematchMe) return;
  rematchMe=true;
  sendMsg({t:'REMATCH_READY',gameNumber:state?state.gameNumber:1});
  const rb=$('rematchBtn'); if(rb){ rb.disabled=true; rb.textContent='✓ You’re Ready — Waiting…'; }
  renderWin();
  maybeHostStartRematch();
}

/* ---------------- Leave / reset ---------------- */
function leaveGame(notify=true){
  const wasOnline=gameMode==='online';
  if(notify&&wasOnline) { try{sendMsg({t:'BYE'});}catch(e){} }
  clearAllTimers();
  destroyPeer();
  state=null; logs=[]; chatMessages=[]; chatUnread=0;
  isHost=false; myPlayerIdx=null; connApproved=false; handshakeReady=false;
  wipeCrypto(); linkRoomIdBytes=null; linkSecretBytes=null; rollHistory={};
  const _gsb=$('guestSafetyBox'); if(_gsb) _gsb.classList.add('hidden');
  pendingGuestInfo=null; rematchMe=false; rematchPeer=false;
  guestColor=null; guestChosenColor=null; selectedGameType='ludo'; roomGameType='ludo'; updateGameChoiceUI(); paintColorChoices();
  const gp=$('guestColorPanel'); if(gp) gp.classList.add('hidden');
  resetUndo(); stopChatTitleFlash();
  gameMode='local';
  $('gameScreen').classList.add('hidden');
  $('winModal').classList.remove('open');
  $('dareModal').classList.remove('open');
  $('lobbyScreen').classList.remove('hidden');
  $('hostWaitingPanel').classList.add('hidden');
  $('pendingJoinPanel').classList.add('hidden');
  const sb=$('startOnlineGameBtn'); if(sb){ sb.disabled=true; sb.textContent='🎲 Start Game (waiting…)'; }
  const cb=$('createRoomBtn'); if(cb) cb.disabled=false;
  const jb=$('joinRoomBtn'); if(jb) jb.disabled=false;
  setHostStatus('<span class="spinner"></span>Waiting for your friend to join…');
  setGuestStatus('No room joined yet. Open your friend’s invite link, add your name, and tap join.');
  window.scrollTo({top:0,behavior:'smooth'});
  if(notify&&wasOnline) toast('Left the game. The room is closed.');
}

/* ---------------- Tabs ---------------- */
function switchTab(panelId){
  activeTab=panelId;
  $$('.tab-btn').forEach(b=>b.classList.toggle('active', b.dataset.tab===panelId));
  ['chatPanel','darePanel','adminPanel'].forEach(id=>{
    const el=$(id); if(el) el.classList.toggle('hidden', id!==panelId);
  });
  if(panelId==='chatPanel'){ chatUnread=0; stopChatTitleFlash(); renderChat(); }
}

/* ---------------- Delete my data ---------------- */
function deleteMyData(){
  try{ localStorage.removeItem('pwfDiceColor'); localStorage.removeItem('pwfMusicOn'); }catch(e){}
  try{ sessionStorage.clear(); }catch(e){}
  darePool=[]; renderDareLists();
  chatMessages=[]; chatUnread=0; renderChat();
  wipeCrypto(); linkRoomIdBytes=null; linkSecretBytes=null; rollHistory={};
  const clearIds=['hostName','guestName','soloName','localP2Name','joinLinkInput','newDareText','newDareTextGame','chatInput'];
  clearIds.forEach(id=>{ const el=$(id); if(el) el.value=''; });
  if(state&&gameMode==='online'){ leaveGame(false); }
  else destroyPeer();
  toast('🗑️ Everything stored on this device has been deleted.','success');
  setTimeout(()=>{ try{ location.reload(); }catch(e){} },700);
}

/* ---------------- Wire up UI ---------------- */
function bindUI(){
  $$('.game-choice').forEach(el=>el.addEventListener('click',()=>{
    if(gameMode==='online'&&!isHost&&conn){ toast('Online me host ki chosen game chalegi. 🎮','error'); return; }
    setSelectedGameType(el.dataset.gameType); playSound('click');
  }));
  $('createRoomBtn').addEventListener('click',()=>createRoom(0));
  $('joinRoomBtn').addEventListener('click',()=>joinRoom());
  $('joinLinkInput').addEventListener('keydown',e=>{ if(e.key==='Enter'){ e.preventDefault(); joinRoom(); }});
  $('approveGuestBtn').addEventListener('click',approveGuest);
  $('safetyConfirmChk').addEventListener('change',e=>{ $('approveGuestBtn').disabled=!e.target.checked; });
  $('deleteDataBtn').addEventListener('click',deleteMyData);
  $('rejectGuestBtn').addEventListener('click',()=>rejectGuest());
  $('startOnlineGameBtn').addEventListener('click',startOnlineGameHost);
  $('cancelRoomBtn').addEventListener('click',()=>{
    if(gameMode==='online') sendMsg({t:'JOIN_REJECTED',reason:'Host cancelled the room.'});
    leaveGame(false);
    toast('Room cancelled.');
  });
  $('copyInviteBtn').addEventListener('click',()=>{ if(hasLinkSecret()) copyText(inviteMessage(),'Invite message'); else toast('Create a room first to get your invite link.','error'); });
  $('copyLinkBtn').addEventListener('click',()=>{ if(hasLinkSecret()) copyText(inviteLink(),'Invite link'); else toast('Create a room first to get your invite link.','error'); });
  const cbg=$('copyInviteBtnGame'); if(cbg) cbg.addEventListener('click',()=>{ if(hasLinkSecret()) copyText(inviteMessage(),'Invite message'); else toast('No invite link in this game.','error'); });
  $('playBotBtn').addEventListener('click',()=>startLocalGame('bot'));
  $('playLocalBtn').addEventListener('click',()=>startLocalGame('local'));

  // Dare editor (lobby + game)
  const wireAdd=(inputId,tagId,btnId,kindId)=>{
    const add=()=>{
      const inp=$(inputId); const txt=inp?inp.value:'';
      const tagEl=$(tagId); const kindEl=$(kindId);
      const added=addDareLocal(txt, tagEl?tagEl.value:'fun', kindEl?kindEl.value:'dare');
      if(added&&inp){ inp.value=''; playSound('pop'); toast(added.kind==='truth'?'🤐 Truth added to the library.':'🎯 Dare added to the library.','success'); }
    };
    const b=$(btnId); if(b) b.addEventListener('click',add);
    const inp=$(inputId); if(inp) inp.addEventListener('keydown',e=>{ if(e.key==='Enter'){ e.preventDefault(); add(); }});
  };
  wireAdd('newDareText','newDareTag','addDareBtnLobby','newDareKind');
  wireAdd('newDareTextGame',null,'addDareBtnGame','newDareKindGame');
  $('resetDaresBtnLobby').addEventListener('click',()=>{ resetDaresLocal(true); toast('🗑 Challenge library cleared — players can add their own.'); });
  document.addEventListener('click',e=>{
    const cp=e.target.closest('[data-color-pick]');
    if(cp){ handleColorPick(cp.getAttribute('data-color-group'), cp.getAttribute('data-color-pick')); return; }
    const del=e.target.closest('[data-delete-dare]');
    if(del){ removeDareLocal(del.getAttribute('data-delete-dare')); }
    const tok=e.target.closest('.token.movable');
    if(tok&&state&&state.phase==='move'){
      const p=parseInt(tok.getAttribute('data-token-player'),10);
      const t=parseInt(tok.getAttribute('data-token-idx'),10);
      if(p===state.turn&&state.gameType==='ludo') doMove(p,t);
    }
  });

  // Game controls
  $('rollBtn').addEventListener('click',()=>{ if(state) doRoll(state.turn); });
  $('diceScene').addEventListener('click',()=>{ const rb=$('rollBtn'); if(state&&rb&&!rb.disabled) rb.click(); });
  const _sb=$('settingsBtn');
  if(_sb) _sb.addEventListener('click',e=>{ e.stopPropagation(); document.querySelector('.top-actions').classList.toggle('open'); });
  document.addEventListener('click',e=>{ const ta=document.querySelector('.top-actions'); if(ta&&ta.classList.contains('open')&&!ta.contains(e.target)) ta.classList.remove('open'); });
  $('undoBtn').addEventListener('click',requestUndo);
  $('undoAcceptBtn').addEventListener('click',acceptUndoRequest);
  $('undoRejectBtn').addEventListener('click',rejectUndoRequest);
  const dcs=$('diceColorSelect'); if(dcs) dcs.addEventListener('change',e=>applyDiceColor(e.target.value));
  $('leaveGameBtn').addEventListener('click',()=>{
    const inGame = state && state.winner==null && (state.rngCalls>0 || state.players.some(pl=>pl.tokens.some(t=>state.gameType==='snakes' ? t>0 : t>=0)));
    if(!inGame){ leaveGame(true); return; }
    playSound('pop'); const lm=$('leaveModal'); if(lm) lm.classList.add('open');
  });
  const _clb=$('confirmLeaveBtn'); if(_clb) _clb.addEventListener('click',()=>{ const lm=$('leaveModal'); if(lm) lm.classList.remove('open'); leaveGame(true); });
  const _keb=$('cancelLeaveBtn'); if(_keb) _keb.addEventListener('click',()=>{ const lm=$('leaveModal'); if(lm) lm.classList.remove('open'); });
  const _lm=$('leaveModal'); if(_lm) _lm.addEventListener('click',e=>{ if(e.target===_lm) _lm.classList.remove('open'); });
  $('pauseGameBtn').addEventListener('click',togglePauseLocal);
  $('resumeGameBtn').addEventListener('click',togglePauseLocal);
  const apb=$('adminPauseBtn'); if(apb) apb.addEventListener('click',togglePauseLocal);
  const fpb=$('forcePassBtn'); if(fpb) fpb.addEventListener('click',()=>{
    if(gameMode==='online'&&!isHost){ toast('Host only.','error'); return; }
    if(gameMode==='online') sendMsg({t:'ADMIN_FORCE_PASS'});
    forcePassTurn();
  });
  const kb=$('kickBtn'); if(kb) kb.addEventListener('click',()=>{
    if(gameMode!=='online'||!isHost) return;
    sendMsg({t:'KICKED'});
    toast('⛔ Room closed. Opponent removed.','error');
    setTimeout(()=>leaveGame(false),350);
  });
  const adb=$('adminResolveDareBtn'); if(adb) adb.addEventListener('click',dareAdminClicked);
  $('adminTabShortcutBtn').addEventListener('click',()=>switchTab('adminPanel'));
  $$('.tab-btn').forEach(b=>b.addEventListener('click',()=>switchTab(b.dataset.tab)));

  // Dare modal
  $('dareDoneBtn').addEventListener('click',dareDoneClicked);
  $('setChallengeBtn').addEventListener('click',setChallengeClicked);
  $('customChallengeInput').addEventListener('keydown',e=>{ if(e.key==='Enter'){ e.preventDefault(); setChallengeClicked(); }});
  $('dareSkipBtn').addEventListener('click',dareSkipClicked);
  $('dareConfirmBtn').addEventListener('click',()=>dareConfirmClicked(true));
  $('dareRejectBtn').addEventListener('click',()=>dareConfirmClicked(false));
  $('dareAdminBtn').addEventListener('click',dareAdminClicked);
  $('dareModalCloseBtn').addEventListener('click',()=>{
    if(state&&state.pendingDare){ dareModalDismissedId=state.pendingDare.id; renderDare(); }
  });
  $('reopenDareBtn').addEventListener('click',()=>{ dareModalDismissedId=null; renderDare(); });

  // Win modal
  $('rematchBtn').addEventListener('click',rematchClicked);
  $('winCloseBtn').addEventListener('click',()=>$('winModal').classList.remove('open'));
  $('winLeaveBtn').addEventListener('click',()=>leaveGame(true));

  // Chat
  $('chatForm').addEventListener('submit',e=>{
    e.preventDefault();
    const inp=$('chatInput'); const v=inp.value; inp.value='';
    sendChatText(v); inp.focus();
  });

  // Help / sound
  $('helpBtn').addEventListener('click',()=>$('helpModal').classList.add('open'));
  $('closeHelpBtn').addEventListener('click',()=>$('helpModal').classList.remove('open'));
  $('helpGotItBtn').addEventListener('click',()=>$('helpModal').classList.remove('open'));
  $('helpModal').addEventListener('click',e=>{ if(e.target.id==='helpModal') $('helpModal').classList.remove('open'); });
  $('soundToggleBtn').addEventListener('click',()=>{
    soundOn=!soundOn;
    $('soundToggleBtn').textContent=soundOn?'🔊 Sound':'🔇 Muted';
    if(soundOn) playSound('pop');
  });
  $('musicToggleBtn').addEventListener('click',()=>setMusic(!musicOn));
  document.addEventListener('visibilitychange',()=>{
    if(document.hidden){ stopMusic(); }
    else { if(musicOn) startMusic(); if(activeTab==='chatPanel') stopChatTitleFlash(); }
  });
  window.addEventListener('focus',()=>{ if(activeTab==='chatPanel') stopChatTitleFlash(); });
  document.addEventListener('click',()=>{ ensureAudio(); if(musicOn) startMusic(); },{once:true});
}

/* ---------------- Init ---------------- */
function init(){
  $('boardSvgHolder').innerHTML=buildBoardSVG();
  $('snakesBoardHolder').innerHTML=buildSnakesSVG();
  buildDiceCube();
  setDiceFace(6);
  paintColorChoices();
  updateMusicBtn();
  try{ applyDiceColor(localStorage.getItem('pwfDiceColor')||'classic'); }catch(e){}
  renderDareLists();
  renderLogs();
  bindUI();
  // Private invite link from URL fragment (#r=...&k=...) — never sent to any server.
  try{
    if(parseInviteText(location.href)){
      const jl=$('joinLinkInput'); if(jl) jl.value=location.href;
      setGuestStatus('🔗 Invite link detected.\nAdd your name, then tap Request to Join Room. You will see 4 safety emojis to read to the host — the host must approve you before anything else is shared.');
      toast('🔗 Invite link detected. Add your name and join!');
    } else if(new URLSearchParams(location.search).get('room')){
      setGuestStatus('⚠️ This looks like an old invite link.\nOld room codes no longer work. Please open the new private invite link your host sends you (ending with #r=…&k=…).');
    }
  }catch(e){}
  switchTab('chatPanel');
}
document.addEventListener('DOMContentLoaded',init);