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
