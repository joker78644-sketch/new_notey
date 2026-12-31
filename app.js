const $=id=>document.getElementById(id);
let folders={},folder='all',tag='箋',editing=null,fq='',fi=0,before=null,side=0,note=null,opened=null,panes=[{},{}],notes={},cur=null,col=null,dl=null,draft=null,sel=null,fs=1.2,chain=Promise.resolve();
const say=t=>{$('msg').textContent=t;$('smsg').textContent=t;$('setmsg').textContent=t};
/* Google 雲端硬碟儲存層 */
const CLIENT_ID='95204730293-4n3k42m4u1k89rs1nemg1s6bqjfidhif.apps.googleusercontent.com';
const API='https://www.googleapis.com/drive/v3/files',UP='https://www.googleapis.com/upload/drive/v3/files',DIR='application/vnd.google-apps.folder';
let token=null,waiting=null,pending=0;
try{const s=JSON.parse(localStorage.getItem('gt'));if(s&&s.exp>Date.now())token=s.v}catch{}
function login(){
  return waiting||=new Promise(done=>{
    const b=document.createElement('button');const hint=localStorage.getItem('hint');b.textContent=hint?'繼續使用':'使用 Google 帳號登入';
    b.style.cssText='position:fixed;left:50%;bottom:calc(90px + env(safe-area-inset-bottom,0px));transform:translateX(-50%);z-index:999;padding:14px 22px;font:inherit;border:0;border-radius:99px;background:var(--accent);color:#fff;box-shadow:0 4px 16px #0004;white-space:nowrap';
    b.onclick=()=>{
      if(!window.google?.accounts)return say('Google 登入元件尚未載入，請稍後再按');
      google.accounts.oauth2.initTokenClient({client_id:CLIENT_ID,...(hint&&{login_hint:hint}),prompt:sessionStorage.getItem('pick')?'select_account':'',scope:'https://www.googleapis.com/auth/drive.file',
        callback:r=>{
          if(!r.access_token||!google.accounts.oauth2.hasGrantedAllScopes(r,'https://www.googleapis.com/auth/drive.file'))return say('請同意雲端硬碟權限後再試');
          token=r.access_token;try{localStorage.setItem('gt',JSON.stringify({v:token,exp:Date.now()+(r.expires_in-60)*1000}))}catch{}
          try{sessionStorage.removeItem('pick')}catch{}b.remove();gone();askNow=null;waiting=null;say('');done();
        },error_callback:()=>say('登入沒有完成，請再按一次')}).requestAccessToken();
    };
    // 正在看或改文件時先不出現（內容已存本機）；回到清單，或按「儲存」時才顯示
    const seen=new MutationObserver(()=>place()),place=()=>b.hidden=!asking&&!$('read').hidden;
    seen.observe($('read'),{attributes:true,attributeFilter:['hidden']});
    askNow=()=>b.hidden=false;gone=()=>seen.disconnect();
    place();document.body.append(b);
  });
}
let askNow=null,gone=null,asking=false;
async function api(url,opt={}){
  for(let i=0;i<3;i++){
    if(!token)await login();
    const r=await fetch(url,{...opt,headers:{...opt.headers,Authorization:'Bearer '+token}});
    if(r.status!==401){if(!r.ok){const j=await r.json().catch(()=>null);throw new Error(r.status+' '+(j?.error?.message||''))}return r}
    token=null;
  }
  throw new Error('Drive 401');
}
const patch=(id,meta,q='')=>api(`${API}/${id}?fields=id${q}`,{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify(meta)});
async function create(meta,content){
  const json={'Content-Type':'application/json'};
  if(content==null)return(await(await api(API+'?fields=id',{method:'POST',headers:json,body:JSON.stringify(meta)})).json()).id;
  const x='sz'+Math.random().toString(36).slice(2);
  const body=`--${x}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(meta)}\r\n--${x}\r\nContent-Type: text/plain; charset=UTF-8\r\n\r\n${content}\r\n--${x}--`;
  return(await(await api(UP+'?uploadType=multipart&fields=id',{method:'POST',headers:{'Content-Type':'multipart/related; boundary='+x},body})).json()).id;
}
function driveStore(){
  let root,posFile=null,positions={},posTimer=null,skinFile={},skin=null;const items={};
  const parent=f=>items[f]?.dir?.id||root;
  async function save(f,name,content,dir,props){
    if(!f.id){f.id=await create({name,parents:[dir],appProperties:props},content);Object.assign(f,{name,content,dir});return}
    if(content!=null&&content!==f.content){await api(`${UP}/${f.id}?uploadType=media`,{method:'PATCH',headers:{'Content-Type':'text/plain; charset=UTF-8'},body:content});f.content=content}
    await patch(f.id,{name,appProperties:props},f.dir===dir?'':`&addParents=${dir}&removeParents=${f.dir}`);
    Object.assign(f,{name,dir});
  }
  async function set(sid,d){
    const it=items[sid]||={},folder=JSON.stringify(d.folder??null);
    const props={sid,folder,ext:d.ext,own:d.own?'1':'0',updated:String(d.updated||Date.now())};
    await save(it.orig||={},`${d.title}.${d.ext}`,d.orig??'',parent(d.folder),{...props,role:'orig'});
    if(d.md!=null)await save(it.md||={},d.title+(d.ext==='md'?'（標註）':'')+'.md',d.md,parent(d.folder),{...props,role:'md'});
    else if(it.md?.id){await patch(it.md.id,{trashed:true});delete it.md}
  }
  async function setFolder(sid,d){
    const it=items[sid]||={},f=it.dir||={},dir=parent(d.folder),props={sid,role:'dir',folder:JSON.stringify(d.folder??null)};
    if(!f.id){f.id=await create({name:d.name,mimeType:DIR,parents:[dir],appProperties:props})}
    else await patch(f.id,{name:d.name,appProperties:props},f.dir===dir?'':`&addParents=${dir}&removeParents=${f.dir}`);
    f.dir=dir;
  }
  async function remove(sid){
    const it=items[sid];if(!it)return;
    for(const k of['orig','md','dir'])if(it[k]?.id)await patch(it[k].id,{trashed:true});
    delete items[sid];
  }
  function savePos(){
    clearTimeout(posTimer);posTimer=setTimeout(async()=>{
      try{posFile||={};await save(posFile,'閱讀位置.json',JSON.stringify(positions),root,{role:'pos'})}catch{}
    },3000);
  }
  async function load(){
    let files=[],page='';
    do{const j=await(await api(`${API}?q=trashed%3Dfalse&pageSize=1000&fields=nextPageToken,files(id,name,parents,appProperties,createdTime)${page&&'&pageToken='+encodeURIComponent(page)}`)).json();files.push(...j.files);page=j.nextPageToken}while(page);
    const rf=files.find(f=>f.appProperties?.role==='root');
    if(rf?.name==='書'+'齋筆記')patch(rf.id,{name:'漢箋'}).catch(()=>{});
    root=rf?.id||await create({name:'漢箋',mimeType:DIR,appProperties:{role:'root'}});
    const sf=files.find(f=>f.name==='外觀設定.json'&&!f.appProperties&&f.parents?.[0]===root);
    if(sf){const c=await(await api(`${API}/${sf.id}?alt=media`)).text();skinFile={id:sf.id,name:sf.name,content:c,dir:root};try{skin=JSON.parse(c)}catch{}}
    const out={},queue=files.filter(f=>f.appProperties&&f.appProperties.role!=='root');
    await Promise.all(Array.from({length:6},async()=>{
      for(let f;f=queue.pop();){
        const p=f.appProperties,dir=f.parents?.[0],text=async()=>(await api(`${API}/${f.id}?alt=media`)).text();
        if(p.role==='pos'){const c=await text();posFile={id:f.id,content:c,dir};positions=JSON.parse(c||'{}');continue}
        const it=items[p.sid]||={},d=out[p.sid]||={},folder=JSON.parse(p.folder);
        if(folder!=null)d.folder=folder;
        if(p.role==='dir'){it.dir={id:f.id,dir};Object.assign(d,{type:'folder',name:f.name,created:Date.parse(f.createdTime)});continue}
        const content=await text();it[p.role]={id:f.id,name:f.name,content,dir};
        Object.assign(d,{ext:p.ext,own:p.own==='1',updated:+p.updated});
        if(p.role==='orig'){d.created=Date.parse(f.createdTime);d.orig=content;d.title=f.name.replace(/\.[^.]*$/,'')}else d.md=content;
      }
    }));
    for(const[k,d]of Object.entries(out))if(d.type!=='folder'){if(d.orig==null)delete out[k];else d.md??=null}
    Object.assign(out,positions);
    return out;
  }
  const track=p=>{pending++;return p.finally(()=>pending--)};
  return{
    getSkin:()=>skin,
    setSkin:v=>track(save(skinFile,'外觀設定.json',JSON.stringify(v),root)),
    doc:sid=>({
      set:d=>{if(d.type==='pos'){positions[sid]=d;savePos();return Promise.resolve()}return track(d.type==='folder'?setFolder(sid,d):set(sid,d))},
      delete:()=>{if(positions[sid]){delete positions[sid];savePos()}return track(remove(sid))}
    }),
    onSnapshot:(ok,fail)=>load().then(o=>ok({docs:Object.entries(o).map(([id,v])=>({id,data:()=>v}))})).catch(e=>{console.error(e);fail(e)})
  };
}
addEventListener('beforeunload',e=>{if(pending&&!kept)e.preventDefault()}); // 本機存不下時才詢問

const calm=matchMedia('(prefers-reduced-motion: reduce)').matches;
function slide(el,d=1){if(!calm)el.animate([{opacity:0,transform:`translateX(${d*36}px)`},{opacity:1,transform:'none'}],{duration:300,easing:'cubic-bezier(.2,.7,.2,1)'})}
let way=1;
const view=(v,d=1)=>{const was=$(v).hidden;['list','read','pick'].forEach(x=>$(x).hidden=x!==v);if(was&&v!=='read')slide($(v),d);if(v!=='read'){$('side').hidden=true;window.leaveSplit?.()}};

// 文字檔格式：〔夾注〕與 ==顏色:重點==
const NOTE=/\{\{(箋|說|論):([^}]*)\}\}/g,N='\uE000';
function parse(src){
  const ns=[];src=src.replace(NOTE,(_,t,x)=>{ns.push({t,x:x.replaceAll('<br>','\n')});return N});
  const s=Array.from(src),pair=new Set(),st={'〔':[],'（':[]},close={'〕':'〔','）':'（'};
  s.forEach((c,i)=>{if(st[c])st[c].push(i);else if(close[c]&&st[close[c]].length){pair.add(st[close[c]].pop());pair.add(i)}});
  const out=[],open=new Set();let a=0,h=0;
  for(let i=0;i<s.length;i++){
    const c=s[i];
    if(c==='{'){const m=s.slice(i,i+24).join('').match(/^\{\{(\/?)連:([a-z0-9]+)\}\}/);if(m){open[m[1]?'delete':'add'](m[2]);i+=m[0].length-1;continue}}
    if(pair.has(i)){a+=st[c]?1:-1;continue}
    if(c==='='&&s[i+1]==='='){
      if(h){h=0;i++;continue}
      const n=/[1-5]/.test(s[i+2])&&s[i+3]===':';
      let j=i+2;while(j<s.length&&s[j]!=='\n'&&!(s[j]==='='&&s[j+1]==='='))j++;
      if(s[j]==='='){h=n?+s[i+2]:1;i+=n?3:1;continue}
    }
    if(c==='\n')h=0;
    if(c!=='\r')out.push({c,a:a>0,h,l:[...open].sort().join(' '),n:c===N?ns.shift():null});
  }
  return out;
}
function serialize(ch){
  let r='',a=false,h=0,l=[];
  for(const x of [...ch,{c:'',a:false,h:0}]){
    const na=x.c==='\n'?false:x.a,nh=x.c==='\n'?0:x.h,nl=x.l?x.l.split(' '):[];
    for(const i of l)if(!nl.includes(i))r+='{{/連:'+i+'}}';
    for(const i of nl)if(!l.includes(i))r+='{{連:'+i+'}}';
    l=nl;
    if(h&&h!==nh){r+='==';h=0}
    if(a&&!na){r+='〕';a=false}
    if(!a&&na){r+='〔';a=true}
    if(!h&&nh){r+='=='+nh+':';h=nh}
    r+=x.n?'{{'+x.n.t+':'+x.n.x.replaceAll('}','｝').replaceAll('\n','<br>')+'}}':x.c;
  }
  return r;
}

function render(){
  const n=notes[cur];if(!n)return view('list');
  queueMicrotask(()=>window.peerSync?.());
  $('name').textContent=n.title;
  const ch=parse(body(n)),box=$('text'),live=liveIds();box.textContent='';sel=null;
  find(ch,fq).forEach((m,x)=>m.forEach(i=>ch[i].f=x===fi?2:1));
  let i=0;
  if(edit&&direct()){flat(ch,box,live);return}
  const at=note?note.pos:Math.min(panes[side].pos||0,ch.length);
  while(i<=ch.length){
    let e=i;while(e<ch.length&&ch[e].c!=='\n')e++;
    const p=document.createElement('p');p.dataset.e=e;
    let k=i;
    if(n.ext==='md'&&!edit){
      const m=ch.slice(i,e).map(x=>x.c).join('').match(/^(#{1,6} |> |[-*] )/);
      if(m){k+=m[0].length;if(m[0][0]==='#')p.className='h';else if(m[0][0]==='>')p.className='q';else p.append('・')}
    }
    const pos=at>=i&&at<k?k:at;
    const cursor=()=>{
      if(note){p.append(editable());return}
      const c=document.createElement('span');c.className='caret';p.append(c);
    };
    while(k<e){
      if(k===pos){cursor();if(note&&!note.fresh){k++;continue}}
      if(ch[k].n){const q=document.createElement('span');q.className='n';q.dataset.at=k;q.textContent='（'+ch[k].n.t+'）'+ch[k].n.x;p.append(q);k++;continue}
      let j=k+1;while(j<e&&j!==pos&&!ch[j].n&&ch[j].a===ch[k].a&&ch[j].h===ch[k].h&&ch[j].f===ch[k].f&&ch[j].l===ch[k].l)j++;
      const sp=document.createElement('span');
      sp.dataset.s=k;sp.textContent=ch.slice(k,j).map(x=>x.c).join('');
      sp.className=(ch[k].a?'a ':'')+(ch[k].h?'c'+ch[k].h:'')+(ch[k].f===2?' f f2':ch[k].f?' f':'');
      mark(sp,ch[k].l,live);p.append(sp);k=j;
    }
    if(pos===e)cursor();
    box.append(p);i=e+1;
  }
}
function editable(){
  const w=document.createElement('span'),l=document.createElement('span'),t=document.createElement('span');
  w.className='n';l.textContent='（'+note.t+'）';l.id='nlabel';t.id='ninput';t.contentEditable='plaintext-only';t.textContent=note.x;
  w.append(l,t);return w;
}
function startNote(){
  const ch=parse(body(notes[cur]));
  const pos=sel?sel[1]:Math.min(panes[side].pos||0,ch.length),old=ch[pos]?.n;
  note={pos,t:old?old.t:'箋',x:old?old.x:'',fresh:!old};
  getSelection().removeAllRanges();$('text').classList.remove('nonote');noteLabel();
  render();setTag(note.t);$('bar').hidden=true;$('nbar').hidden=false;
  const t=$('ninput');t.focus({preventScroll:true});getSelection().selectAllChildren(t);getSelection().collapseToEnd();
  t.scrollIntoView({block:'center',behavior:calm?'auto':'smooth'});
}
function finishNote(keep){
  if(!note)return;
  const{pos,t,fresh}=note,x=$('ninput').innerText.trim();note=null;
  $('nbar').hidden=true;$('bar').hidden=false;
  if(!keep)return render();
  const ch=parse(body(notes[cur])),prev=ch[pos-1];
  if(fresh&&!x)return render();
  if(fresh)ch.splice(pos,0,{c:N,n:{t,x},a:!!prev?.a,h:prev?.h||0,l:common(prev,ch[pos])});
  else if(x)ch[pos].n={t,x};else ch.splice(pos,1);
  panes[side].pos=x?pos+1:pos;commit(ch);
}
function setTag(t){
  if(note){note.t=t;$('nlabel').textContent='（'+t+'）'}
  [...$('nbar').children].forEach(b=>b.className=b.textContent===t?'on':'');
}
[['箋',()=>setTag('箋')],['說',()=>setTag('說')],['論',()=>setTag('論')],['完成',()=>finishNote(true)],['取消',()=>finishNote(false)]].forEach(([label,f])=>{
  const b=document.createElement('button');b.textContent=label;b.onpointerdown=e=>e.preventDefault();b.onclick=f;$('nbar').append(b);
});
// 點一下原文，游標就移到那裡
$('text').onclick=e=>{
  const lk=getSelection().isCollapsed&&e.target.closest('.lk');if(lk)showLinks(lk.dataset.l);
  if(note||(edit&&direct())||!getSelection().isCollapsed)return;
  let pos;
  const q=e.target.closest('.n');
  if(q)pos=+q.dataset.at;
  else{
    const c=document.caretPositionFromPoint?.(e.clientX,e.clientY),r=c?null:document.caretRangeFromPoint?.(e.clientX,e.clientY);
    const node=c?c.offsetNode:r?.startContainer,off=c?c.offset:r?.startOffset,sp=node?.parentElement;
    if(sp?.dataset.s!==undefined)pos=+sp.dataset.s+Array.from(node.data.slice(0,off)).length;
    else{const p=e.target.closest('p');if(!p)return;pos=+p.dataset.e}
  }
  panes[side].pos=pos;sel=null;render();
};
// 寫筆記時按了其他按鈕，先存起來
$('read').addEventListener('click',e=>{if(note&&e.target.closest('button,label')&&!e.target.closest('#nbar'))finishNote(true)},true);

// 記住最後一次選取範圍
document.addEventListener('selectionchange',()=>{
  const s=getSelection();if(!s.rangeCount)return;
  if(s.isCollapsed){if($('text').contains(s.anchorNode))sel=null;return}
  const r=s.getRangeAt(0);if(!r.intersectsNode($('text')))return;
  let a=null,b=null;
  $('text').querySelectorAll('span[data-s]').forEach(sp=>{
    if(!r.intersectsNode(sp))return;
    const t=sp.firstChild,len=t.length;
    const from=r.startContainer===t?r.startOffset:0,to=r.endContainer===t?r.endOffset:len;
    if(to<=from)return;
    const base=+sp.dataset.s,cp=o=>Array.from(t.data.slice(0,o)).length;
    if(a===null)a=base+cp(from);b=base+cp(to);
  });
  if(a!==null)sel=[a,b];
});
const body=n=>n.md??n.orig;
function commit(ch){const n=notes[cur];n.md=serialize(ch);getSelection().removeAllRanges();say('');render();put(cur)}
// 整段選取都已是該樣式就取消，否則套用
function toggleMark(key,val,off){
  if(!sel)return say('請先反白文字');
  const ch=parse(body(notes[cur])),part=ch.slice(...sel);
  const same=part.filter(x=>!x.n&&x.c!=='\n').every(x=>x[key]===val);
  part.forEach(x=>{if(x.c!=='\n')x[key]=same?off:val});
  commit(ch);
}
function btn(label,f,cls,aria){
  const b=document.createElement('button');b.innerHTML=label;b.title=aria||'';if(cls)b.className=cls;if(aria)b.ariaLabel=aria;
  b.onpointerdown=e=>e.preventDefault();b.onclick=f;$('bar').append(b);return b;
}
let hl=0; // 不儲存：每次開啟都要重新選色
const pal=document.createElement('div');pal.id='pal';pal.hidden=true;$('bar').append(pal);
['黃','綠','藍','粉','紫'].forEach((c,i)=>{
  const d=document.createElement('button');d.className='c'+(i+1);d.ariaLabel=d.title=c+'色';
  d.onpointerdown=e=>e.preventDefault();
  d.onclick=()=>{hl=i+1;marker.style.setProperty('--pen',`var(--h${hl})`);[...pal.children].forEach(x=>x.classList.toggle('on',x===d));pal.hidden=true;say('')};
  pal.append(d);
});
const marker=btn('<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path style="fill:var(--pen,none)" d="M9 11l7-7 4 4-7 7H9z"/><path d="M9 15l-3 3h5l2-3"/><path style="stroke:var(--pen,currentColor);stroke-width:3" d="M4 21.5h16"/></svg>',()=>{
  if(sel&&hl){pal.hidden=true;return toggleMark('h',hl,0)}
  pal.hidden=sel?false:!pal.hidden;
},'','螢光筆');
btn('〔注〕',()=>toggleMark('a',true,false),'','夾注');
btn('<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 4h16v12H10l-6 5z"/><path d="M8 9h8M8 12h5"/></svg>',startNote,'','筆記');
const ebtn=btn('<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16zM13 7l4 4"/></svg>',()=>edit?stopEdit():startEdit(),'','編輯');
ebtn.id='ebtn';
const comp=document.createElement('div'),bufEl=document.createElement('textarea'),go=document.createElement('button');
comp.id='compose';comp.hidden=true;bufEl.id='buf';bufEl.rows=2;bufEl.placeholder='在此打字，按「輸入」貼到游標處';go.textContent='輸入';
go.onpointerdown=e=>e.preventDefault();go.onclick=()=>insertBuf();
bufEl.onkeydown=e=>{if(e.key==='Enter'&&(e.ctrlKey||e.metaKey)){e.preventDefault();insertBuf()}};
comp.append(bufEl,go);$('bar').prepend(comp);
const zbox=document.createElement('div'),range=document.createElement('input');
zbox.id='zbox';zbox.hidden=true;
Object.assign(range,{type:'range',min:.9,max:2,step:.05,value:fs,ariaLabel:'字體大小'});
range.oninput=()=>{fs=+range.value;$('text').style.setProperty('--fs',fs+'rem')};
zbox.append(range);$('bar').append(zbox);
const zbtn=btn('<span style="font-size:.8em">A</span><span style="font-size:1.3em">A</span>',()=>{pal.hidden=true;zbox.hidden=!zbox.hidden},'','字體大小');
document.addEventListener('pointerdown',e=>{if(!zbox.contains(e.target)&&!zbtn.contains(e.target))zbox.hidden=true});

// 同資料夾文件側邊選單
function drawFiles(id){
  const f=notes[id].folder,box=$('drawer');
  $('side').hidden=!folders[f];$('side').classList.remove('open');box.textContent='';
  if(!folders[f])return;
  const head=document.createElement('strong');head.textContent=folders[f].name;box.append(head);
  Object.keys(notes).filter(i=>notes[i].folder===f).sort((a,b)=>notes[a].title.localeCompare(notes[b].title,'zh-Hant',{numeric:true})).forEach(i=>{
    const b=document.createElement('button');b.className='item'+(i===id?' cur':'');b.textContent=notes[i].title;
    b.onclick=()=>{$('side').classList.remove('open');if(i===cur)return;panes[side]={};showDoc(i)};
    box.append(b);
  });
}
$('ham').onclick=()=>$('side').classList.toggle('open');
document.addEventListener('click',e=>{if(!e.target.closest('#side'))$('side').classList.remove('open')});

// 尋找與替換：只比對正文（含夾注），不含筆記
function find(ch,q){
  const t=Array.from(q),idx=[],out=[];if(!t.length)return out;
  ch.forEach((x,i)=>{if(!x.n)idx.push(i)});
  for(let i=0;i+t.length<=idx.length;){
    if(t.every((c,k)=>ch[idx[i+k]].c===c)){out.push(idx.slice(i,i+t.length));i+=t.length}else i++;
  }
  return out;
}
function show(step){
  const total=find(parse(body(notes[cur])),fq).length;
  fi=total?(fi+step+total)%total:0;
  if(total){$('text').classList.remove('noann');toggleLabel()}
  render();
  $('fmsg').textContent=!fq?'':total?`共找到 ${total} 處，目前第 ${fi+1} 處`:'找不到符合的內容';
  $('text').querySelector('.f2')?.scrollIntoView({block:'center',behavior:calm?'auto':'smooth'});
}
function search(){fq=$('fq').value;fi=0;show(0)}
function replace(all){
  if(fq!==$('fq').value)search();
  const n=notes[cur],ch=parse(body(n)),m=find(ch,fq);
  if(!m.length)return show(0);
  const to=Array.from($('fr').value),list=all?m:[m[fi]];
  before={id:cur,md:n.md};
  [...list].reverse().forEach(hit=>{
    const style=ch[hit[0]];
    [...hit].reverse().forEach(i=>ch.splice(i,1));
    ch.splice(hit[0],0,...to.map(c=>({c,a:style.a,h:style.h,l:style.l})));
  });
  commit(ch);$('undo').hidden=false;show(0);
  $('fmsg').textContent=`已替換 ${list.length} 處。`+$('fmsg').textContent;
}
function closeFind(){fq='';before=null;$('fbox').hidden=true;$('undo').hidden=true;$('fq').value=$('fr').value=$('fmsg').textContent=''}
$('fopen').onclick=()=>{$('fbox').hidden=false;$('fq').focus()};
$('fclose').onclick=()=>{closeFind();render()};
$('fgo').onclick=search;
$('fq').onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing)search()};
$('fprev').onclick=()=>fq===$('fq').value?show(-1):search();
$('fnext').onclick=()=>fq===$('fq').value?show(1):search();
$('rone').onclick=()=>replace(false);
$('rall').onclick=()=>replace(true);
$('undo').onclick=()=>{
  if(before?.id!==cur)return;
  notes[cur].md=before.md;before=null;$('undo').hidden=true;put(cur);show(0);
  $('fmsg').textContent='已復原上一次替換。';
};

// 資料夾
const home=()=>folders[folder]?folder:'';
const parentOf=x=>folders[x.folder]?x.folder:'';
const inside=(x,id)=>{for(let k=0;x&&folders[x]&&k<30;k++,x=folders[x].folder)if(x===id)return true;return false};
const path=id=>{const a=[];for(let k=0;folders[id]&&k<30;k++,id=folders[id].folder)a.unshift(folders[id].name);return a.join('／')};
let fails=0;
// 尚未寫上雲端的內容先留一份在本機，關掉頁面也不遺失，下次開啟自動補存
let unsent={},kept=true;try{unsent=JSON.parse(localStorage.getItem('unsent'))||{}}catch{}
function keep(){try{localStorage.setItem('unsent',JSON.stringify(unsent));kept=true}catch{kept=false}}
const write=(id,d)=>{
  if(!col)return say('目前無法雲端儲存，離開頁面前請先把內容複製起來');
  const n=Date.now()+Math.random();if(d?.type!=='pos'){unsent[id]={d,n};keep()}
  chain=chain.then(()=>d?col.doc(id).set(d):col.doc(id).delete()).then(()=>{if(unsent[id]?.n===n){delete unsent[id];keep()}}).catch(()=>{fails++;say('儲存失敗，下次開啟會再試')});
};
$('fadd').onclick=()=>{
  const name=$('fname').value.trim();if(!name)return say('請先輸入資料夾名稱');
  const id=newId();folders[id]={type:'folder',name,folder:home()};write(id,folders[id]);$('fname').value='';say('');list();
};
let pos={},timers={};
try{pos=JSON.parse(localStorage.getItem('pos'))||{}}catch{}
function flushPos(id){
  if(!timers[id])return;clearTimeout(timers[id]);delete timers[id];
  if(col&&notes[id])write('pos_'+id,{type:'pos',...pos[id]});
}
addEventListener('scroll',()=>{
  if($('read').hidden||note||edit||!notes[cur])return;
  const top=$('top').offsetHeight,ps=[...$('text').children];
  let i=ps.findIndex(x=>x.getBoundingClientRect().bottom>top),r=0;
  if(sy()<10||i<0)i=0;else{const b=ps[i].getBoundingClientRect();r=Math.max(0,(top-b.top)/b.height)}
  const id=cur;pos[id]={p:i,r,t:Date.now()};
  try{localStorage.setItem('pos',JSON.stringify(pos))}catch{}
  clearTimeout(timers[id]);timers[id]=setTimeout(()=>flushPos(id),1200);
},{passive:true,capture:true});
document.addEventListener('visibilitychange',()=>{if(document.hidden)Object.keys(timers).forEach(flushPos)});
function restore(id){
  const m=pos[id],x=m&&$('text').children[m.p];
  if(!x||(!m.p&&!m.r))return sto(0);
  const b=x.getBoundingClientRect();sto(sy()+b.top-$('top').offsetHeight+m.r*b.height);
}
/* 開啟與閱讀時間：和閱讀位置存在一起，鍵名 s.代號 */
const stat=id=>pos['s.'+id]||={open:0,sec:0,t:0};
function saveStat(id,cloud){
  const s=stat(id);s.t=Date.now();
  try{localStorage.setItem('pos',JSON.stringify(pos))}catch{}
  if(cloud&&col)write('pos_s.'+id,{type:'pos',...s});
}
let acted=Date.now();
['pointerdown','keydown','input','scroll','touchmove','wheel'].forEach(e=>addEventListener(e,()=>acted=Date.now(),{passive:true,capture:true}));
// 每 10 秒累計一次；畫面隱藏或 3 分鐘沒動作就不算
setInterval(()=>{
  if($('read').hidden||document.hidden||!notes[cur]||Date.now()-acted>180000)return;
  const s=stat(cur);s.sec+=10;if(edit)s.esec=(s.esec||0)+10;saveStat(cur,s.sec%60===0);
},10000);
document.addEventListener('visibilitychange',()=>{if(document.hidden&&notes[cur]&&!$('read').hidden)saveStat(cur,true)});
const when=t=>t?new Date(t).toLocaleString('zh-TW',{year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}):'尚無紀錄';
const span=s=>s<60?'不到 1 分鐘':(s>=3600?Math.floor(s/3600)+' 小時 ':'')+Math.floor(s%3600/60)+' 分鐘';
const count=n=>parse(body(n)).filter(x=>!x.n&&x.c.trim()).length;
function details(id,isDir){
  const item=isDir?folders[id]:notes[id],docs=isDir?Object.keys(notes).filter(i=>inside(notes[i].folder,id)):[id];
  const made=parseInt(id.slice(0,-4),36),sum=f=>docs.reduce((a,i)=>a+f(i),0);
  return[...(isDir?[['文件數',docs.length+' 份']]:[]),
    ['建立時間',when(item.created||(made>16e11&&made<=Date.now()?made:0))],
    ['最後編輯時間',when(Math.max(0,...docs.map(i=>notes[i].updated||0)))],
    ['上次開啟時間',when(pos['s.'+id]?.open)],
    ['總閱讀時間',span(sum(i=>pos['s.'+i]?.sec||0))],
    ['總文字量',sum(i=>count(notes[i])).toLocaleString('zh-TW')+' 字']];
}
function showDoc(id){
  stat(id).open=Date.now();saveStat(id,true);acted=Date.now();
  if(id!==cur)$('buf').value='';stopEdit();
  if(panes[side].pos==null&&pos[id]?.p){
    const t=parse(body(notes[id]));let i=0,left=pos[id].p;
    while(i<t.length&&left){if(t[i].c==='\n')left--;i++}
    panes[side].pos=i;
  }
  cur=panes[side].id=id;note=null;$('nbar').hidden=true;$('bar').hidden=false;closeFind();
  view('read');if(touchUI)showStats(false);render();drawFiles(id);restore(id);slide($('text'),way);slide($('name'),way);way=1;
}
function openNote(id){side=0;panes=[{},{}];showDoc(id)}
function picker(){
  const box=$('picks');box.textContent='';
  Object.keys(notes).sort((x,y)=>notes[y].updated-notes[x].updated).forEach(id=>{
    const b=document.createElement('button'),f=document.createElement('small');b.className='item';
    b.textContent=notes[id].title;f.textContent=folders[notes[id].folder]?.name||'';b.append(f);
    b.onclick=()=>{panes[side]={};showDoc(id)};box.append(b);
  });
  view('pick');scrollTo(0,0);
}
function flip(to){
  if(to===side)return;
  stopEdit();
  if(!$('read').hidden)panes[side].y=sy();
  side=to;way=to?1:-1;getSelection().removeAllRanges();sel=null;
  const pane=panes[side];
  if(!notes[pane.id])return picker();
  showDoc(pane.id);if(pane.y!=null)sto(pane.y);
}
addEventListener('keydown',e=>{
  if(($('read').hidden&&$('pick').hidden)||note||e.altKey||e.metaKey||e.target.closest?.('input,textarea,select,[contenteditable]'))return;
  const d=e.key==='ArrowRight'?1:e.key==='ArrowLeft'?-1:0;
  if(!d)return;
  if(e.ctrlKey){e.preventDefault();wide()?step(d):flip(d>0?1:0)}
  else if(!e.shiftKey&&!$('read').hidden){e.preventDefault();moveCaret(d)}
});
// 游標每按一次移一格，略過隱藏內容與 md 行首記號
function moveCaret(d){
  const n=notes[cur],ch=parse(body(n)),cls=$('text').classList;
  const hidden=x=>x&&(x.n?cls.contains('nonote'):x.a&&cls.contains('noann'));
  const inPrefix=p=>{
    if(n.ext!=='md')return false;
    let i=p;while(i>0&&ch[i-1].c!=='\n')i--;
    const m=ch.slice(i,i+8).map(x=>x.c).join('').match(/^(#{1,6} |> |[-*] )/);
    return !!m&&p<i+m[0].length;
  };
  let p=Math.min(panes[side].pos||0,ch.length);
  do{p+=d}while(p>0&&p<ch.length&&(hidden(ch[d>0?p-1:p])||inPrefix(p)));
  panes[side].pos=Math.max(0,Math.min(ch.length,p));
  getSelection().removeAllRanges();sel=null;render();
  $('text').querySelector('.caret')?.scrollIntoView({block:'nearest',behavior:calm?'auto':'smooth'});
}
// 右滑到駢頁，左滑回原頁
let touch=null;
addEventListener('touchstart',e=>{
  const t=e.touches[0];
  touch=e.touches.length>1||e.target.closest('input,textarea,select,#bar,#nbar,#top>.row,#side,#links,#chooser,[contenteditable]')?null:[t.clientX,t.clientY,Date.now()];
},{passive:true});
addEventListener('touchend',e=>{
  if(!touch||($('read').hidden&&$('pick').hidden)||note||String(getSelection()))return;
  const t=e.changedTouches[0],dx=t.clientX-touch[0],dy=t.clientY-touch[1];
  if(Math.abs(dx)>70&&Math.abs(dx)>2*Math.abs(dy)&&Date.now()-touch[2]<600)flip(dx<0?1:0);
},{passive:true});

// 日夜模式
function theme(t){
  if(t)document.documentElement.dataset.theme=t;
  const now=t||(matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light');
  document.querySelectorAll('[data-t]').forEach(b=>b.className=b.dataset.t===now?'on':'');
  if(t)try{localStorage.setItem('theme',t)}catch{}
}
document.addEventListener('click',e=>{
  const m=$('themes');
  if(e.target.closest('.skin'))return m.hidden=!m.hidden;
  const b=e.target.closest('button[data-t]');
  if(b)theme(b.dataset.t);
  m.hidden=true;
});
let saved=null;try{saved=localStorage.getItem('theme')}catch{}
theme(saved);

// 舊版資料：有螢光標記者拆成乾淨原文與標註版
function upgrade(n){
  if(n.orig!==undefined)return n;
  const{text,...rest}=n,marked=/==[1-5]:/.test(text);
  return{...rest,folder:'',orig:marked?text.replace(/==[1-5]:|==/g,''):text,md:marked?text:null};
}

function put(id){const d={...notes[id],updated:Date.now()};notes[id]=d;write(id,d)}
const el=(tag,text,f)=>{const x=document.createElement(tag);x.textContent=text;if(f)x.onclick=f;return x};
function row(id,isDir){
  const item=isDir?folders[id]:notes[id],key=isDir?'name':'title';
  const line=el('div',''),more=el('div',''),sub=el('div','');line.className='line';more.className='row more';sub.className='row more';
  const main=el('button',(isDir?'📁 ':'')+item[key],()=>{if(isDir){stat(id).open=Date.now();saveStat(id,true);folder=id;opened=null;$('find').value='';list();slide($('items'))}else openNote(id)});main.className='item';
  const info=el('div','');info.className='info';
  const fill=()=>{info.textContent='';details(id,isDir).forEach(([k,v])=>info.append(el('div',k+'：'+v)))};
  if(opened===id)fill();
  more.hidden=sub.hidden=opened!==id;
  const dots=el('button','⋯',()=>{opened=more.hidden?id:null;more.hidden=!more.hidden;sub.hidden=more.hidden;sub.textContent='';if(!more.hidden)fill()});dots.ariaLabel='更多操作';
  const store=()=>{write(id,item);list()};
  more.append(el('button','重新命名',()=>{
    const input=el('input','');input.value=item[key];input.ariaLabel='新名稱';
    sub.textContent='';sub.append(input,el('button','確定',()=>{const v=input.value.trim();if(v){item[key]=v;store()}}));input.focus();
  }),el('button','移動',()=>{
    sub.textContent='';sub.append(el('span','移到：'));
    [['','最外層'],...Object.keys(folders).map(f=>[f,path(f)])].forEach(([to,name])=>{
      if(to===parentOf(item)||(isDir&&inside(to,id)))return;
      sub.append(el('button',name,()=>{item.folder=to;store()}));
    });
    if(sub.children.length===1)sub.append(el('span','沒有其他位置，請先新增資料夾'));
  }));
  const del=el('button','刪除',()=>{
    if(del.textContent==='刪除')return del.textContent=isDir?'確認刪除（內容移到上一層）':'確認刪除';
    if(isDir){
      for(const all of [folders,notes])for(const[i,x]of Object.entries(all))if(x.folder===id){x.folder=parentOf(item);write(i,x)}
      delete folders[id];
    }else delete notes[id];
    write(id,null);list();
  });
  more.append(del,info);line.append(main,dots,more,sub);$('items').append(line);
}
function list(){
  const here=home(),q=$('find').value.trim(),crumb=$('folders');crumb.textContent='';$('items').textContent='';
  if(here)crumb.append(el('button','← 上一層',()=>{folder=parentOf(folders[here]);list();slide($('items'),-1)}),el('strong','📁 '+path(here)));
  if(!q)Object.keys(folders).filter(i=>parentOf(folders[i])===here).sort((a,b)=>folders[a].name.localeCompare(folders[b].name,'zh-Hant',{numeric:true})).forEach(i=>row(i,true));
  Object.keys(notes).filter(i=>q?(!here||inside(notes[i].folder,here))&&(notes[i].title+body(notes[i]).replace(/\{\{\/?連:[a-z0-9]+\}\}/g,'')).includes(q):parentOf(notes[i])===here)
    .sort((x,y)=>notes[y].updated-notes[x].updated).forEach(i=>row(i,false));
  if(!$('items').children.length)$('items').textContent=q?'找不到符合的文件':'這裡還沒有文件，可以新增或上傳。';
}
const newId=()=>Date.now().toString(36)+Math.random().toString(36).slice(2,6);
$('new').onclick=()=>{
  const id=newId();notes[id]={title:'未命名',ext:'txt',orig:'',md:null,folder:home(),own:true};
  put(id);openNote(id);startEdit();
};

// 原頁編輯：手機直接打字；電腦在下方暫存框打字，按「輸入」貼上
const touchUI=matchMedia('(pointer: coarse)').matches;
let edit=false,saveT=null,novel=false;
const direct=()=>touchUI||novel;
// 自建檔：純文字存 txt，有螢光筆或筆記才另存 md；上傳檔：原檔不動
function saveText(id,raw){
  const n=notes[id];if(!n||raw===serialize(parse(body(n))))return;
  if(n.own){const plain=raw.replace(NOTE,'').replace(/\{\{\/?連:[a-z0-9]+\}\}/g,'').replace(/==[1-5]:|==/g,'');n.orig=plain;n.md=plain===raw?null:raw}else n.md=raw;
  put(id);
}
function readDom(){
  const out=[];
  const walk=(el,a,h,l='')=>{for(const x of el.childNodes){
    if(x.nodeType===3){for(const c of x.data)if(c!=='\r'&&c!==N)out.push({c,a:a&&c!=='\n',h:c==='\n'?0:h,l})}
    else if(x.nodeName==='BR'){if(x.id!=='end')out.push({c:'\n',a:false,h:0})}
    else if(x.dataset.note)out.push({c:N,n:JSON.parse(x.dataset.note),a,h,l:x.dataset.l||''});
    else{
      if(/^(DIV|P)$/.test(x.nodeName)&&out.length)out.push({c:'\n',a:false,h:0});
      const m=x.className.match(/c([1-5])/);walk(x,a||x.classList.contains('a'),m?+m[1]:h,x.dataset.l||l);
    }
  }};
  walk($('text'),false,0);return out;
}
function sync(){
  clearTimeout(saveT);if(!edit||!notes[cur])return;
  if(direct())saveText(cur,serialize(readDom()));
  const t=$('name').innerText.trim()||'未命名';
  if(t!==notes[cur].title){notes[cur].title=t;put(cur)}
  freshStats();
}
const later=()=>{clearTimeout(saveT);saveT=setTimeout(sync,800)};
$('text').addEventListener('input',later);$('name').addEventListener('input',later);
$('name').onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();$('name').blur()}};
document.addEventListener('visibilitychange',()=>{if(document.hidden)sync()});
function flat(ch,box,live){
  for(let k=0;k<ch.length;){
    const x=ch[k],sp=document.createElement('span');
    if(x.n){sp.className='n';sp.contentEditable='false';sp.dataset.note=JSON.stringify(x.n);sp.dataset.l=x.l;sp.textContent='（'+x.n.t+'）'+x.n.x;k++}
    else{
      let j=k;while(j<ch.length&&!ch[j].n&&ch[j].a===x.a&&ch[j].h===x.h&&ch[j].l===x.l)j++;
      sp.className=(x.a?'a ':'')+(x.h?'c'+x.h:'');sp.textContent=ch.slice(k,j).map(y=>y.c).join('');mark(sp,x.l,live);k=j;
    }
    box.append(sp);
  }
  const end=document.createElement('br');end.id='end';box.append(end);
}
function placeCaret(pos,stay){
  const box=$('text');let left=pos;box.focus({preventScroll:true});
  for(const sp of box.children){
    const len=sp.dataset.note?1:Array.from(sp.textContent).length;
    if(sp.id!=='end'&&!sp.dataset.note&&left<=len){
      getSelection().collapse(sp.firstChild,Array.from(sp.textContent).slice(0,left).join('').length);
      if(!stay)sp.scrollIntoView({block:'nearest',behavior:calm?'auto':'smooth'});return;
    }
    left-=len;
  }
  getSelection().collapse(box,box.childNodes.length-1);
}
function setEdit(on){
  if(on&&touchUI)showStats(false);
  edit=on;$('read').classList.toggle('typing',on&&direct());$('text').classList.toggle('editing',on);
  if(on)$('name').contentEditable='plaintext-only';else $('name').removeAttribute('contenteditable');
  if(on&&direct())$('text').contentEditable='plaintext-only';else $('text').removeAttribute('contenteditable');
  $('compose').hidden=!on||direct();ebtn.className=on&&!novel?'on':'';savebtn.hidden=!on;$('nvbtn').classList.toggle('on',on&&novel);
}
function startEdit(){
  finishNote(true);closeFind();const y=sy(),pos=panes[side].pos||0;
  setEdit(true);render();sto(y);
  if(direct())placeCaret(pos);else $('buf').focus();
}
function stopEdit(){if(!edit)return;sync();if(novel)panes[side].pos=domPos();setEdit(false);novel=false;getSelection().removeAllRanges();render()}
function insertBuf(){
  const v=$('buf').value;if(!v)return;
  const ch=parse(body(notes[cur]));
  const[a,b]=sel||[Math.min(panes[side].pos||0,ch.length),Math.min(panes[side].pos||0,ch.length)];
  const pad='　'.repeat(lineInfo(ch,a)[1]),add=parse(v.replace(/\r\n?/g,'\n').replace(/\n/g,'\n'+pad)),l=common(ch[a-1],ch[b]);
  add.forEach(x=>x.l=l);
  ch.splice(a,b-a,...add);panes[side].pos=a+add.length;sel=null;
  saveText(cur,serialize(ch));$('buf').value='';getSelection().removeAllRanges();render();
  $('text').querySelector('.caret')?.scrollIntoView({block:'nearest',behavior:calm?'auto':'smooth'});$('buf').focus();
}
// 電腦編輯時，在暫存框外按 Backspace／Delete 刪字
addEventListener('keydown',e=>{
  if(!edit||direct()||note||$('read').hidden||!['Backspace','Delete'].includes(e.key)||e.target.closest?.('input,textarea,[contenteditable]'))return;
  e.preventDefault();
  const ch=parse(body(notes[cur]));let p=Math.min(panes[side].pos||0,ch.length),len=1;
  if(sel){p=sel[0];len=sel[1]-sel[0]}else if(e.key==='Backspace'){if(!p)return;p--}
  ch.splice(p,len);panes[side].pos=p;sel=null;saveText(cur,serialize(ch));getSelection().removeAllRanges();render();
});
$('read').addEventListener('click',e=>{
  const b=e.target.closest('button');
  if(edit&&b&&b.id!=='ebtn'&&b.id!=='savebtn'&&b.id!=='nvbtn'&&!(!touchUI&&(b.id==='sbtn'||b.classList.contains('skin')))&&!b.classList.contains('eb')&&!b.closest('#compose')&&(direct()||b.id==='back'))stopEdit();
},true);
$('back').onclick=()=>{if(duo){if(side){panes[1]={};return activate(0)}setSplit(false)}if(side)return picker();cur=null;view('list',-1);list()};
$('find').oninput=list;
// 統計：字數與標點分開計算，含夾注，不含箋注
function showStats(on){
  $('sbox').hidden=!on;$('sbtn').setAttribute('aria-expanded',on);if(!on)return;
  const all=parse(body(notes[cur])),e=stat(cur).esec||0,num=n=>n.toLocaleString('zh-TW');
  const tally=a=>{const c=a.filter(x=>!x.n&&x.c.trim()),p=c.filter(x=>/[\p{P}～]/u.test(x.c)).length;return[c.length-p,p]};
  const[w,p]=tally(all),s=getSelection(),pickd=s.isCollapsed?null:edit&&direct()?($('text').contains(s.anchorNode)?tally(Array.from(s.toString(),c=>({c}))):null):sel?tally(all.slice(...sel)):null;
  $('sbox').innerText=(pickd?`反白字數：${num(pickd[0])} 字\n反白標點：${num(pickd[1])} 個\n\n`:'')+`字數：${num(w)} 字\n標點符號：${num(p)} 個\n累計編輯時間：${e?span(e):'尚無紀錄'}\n最後編輯時間：${when(notes[cur].updated)}`;
}
$('sbtn').onclick=()=>{const on=$('sbox').hidden;if(touchUI)closeFind();showStats(on)};
$('fopen').addEventListener('click',()=>{if(touchUI)showStats(false)});
if(!touchUI)$('sbox').classList.add('side');
$('nvbtn').hidden=touchUI;
$('nvbtn').onclick=()=>{const on=!novel;stopEdit();if(on){novel=true;startEdit()}};
// 反白、內容變動、計時後更新已打開的統計
const freshStats=()=>{if(!$('sbox').hidden&&!$('read').hidden&&notes[cur])showStats(true)};
document.addEventListener('selectionchange',freshStats);
new MutationObserver(freshStats).observe($('text'),{childList:true});
setInterval(freshStats,10000);
$('up').onchange=async e=>{
  for(const f of e.target.files){
    const buf=await f.arrayBuffer();let text;
    try{text=new TextDecoder('utf-8',{fatal:true}).decode(buf)}catch{text=new TextDecoder('big5').decode(buf)}
    const id=newId();notes[id]={title:f.name.replace(/\.(txt|md)$/i,''),ext:/\.md$/i.test(f.name)?'md':'txt',orig:text,md:null,folder:home()};put(id);
  }
  e.target.value='';list();
};
function mini(id,char,name,off){const b=$(id),hidden=$('text').classList.contains(off),label=(hidden?'顯示':'隱藏')+name;
  b.textContent=char;b.title=label;b.setAttribute('aria-label',label);b.classList.add('mini');b.classList.toggle('off',hidden);window.peerSync?.()}
const toggleLabel=()=>mini('toggle','注','夾注','noann');
$('toggle').onclick=()=>{$('text').classList.toggle('noann');toggleLabel()};toggleLabel();
const noteLabel=()=>mini('tn','筆','筆記','nonote');
$('tn').onclick=()=>{$('text').classList.toggle('nonote');noteLabel()};noteLabel();
// 開啟畫面與個人外觀（圖片只存在本人的雲端硬碟與這台裝置的瀏覽器）
const DEF_ICON=$('logo').src;
let custom={icon:null,bg:null},loaded=false,shownAt=Date.now();
function applySkin(v){
  custom={icon:v?.icon||null,bg:v?.bg||null};
  const ok=u=>typeof u==='string'&&/^data:image\/(png|jpeg);base64,[A-Za-z0-9+/=]+$/.test(u);
  const icon=ok(custom.icon)?custom.icon:null,bg=ok(custom.bg)?custom.bg:null;
  $('logo').src=$('fav').href=icon||DEF_ICON;$('touch').href=icon||'icon.png';
  $('splash').style.backgroundImage=bg?`url(${bg})`:'';$('splash').classList.toggle('custom',!!bg);
}
function cacheSkin(){try{if(custom.icon||custom.bg)localStorage.setItem('skin',JSON.stringify(custom));else localStorage.removeItem('skin')}catch{}}
try{applySkin(JSON.parse(localStorage.getItem('skin')))}catch{}
const main=document.querySelector('main');
function showSplash(on){$('splash').classList.toggle('gone',!on);main.inert=on}
// 至少停留兩秒再淡出
function leaveSplash(){setTimeout(()=>showSplash(false),Math.max(0,2000-(Date.now()-shownAt)))}
showSplash(true);
$('splash').addEventListener('click',e=>{if(loaded&&!e.target.closest('a,button'))showSplash(false)});
function saveSkin(v,done){
  applySkin(v);cacheSkin();say('儲存中…');
  chain=chain.then(()=>col.setSkin(custom)).then(()=>say(done)).catch(()=>say('外觀沒有存到雲端硬碟，請再試一次'));
}
async function shrink(file,max,type){
  const u=URL.createObjectURL(file),img=new Image();
  try{
    img.src=u;await img.decode();
    const k=Math.min(1,max/Math.max(img.naturalWidth,img.naturalHeight)),c=document.createElement('canvas');
    c.width=Math.max(1,Math.round(img.naturalWidth*k));c.height=Math.max(1,Math.round(img.naturalHeight*k));
    const g=c.getContext('2d');
    if(type==='image/jpeg'){g.fillStyle='#fff';g.fillRect(0,0,c.width,c.height)}
    g.drawImage(img,0,0,c.width,c.height);return c.toDataURL(type,.82);
  }finally{URL.revokeObjectURL(u)}
}
for(const[input,key,max,type]of[['upicon','icon',384,'image/png'],['upbg','bg',1600,'image/jpeg']])$(input).onchange=async e=>{
  const f=e.target.files[0];e.target.value='';if(!f||!loaded)return;
  let data;try{data=await shrink(f,max,type)}catch{return say('無法讀取這張圖片，請改用 JPG 或 PNG')}
  saveSkin({...custom,[key]:data},'已更換，按「預覽開啟畫面」可以看效果');
};
$('preview').onclick=e=>{e.stopPropagation();$('setting').close();showSplash(true);say('點一下畫面返回')};
$('splash').addEventListener('click',()=>{if($('smsg').textContent==='點一下畫面返回')say('')});
$('reset').onclick=()=>saveSkin({icon:null,bg:null},'已恢復預設的圖示與背景');
// 整齊排版：每行填滿、字距成格，標點可排在行首
let tidy=false;try{tidy=localStorage.getItem('tidy')==='1'}catch{}
const tbtn=el('button','',()=>{tidy=!tidy;try{localStorage.setItem('tidy',tidy?'1':'0')}catch{}applyTidy()});
tbtn.id='tidy';zbox.append(tbtn);
function fit(){
  const t=$('text');t.style.width='';if(!tidy||!t.clientWidth)return;
  const c=getComputedStyle(t),size=parseFloat(c.fontSize),edge=t.offsetWidth-t.clientWidth+parseFloat(c.paddingLeft)+parseFloat(c.paddingRight);
  t.style.width=Math.floor((t.offsetWidth-edge)/size)*size+edge+.5+'px';t.style.marginInline='auto';
}
function applyTidy(){$('text').classList.toggle('tidy',tidy);tbtn.textContent=tidy?'整齊排版：開':'整齊排版：關';tbtn.className=tidy?'on':'';fit()}
applyTidy();new ResizeObserver(()=>requestAnimationFrame(fit)).observe($('read'));range.addEventListener('input',fit);
let ask=null;
const installed=matchMedia('(display-mode: standalone)').matches||navigator.standalone;
$('install').hidden=!touchUI||!!installed;
addEventListener('beforeinstallprompt',e=>{e.preventDefault();ask=e});
addEventListener('appinstalled',()=>{$('install').hidden=true;say('已安裝到桌面')});
$('install').onclick=async()=>{
  if(ask){ask.prompt();ask=null;return}
  say(/iPhone|iPad|iPod/.test(navigator.userAgent)?'請用 Safari 開啟，按「分享」按鈕，再選「加入主畫面」':'請用 Chrome 開啟，按右上角「⋮」，再選「安裝應用程式」或「加到主畫面」');
};
$('home').onclick=e=>{
  e.stopPropagation();$('splash').style.transition='none';showSplash(true);say('點一下畫面返回');
  setTimeout(()=>$('splash').style.transition='',50);
};
$('logout').onclick=async()=>{
  loaded=false;say('儲存中…');await chain;
  try{localStorage.removeItem('gt');localStorage.removeItem('hint');localStorage.removeItem('unsent');sessionStorage.setItem('pick','1')}catch{}
  location.reload();
};
$('fopen').textContent='尋';$('fopen').className='mini';$('fopen').title='尋找';$('fopen').setAttribute('aria-label','尋找');

// 分段與縮排（縮排＝段首的全形空格，最多兩格）
function common(x,y){const b=(y?.l||'').split(' ');return(x?.l||'').split(' ').filter(i=>b.includes(i)).join(' ')}
function lineInfo(ch,p){
  let i=p;while(i>0&&ch[i-1].c!=='\n')i--;
  if(notes[cur].ext==='md'){const m=ch.slice(i,i+8).map(x=>x.c).join('').match(/^(#{1,6} |> |[-*] )/);if(m)i+=m[0].length}
  let k=0;while(ch[i+k]?.c==='　')k++;return[i,k];
}
function domPos(){
  const s=getSelection();if(!s.rangeCount||!$('text').contains(s.focusNode))return panes[side].pos||0;
  const r=document.createRange();r.selectNodeContents($('text'));r.setEnd(s.focusNode,s.focusOffset);
  let n=0;const walk=x=>{for(const c of x.childNodes){if(c.nodeType===3)n+=Array.from(c.data).length;else if(c.dataset?.note)n++;else if(c.nodeName==='BR'){if(c.id!=='end')n++}else walk(c)}};
  walk(r.cloneContents());return n;
}
const blank=(c,l)=>({c,a:false,h:0,l,n:null});
function editAt(f){
  const y=sy(),typing=edit&&direct(),ch=typing?readDom():parse(body(notes[cur]));
  const p=f(ch,Math.min(typing?domPos():sel?sel[1]:panes[side].pos||0,ch.length));
  panes[side].pos=p;sel=null;getSelection().removeAllRanges();saveText(cur,serialize(ch));say('');render();if(typing)placeCaret(p,true);
  // 重排後停在原處（手機鍵盤可能稍後又捲動，下一格畫面再固定一次）
  sto(y);requestAnimationFrame(()=>sto(y));
}
const split=()=>editAt((ch,p)=>{
  const k=lineInfo(ch,p)[1],l=common(ch[p-1],ch[p]),add=['\n',...'　'.repeat(k)].map(c=>blank(c,l));
  ch.splice(p,0,...add);return p+add.length;
});
const indent=()=>editAt((ch,p)=>{
  const[i,k]=lineInfo(ch,p);
  if(k>=2){ch.splice(i,k);return p<=i?p:Math.max(i,p-k)}
  ch.splice(i,0,blank('　',common(ch[i-1],ch[i])));return p>=i?p+1:p;
});
$('text').addEventListener('beforeinput',e=>{
  if(!edit||!direct()||!['insertParagraph','insertLineBreak'].includes(e.inputType))return;
  const k=lineInfo(readDom(),domPos())[1];
  if(k){e.preventDefault();document.execCommand('insertText',false,'\n'+'　'.repeat(k));later()}
});

// 連結：兩段文字帶同一個代號
const has=id=>Object.values(notes).filter(n=>body(n).includes('{{連:'+id+'}}'));
function passages(){
  const all=[];
  for(const[doc,n]of Object.entries(notes)){
    if(!body(n).includes('{{連:'))continue;
    const open={};
    parse(body(n)).forEach((x,i)=>{for(const id of x.l?x.l.split(' '):[]){
      const last=open[id];
      if(last&&last.end===i){last.end++;if(!x.n)last.text+=x.c}
      else all.push(open[id]={doc,id,at:i,end:i+1,text:x.n?'':x.c});
    }});
  }
  return all;
}
function liveIds(){const n={};passages().forEach(p=>n[p.id]=(n[p.id]||0)+1);return new Set(Object.keys(n).filter(i=>n[i]>1))}
function mark(sp,l,live){if(!l)return;sp.dataset.l=l;if(l.split(' ').some(i=>live.has(i)))sp.classList.add('lk')}
function panel(id,title){
  let box=$(id);if(!box){box=el('div','');box.id=id;box.className='panel';document.body.append(box)}
  box.textContent='';box.hidden=false;
  const head=el('div','');head.className='phead';head.append(el('strong',title),el('button','✕',()=>box.hidden=true));box.append(head);return box;
}
document.addEventListener('pointerdown',e=>{for(const i of['links','chooser'])if($(i)&&!$(i).contains(e.target))$(i).hidden=true});
// 沿著共用代號的段落一路找出相關內容
function showLinks(start){
  const all=passages(),ids=new Set(start.split(' ')),seen=new Set(),here=new Set(start.split(' '));
  for(let more=true;more;){
    more=false;
    for(const p of all)if(ids.has(p.id))for(const q of all)if(q.doc===p.doc&&q.at<p.end&&p.at<q.end&&!ids.has(q.id)){ids.add(q.id);more=true}
  }
  const box=panel('links','連結的內容'),at=Math.min(panes[side].pos||0,1e9);
  for(const p of all){
    if(!ids.has(p.id)||!notes[p.doc])continue;
    if(p.doc===cur&&here.has(p.id)&&at>=p.at&&at<=p.end)continue;
    const key=p.doc+':'+p.at+':'+p.end;if(seen.has(key))continue;seen.add(key);
    const card=el('div',''),go=el('button',notes[p.doc].title,()=>{box.hidden=true;panes[side]={pos:p.at};showDoc(p.doc);$('text').querySelector('[data-l*="'+p.id+'"]')?.scrollIntoView({block:'center',behavior:calm?'auto':'smooth'})});
    go.className='item';
    const off=el('button','解除連結',()=>{
      if(off.textContent==='解除連結')return off.textContent='確認解除';
      for(const n of has(p.id)){const i=Object.keys(notes).find(k=>notes[k]===n),ch=parse(body(n));ch.forEach(x=>x.l=x.l.split(' ').filter(v=>v!==p.id).join(' '));saveText(i,serialize(ch))}
      box.hidden=true;render();
    });
    off.className='plain';card.className='card';card.append(go,el('p',p.text),off);box.append(card);
  }
  if(!seen.size)box.append(el('p','沒有其他連結的內容'));
}
let linkFrom=null;
function choose(){
  const box=panel('chooser','選擇要連結的文件');
  const walk=(folder,depth)=>{
    const add=x=>{x.style.marginLeft=depth+'rem';box.append(x)};
    for(const f in folders)if(parentOf(folders[f])===folder){add(el('strong','📁 '+folders[f].name));walk(f,depth+1)}
    for(const i in notes)if(parentOf(notes[i])===folder){const b=el('button',notes[i].title,()=>{box.hidden=true;panes[side]={};showDoc(i);say('請反白要連結的文字，再按「連結」')});b.className='item';add(b)}
  };
  walk('',0);
  if(linkFrom)box.append(el('button','取消這次連結',()=>{linkFrom=null;box.hidden=true;say('')}));
}
function link(){
  if(!sel){if(linkFrom)return choose();return say('請先反白文字')}
  const[a,b]=sel;
  if(!linkFrom){
    linkFrom={doc:cur,a,b,text:parse(body(notes[cur])).slice(a,b).map(x=>x.c).join('')};
    getSelection().removeAllRanges();sel=null;return choose();
  }
  const id=newId(),add=(doc,from,to)=>{
    const ch=parse(body(notes[doc]));
    ch.slice(from,to).forEach(x=>x.l=[...x.l.split(' ').filter(Boolean),id].sort().join(' '));
    saveText(doc,serialize(ch));
  };
  const src=notes[linkFrom.doc];
  if(!src||parse(body(src)).slice(linkFrom.a,linkFrom.b).map(x=>x.c).join('')!==linkFrom.text){linkFrom=null;return say('原本反白的文字已改變，請重新連結')}
  add(linkFrom.doc,linkFrom.a,linkFrom.b);add(cur,a,b);linkFrom=null;
  getSelection().removeAllRanges();sel=null;render();say('已建立連結');
}
for(const[label,f,cls,aria]of[['分段',split,'eb word','分段'],['連結',link,'word','連結'],['縮排',indent,'eb word','縮排']])zbtn.before(btn(label,f,cls,aria));
// 編輯鈕移到上方
$('fopen').className='';$('fopen').before(ebtn);
// 儲存鈕（編輯時才出現）：立刻寫入雲端，確認完成才顯示 ✓；失敗後再按即重試
let saving=false;
async function saveNow(){
  if(saving){askNow?.();return}
  if(!edit||!notes[cur])return;
  sync();
  if(!col){alert('目前無法雲端儲存，離開頁面前請先把內容複製起來');return}
  saving=true;savebtn.textContent='…';asking=true;askNow?.();
  const before=fails;write(cur,notes[cur]);await chain;asking=false;
  saving=false;savebtn.textContent=fails===before?'✓':'儲存';
  if(fails!==before)alert('儲存失敗。請確認網路後再按一次「儲存」。');
  else setTimeout(()=>{if(!saving)savebtn.textContent='儲存'},1500);
}
const savebtn=el('button','儲存',saveNow);savebtn.id='savebtn';savebtn.title='儲存（Ctrl＋S）';savebtn.hidden=true;
savebtn.onpointerdown=e=>e.preventDefault(); // 手機按儲存時鍵盤不收起
ebtn.after(savebtn);
addEventListener('keydown',e=>{if(edit&&!$('read').hidden&&(e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='s'){e.preventDefault();saveNow()}});

// 電腦版駢頁：左頁 → 中分 → 右頁
let duo=false;
const scroller=()=>duo?$('read'):document.scrollingElement;
const sy=()=>scroller().scrollTop,sto=y=>{scroller().scrollTop=y};
const wide=()=>!touchUI&&innerWidth>=800;
const peer=el('div','');peer.id='peer';peer.hidden=true;$('read').before(peer);
function setSplit(on){duo=on;document.body.classList.toggle('split',on);peer.hidden=!on;if(!on){peer.textContent='';peer.dataset.id=''}}
window.leaveSplit=()=>setSplit(false);
function activate(to){stopEdit();side=to;sel=null;getSelection().removeAllRanges();showDoc(panes[to].id)}
function step(d){
  const reading=!$('read').hidden,right=!!notes[panes[1].id];
  stopEdit();way=d;
  if(!duo){
    if(d>0&&side===0&&reading){setSplit(true);showDoc(cur)}
    else if(d<0&&side===1){setSplit(true);activate(right&&reading?1:0)}
  }else if(d>0){
    setSplit(false);
    if(right)activate(1);else{side=1;picker()}
  }else{setSplit(false);activate(0)}
}
function drawPeer(){
  if(!duo)return;
  const other=1-side,id=panes[other].id,n=notes[id],y=peer.dataset.id===id?peer.scrollTop:null;
  $('read').classList.toggle('s1',side===1);peer.className='s'+other;peer.textContent='';peer.dataset.id=n?id:'';
  if(!n){
    peer.append(el('h2','選擇要對讀的文件'));
    for(const i of Object.keys(notes).sort((a,b)=>notes[b].updated-notes[a].updated)){
      const b=el('button',notes[i].title);
      b.onclick=e=>{e.stopPropagation();stopEdit();side=other;panes[other]={};sel=null;showDoc(i)};b.className='item';peer.append(b);
    }
    return;
  }
  const box=el('div',''),ch=parse(body(n)),live=liveIds();
  box.id='ptext';box.className=$('text').className.replace('editing','');box.style.setProperty('--fs',fs+'rem');
  for(let i=0;i<=ch.length;){
    let e=i;while(e<ch.length&&ch[e].c!=='\n')e++;
    const p=el('p','');let k=i;
    if(n.ext==='md'){const m=ch.slice(i,e).map(x=>x.c).join('').match(/^(#{1,6} |> |[-*] )/);if(m){k+=m[0].length;if(m[0][0]==='#')p.className='h';else if(m[0][0]==='>')p.className='q';else p.append('・')}}
    while(k<e){
      const x=ch[k];
      if(x.n){const q=el('span','（'+x.n.t+'）'+x.n.x);q.className='n';p.append(q);k++;continue}
      let j=k+1;while(j<e&&!ch[j].n&&ch[j].a===x.a&&ch[j].h===x.h&&ch[j].l===x.l)j++;
      const sp=el('span',ch.slice(k,j).map(c=>c.c).join(''));sp.className=(x.a?'a ':'')+(x.h?'c'+x.h:'');mark(sp,x.l,live);p.append(sp);k=j;
    }
    box.append(p);i=e+1;
  }
  peer.append(el('h1',n.title),box);
  const m=pos[id],at=m&&box.children[m.p];
  peer.scrollTop=y??(at?at.offsetTop+m.r*at.offsetHeight-box.offsetTop:0);
}
window.peerSync=drawPeer;
peer.onclick=()=>{if(peer.dataset.id&&getSelection().isCollapsed)activate(1-side)};
range.addEventListener('input',drawPeer);
addEventListener('resize',()=>{if(duo&&!wide()){setSplit(false);showDoc(cur)}});
const LOCKED=['new','up','fadd','upicon','upbg','reset'];

(async()=>{
  LOCKED.forEach(i=>$(i).disabled=true);
  say('請登入 Google 帳號');
  if(!token)await login();
  say('載入中…');
  dl={save:async({filename,data})=>{const u=URL.createObjectURL(new Blob([data],{type:'text/plain;charset=utf-8'})),l=document.createElement('a');l.href=u;l.download=filename;l.click();setTimeout(()=>URL.revokeObjectURL(u),9000)}};
  col=driveStore();
  api(API.replace(/files$/,'about')+'?fields=user(emailAddress)').then(r=>r.json()).then(j=>{if(token&&j.user?.emailAddress)localStorage.setItem('hint',j.user.emailAddress)}).catch(()=>{});
    col.onSnapshot(s=>{
      const next={},dirs={};s.docs.forEach(d=>{const v={...d.data()};if(v.type==='pos'){const k=d.id.slice(4);if(!pos[k]||v.t>pos[k].t)pos[k]=v}else if(v.type==='folder')dirs[d.id]=v;else next[d.id]=upgrade(v)});folders=dirs;
      // 補存上次沒送出的內容；雲端版本較新者不覆蓋
      for(const[id,{d}]of Object.entries(unsent)){
        if(d?.type==='pos'){delete unsent[id];keep();continue}
        const to=d?.type==='folder'?dirs:next;
        if(d&&to[id]&&(to[id].updated||0)>(d.updated||0)){delete unsent[id];keep();continue}
        if(d)to[id]=d;else{delete next[id];delete dirs[id]}
        write(id,d);
      }
      const changed=cur&&next[cur]&&notes[cur]&&body(next[cur])!==body(notes[cur]);
      notes=next;say('');LOCKED.forEach(i=>$(i).disabled=false);
      loaded=true;$('logout').hidden=false;applySkin(col.getSkin());cacheSkin();leaveSplash();
      if(!$('list').hidden)list();else if(changed&&!note&&!edit&&!$('read').hidden)render();
    },e=>{showSplash(false);say('讀取失敗：'+e.message)});
})();

/* 設定側選單：字體（只存在這台裝置） */
{
const fonts={iansui:'',serif:'"Noto Serif TC"',sans:'"Noto Sans TC"'};
const box=document.getElementById('setting');
const useFont=k=>{
  if(!Object.hasOwn(fonts,k))k='iansui';
  if(fonts[k])document.documentElement.style.setProperty('--font',fonts[k]);
  else document.documentElement.style.removeProperty('--font');
  box.querySelector('input[value="'+k+'"]').checked=true;
};
let saved=null;try{saved=localStorage.getItem('font')}catch{}
useFont(saved);
box.addEventListener('change',e=>{useFont(e.target.value);try{localStorage.setItem('font',e.target.value)}catch{}});
document.getElementById('gear').onclick=()=>{box.querySelectorAll('details').forEach(d=>d.open=false);say('');box.showModal()};
document.getElementById('setclose').onclick=()=>box.close();
box.addEventListener('click',e=>{if(e.target===box&&e.clientX>box.getBoundingClientRect().right)box.close()});
}

/* 手機返回鍵：回到上一頁（先收起開著的視窗，再退回上一層） */
{
let pushed=history.state?.n||0,skip=false;
const shown=i=>$(i)&&!$(i).hidden;
const level=()=>{let n=0;for(let f=home();f;f=parentOf(folders[f]))n++;return n};
const layers=()=>[
  [loaded&&!$('splash').classList.contains('gone'),()=>{showSplash(false);say('')}],
  [$('ocrask')?.open,()=>{}],
  [$('ocrbox')?.open,()=>$('ocrbox').querySelector(':scope>button').click()],
  [$('setting').open,()=>$('setting').close()],
  [shown('links'),()=>$('links').hidden=true],
  [shown('chooser'),()=>$('chooser').hidden=true],
  [shown('themes'),()=>$('themes').hidden=true],
  [shown('read')&&shown('fbox'),()=>closeFind()]
].filter(x=>x[0]);
const depth=()=>layers().length+level()+(shown('read')?1+side*2:shown('pick')?2:0);
function goBack(){
  const top=layers()[0];if(top)return top[1]();
  if(shown('read'))return $('back').click();
  if(shown('pick')){if(side)return flip(0);cur=null;view('list',-1);return list()}
  folder=parentOf(folders[home()]);list();slide($('items'),-1);
}
function histSync(){
  if(skip)return;
  const d=depth();
  while(pushed<d)history.pushState({n:++pushed},'');
  if(pushed>d){skip=true;const back=d-pushed;pushed=d;history.go(back)}
}
addEventListener('popstate',e=>{
  if(skip){skip=false;return histSync()}
  pushed=e.state?.n||0;
  if(depth())goBack();else if(pushed)history.back();
  setTimeout(histSync);
});
let waiting=false;
const later=()=>{if(!waiting){waiting=true;setTimeout(()=>{waiting=false;histSync()})}};
new MutationObserver(later).observe(document.body,{subtree:true,childList:true,attributes:true,attributeFilter:['hidden','open']});
addEventListener('click',later,true);
}

/* 下方功能列貼在手機鍵盤上方 */
{
const vv=window.visualViewport,set=(k,v)=>document.documentElement.style.setProperty(k,v+'px');
const fitBar=()=>set('--kb',vv.scale>1.05?0:Math.max(0,innerHeight-vv.height-vv.offsetTop));
if(vv){vv.addEventListener('resize',fitBar);vv.addEventListener('scroll',fitBar);addEventListener('scroll',fitBar,{passive:true})}
new ResizeObserver(()=>{if($('bar').offsetHeight)set('--barh',$('bar').offsetHeight)}).observe($('bar'));
// 打字時游標不被功能列蓋住
$('text').addEventListener('input',()=>requestAnimationFrame(()=>{
  const s=getSelection();if(!touchUI||!s.rangeCount)return;
  const r=s.getRangeAt(0).getBoundingClientRect(),limit=$('bar').getBoundingClientRect().top;
  if(r.height&&r.bottom>limit-8)sto(sy()+r.bottom-limit+24);
}));
}
