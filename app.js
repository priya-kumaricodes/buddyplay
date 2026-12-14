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
