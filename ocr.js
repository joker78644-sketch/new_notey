/* 圖譯：拍下的書頁轉成 txt。
   預設用 Google 雲端硬碟的文字辨識（照片暫存到使用者自己的雲端硬碟，辨識後立即永久刪除）；
   另可選「只在裝置上辨識」（Tesseract，照片不上傳，準確度較差） */
{
const LIB='https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js';
const SURE=92; // 把握度低於此值就詢問
const open=el('button','圖譯');open.id='ocr';open.disabled=true;
$('up').closest('.row').append(open);
// 與上傳文件同時解鎖（登入並載入完成後）
new MutationObserver(()=>open.disabled=$('up').disabled).observe($('up'),{attributes:true});

const load=()=>window.Tesseract?Promise.resolve():new Promise((ok,no)=>{
  const s=el('script','');s.src=LIB;s.onload=ok;s.onerror=()=>{s.remove();no(new Error('辨識元件下載失敗，請檢查網路'))};document.head.append(s);
});
// 中文字之間不留空格、同段的行接起來、標點改全形
const C='[\\u3000-\\u303f\\u3400-\\u9fff\\uf900-\\ufaff\\uff00-\\uffef「」『』—…]';
const full={',':'，',';':'；',':':'：','?':'？','!':'！','(':'（',')':'）'};
const tidyText=t=>t.split(/\n\s*\n/).map(p=>p.trim()
  .replace(new RegExp(`(${C})\\s+(?=\\S)|\\s+(?=${C})`,'g'),'$1')
  .replace(/\n/g,' ')
  .replace(new RegExp(`(${C})([,;:?!()])`,'g'),(_,a,b)=>a+full[b])
  .replace(/\{\{|\}\}|==/g,'')).filter(Boolean).join('\n');

// 估計照片歪斜角度（度）：找出讓字行、字欄排得最整齊的旋轉角度
function skew(px,W,H){
  const sum=new Float64Array((W+1)*(H+1)),g=new Float32Array(W*H),pts=[];
  for(let y=0;y<H;y++){let row=0;for(let x=0;x<W;x++){const i=(y*W+x)*4,v=px[i]*.3+px[i+1]*.59+px[i+2]*.11;g[y*W+x]=v;row+=v;sum[(y+1)*(W+1)+x+1]=sum[y*(W+1)+x+1]+row}}
  // 只看中間部分，避開桌面與書邊；比周圍暗的點才算筆畫（不受陰影影響）
  const r=8;
  for(let y=Math.floor(H*.15);y<H*.85;y++)for(let x=Math.floor(W*.15);x<W*.85;x++){
    const x0=Math.max(0,x-r),x1=Math.min(W,x+r+1),y0=Math.max(0,y-r),y1=Math.min(H,y+r+1);
    const mean=(sum[y1*(W+1)+x1]-sum[y0*(W+1)+x1]-sum[y1*(W+1)+x0]+sum[y0*(W+1)+x0])/((x1-x0)*(y1-y0));
    if(g[y*W+x]<mean-25)pts.push(x+Math.random()-.5,y+Math.random()-.5);
  }
  if(pts.length<400)return 0;
  const n=W+H,score=deg=>{
    const a=deg*Math.PI/180,c=Math.cos(a),s=Math.sin(a),h=new Float64Array(n),v=new Float64Array(n);
    for(let i=0;i<pts.length;i+=2){h[(pts[i]*c-pts[i+1]*s+H)>>1]++;v[(pts[i]*s+pts[i+1]*c+W)>>1]++}
    let t=0;for(let i=0;i<n;i++)t+=h[i]*h[i]+v[i]*v[i];return t;
  };
  const zero=score(0);let best=0,top=zero;
  for(let d=-15;d<=15;d+=.5){const t=score(d);if(t>top){top=t;best=d}}
  return top>zero*1.03?best:0;
}
// 把照片轉 deg 度（順時針為正），回傳新的畫布；長邊最多 max
function rotate(b,deg,max=3600){
  const a=deg*Math.PI/180,c=Math.abs(Math.cos(a)),s=Math.abs(Math.sin(a));
  const w=b.width*c+b.height*s,h=b.width*s+b.height*c,k=Math.min(1,max/Math.max(w,h));
  const out=document.createElement('canvas');out.width=Math.round(w*k);out.height=Math.round(h*k);
  const g=out.getContext('2d');g.fillStyle='#fff';g.fillRect(0,0,out.width,out.height);
  g.translate(out.width/2,out.height/2);g.rotate(a);g.scale(k,k);g.drawImage(b,-b.width/2,-b.height/2);
  return out;
}
function detect(b){const c=rotate(b,0,600);return skew(c.getContext('2d').getImageData(0,0,c.width,c.height).data,c.width,c.height)}
// 分段：從照片找出每一行（直排為每一欄）的起訖位置，低格起行或上一行未滿即為新段
function layout(px,W,H){
  const g=new Float64Array((W+1)*(H+1)),lum=new Float32Array(W*H);
  for(let y=0;y<H;y++){let row=0;for(let x=0;x<W;x++){const i=y*W+x;row+=lum[i]=px[i*4]*.3+px[i*4+1]*.59+px[i*4+2]*.11;g[(y+1)*(W+1)+x+1]=g[y*(W+1)+x+1]+row}}
  const ink=[],r=20; // 與周圍亮度比較，照片明暗不均也可用
  for(let y=0;y<H;y++)for(let x=0;x<W;x++){
    const a=Math.max(0,x-r),b=Math.min(W,x+r+1),c=Math.max(0,y-r),d=Math.min(H,y+r+1),k=W+1;
    if(lum[y*W+x]<(g[d*k+b]-g[c*k+b]-g[d*k+a]+g[c*k+a])/((b-a)*(d-c))*.82)ink.push([x,y]);
  }
  // 兩個方向、小角度逐一試（照片微歪），行距最分明者為準
  let best=null;
  for(const vert of[true,false])for(let t=-.07;t<=.0701;t+=.005){
    const n=vert?W:H,p=new Float64Array(n);
    for(const[x,y]of ink){const u=Math.round(vert?x+t*(y-H/2):y+t*(x-W/2));if(u>=0&&u<n)p[u]++}
    let s=0,first=-1,last=0,empty=0;
    for(let u=0;u<n;u++){s+=p[u]*p[u];if(p[u]>2){if(first<0)first=u;last=u}}
    for(let u=first;u<=last;u++)if(p[u]<=2)empty++;
    const score=s*(1+4*empty/Math.max(1,last-first));
    if(!best||score>best.score)best={score,vert,t,p};
  }
  const{vert,t,p}=best,long=vert?H:W;
  let runs=[],from=-1;
  for(let u=0;u<=p.length;u++){
    const on=u<p.length&&p[u]>2&&p[u]<long*.8; // 太滿的是界欄線
    if(on&&from<0)from=u;if(!on&&from>=0){runs.push([from,u]);from=-1}
  }
  if(!runs.length)return[];
  const size=Math.max(...runs.map(v=>v[1]-v[0]))*.8;
  runs=runs.filter(v=>v[1]-v[0]>size*.5);
  const lines=runs.map(([a,b])=>{
    const q=new Uint16Array(long);
    for(const[x,y]of ink){const u=Math.round(vert?x+t*(y-H/2):y+t*(x-W/2));if(u>=a&&u<b)q[vert?y:x]++}
    let s=0,e=long-1;const solid=i=>q[i]&&(q[i+1]||q[i+2]);
    while(s<long&&!solid(s))s++;while(e>s&&!q[e])e--;
    return{s,e};
  }).filter(l=>l.e>l.s);
  if(vert)lines.reverse(); // 直排由右到左
  const at=(a,f)=>a.sort((x,y)=>x-y)[Math.floor((a.length-1)*f)];
  const top=at(lines.map(l=>l.s),.2),end=at(lines.map(l=>l.e),.8);
  return lines.map(l=>({len:(l.e-l.s)/size,low:l.s-top>size*1.1,short:end-l.e>size*1.8}));
}
// 依各行字數推算段首在辨識文字中的位置，再靠到最近的句末
function paragraphs(raw,lines){
  if(lines.length<3)return{text:tidyText(raw),indent:false};
  const rows=raw.split('\n').map(s=>s.trim()).filter(Boolean),flat=tidyText(rows.join('\n'));
  const marks=[];let acc='';for(const r of rows){acc=tidyText(acc?acc+'\n'+r:r);marks.push(acc.length)}
  const total=lines.reduce((n,l)=>n+l.len,0),cuts=[0];
  const starts=lines.map((l,i)=>i?lines[i-1].short||(l.low&&!lines[i-1].low):l.low);
  let sum=0;
  lines.forEach((l,i)=>{
    if(i&&starts[i]){
      let k;
      if(rows.length===lines.length)k=marks[i-1];
      else{
        const goal=Math.round(sum/total*flat.length),reach=Math.max(6,Math.round(total/lines.length*.7));
        const near=a=>a.filter(j=>Math.abs(j-goal)<=reach).sort((x,y)=>Math.abs(x-goal)-Math.abs(y-goal))[0];
        const ends=[];for(const m of flat.matchAll(/[。！？…][」』〕）]*|[」』]/g))ends.push(m.index+m[0].length);
        k=near(ends)??near(marks)??goal;
      }
      if(k>cuts[cuts.length-1]&&k<flat.length)cuts.push(k);
    }
    sum+=l.len;
  });
  const text=cuts.map((c,i)=>{const s=flat.slice(c,cuts[i+1]).trim();return i||starts[0]?'　　'+s:s}).join('\n');
  return{text,indent:starts[0]};
}

// 註解依〔一〕之類的註號填回內文成夾注；對不上的附在該頁文末，不亂插、不遺失
const MARK='[〔\\[【（(〖［]\\s*([一二三四五六七八九十]+|\\d+)\\s*[〕\\]】）)〗］]';
// 依使用者打出的句子找位置（不計空白與註號；找不到再放寬，不計標點），傳回句尾在內文的位置
function locate(body,typed){
  for(const skip of[/\s/,/[\s\p{P}]/u]){
    const marks=new Set();for(const m of body.matchAll(new RegExp(MARK,'g')))for(let k=0;k<m[0].length;k++)marks.add(m.index+k);
    let flat='';const map=[];
    for(let k=0;k<body.length;k++)if(!marks.has(k)&&!skip.test(body[k])){flat+=body[k];map.push(k)}
    const want=[...typed.replace(new RegExp(MARK,'g'),'')].filter(c=>!skip.test(c)).join(''),ends=[];
    if(want)for(let k=flat.indexOf(want);k>=0;k=flat.indexOf(want,k+1))ends.push(map[k+want.length-1]+1);
    if(ends.length)return ends;
  }
  return[];
}
// 每一條註解都請使用者決定位置；有對到註號的，一併提示
async function merge(body,raw,ask){
  const clean=t=>tidyText(t).replace(/\n/g,'').replace(/〔/g,'（').replace(/〕/g,'）');
  const re=new RegExp('^[ \\t　]*'+MARK,'gm'),heads=[...raw.matchAll(re)],left=[],put=[],notes=[];
  const lead=clean(raw.slice(0,heads[0]?.index??raw.length));
  if(lead)notes.push({key:'',note:lead});
  heads.forEach((h,i)=>{const note=clean(raw.slice(h.index+h[0].length,heads[i+1]?.index??raw.length));if(note)notes.push({key:h[1],note})});
  for(const[n,{key,note}]of notes.entries()){
    const hits=[...body.matchAll(new RegExp(MARK,'g'))].filter(m=>m[1]===key);
    const hint=hits.length===1&&notes.filter(x=>x.key===key).length===1?hits[0]:null;
    const at=await ask({key,note,body,at:hint?.index,n:n+1,total:notes.length});
    if(at==null){left.push(key?'註'+key+'：'+note:note);continue}
    put.push({at,len:0,text:'〔'+note+'〕'});
    // 去掉這條註解在內文的註號
    if(hint)put.push({at:hint.index,len:hint[0].length,text:''});
  }
  // 由後往前插入，前面的位置才不會跑掉；同一處的多條註解維持原順序
  put.map((p,i)=>({...p,i})).sort((a,b)=>b.at-a.at||b.len-a.len||b.i-a.i).forEach(p=>body=body.slice(0,p.at)+p.text+body.slice(p.at+p.len));
  return{text:[body,...left.map(t=>'〔'+t+'〕')].join('\n'),missed:left.length>0};
}

// 上傳成 Google 文件即會自動辨識；取回純文字後刪除暫存檔
async function gocr(c,step){
  let q=.92,img;
  do{img=await new Promise(ok=>c.toBlob(ok,'image/jpeg',q));q-=.1}while(img.size>2e6&&q>.5);
  const x='sz'+Math.random().toString(36).slice(2),meta={name:'漢箋圖譯暫存（可刪除）',mimeType:'application/vnd.google-apps.document'};
  const body=new Blob([`--${x}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(meta)}\r\n--${x}\r\nContent-Type: image/jpeg\r\n\r\n`,img,`\r\n--${x}--`]);
  // 語言提示只收兩碼；若仍被拒（400），就不帶提示再傳一次
  const send=q=>api(UP+'?uploadType=multipart&fields=id'+q,{method:'POST',headers:{'Content-Type':'multipart/related; boundary='+x},body});
  step(.1,.7); // 壓縮完成，開始上傳與辨識
  const res=await send('&ocrLanguage=zh').catch(e=>{if(!e.message.startsWith('400'))throw e;return send('')}).catch(e=>{throw new Error('上傳照片時 '+e.message)});
  const{id}=await res.json();
  step(.75,.9); // 取回文字
  try{
    const t=await(await api(`${API}/${id}/export?mimeType=text/plain`)).text();
    step(.92,.98); // 刪除暫存檔
    return t.replace(/\uFEFF/g,'').replace(/\r/g,'').replace(/^_{5,}$/gm,'');
  }finally{
    await api(`${API}/${id}`,{method:'DELETE'}).catch(()=>alert('暫存檔沒有刪除成功，請到雲端硬碟刪除「漢箋圖譯暫存」'));
  }
}

open.onclick=()=>{
  let files=[],img=null,box=null,boxes=[],notebox=[],stop=false,worker=null,busy=false;
  const d=el('dialog','');d.id='ocrbox';
  const add=(...a)=>(d.append(...a),a[0]);
  add(el('h2','圖譯'));
  const msg=add(el('p','第一步：選擇書頁照片（可一次選很多張）。'));
  const pick=el('label','選擇照片');pick.className='btn';
  const input=el('input','');input.type='file';input.accept='image/*';input.multiple=true;input.hidden=true;pick.append(input);add(pick);
  const setup=add(el('div',''));setup.hidden=true;
  const sample=el('select',''),cv=el('canvas',''),dir=el('select',''),name=el('input',''),engine=el('select','');
  engine.ariaLabel='辨識方式';
  for(const[v,t]of[['google','Google 辨識（建議，較準）'],['local','只在裝置上辨識（較不準）']]){const o=el('option',t);o.value=v;engine.append(o)}
  const note=el('p','');
  const explain=()=>{const g=engine.value==='google';dir.hidden=g;note.textContent=g?'照片框選的部分會暫存到你自己的 Google 雲端硬碟，辨識完立即永久刪除。直排、橫排會自動判斷。':'照片不會上傳。請選擇排版方向。'};
  engine.onchange=explain;
  sample.ariaLabel='示範頁';dir.ariaLabel='排版方向';name.ariaLabel='文件名稱';name.placeholder='文件名稱（例如書名）';
  for(const[v,t]of[['chi_tra_vert','直排（由右到左）'],['chi_tra','橫排']]){const o=el('option',t);o.value=v;dir.append(o)}
  const go=el('button','開始轉錄');
  setup.append(el('p','第二步：在示範頁上用手指（或滑鼠）斜向拖出一個框，只框住內文。頁碼、頁首、頁尾留在框外。多張照片時，請用下面的選單切換，逐張檢查紅框；切到字就在那一張重新框。沒有重框的照片會沿用前一張的框。'),sample,cv,engine,note,dir,name,go);
  explain();
  // 進度條：at 是已完成的比例，to 是等待中最多慢慢前進到哪裡（皆為 0～1）
  const prog=add(el('div',''));prog.id='ocrprog';prog.hidden=true;
  const bar=el('progress',''),pct=el('span','');bar.max=100;bar.ariaLabel='轉錄進度';prog.append(bar,pct);
  let now=0,cap=0,timer=0;
  const paint=()=>{bar.value=Math.floor(now);pct.textContent=Math.floor(now)+'%'};
  const move=(at,to=at)=>{now=Math.max(now,at*100);cap=to*100;paint()};
  const close=add(el('button','取消',()=>{
    if(busy&&close.textContent!=='確定放棄')return close.textContent='確定放棄';
    d.close();
  }));
  d.onclose=()=>{stop=true;clearInterval(timer);worker?.terminate();d.remove()};
  d.oncancel=e=>{if(busy)e.preventDefault()};

  const bitmap=f=>createImageBitmap(f).catch(()=>{throw new Error('無法讀取「'+f.name+'」，請改用 JPG 或 PNG')});
  // 某張照片沒有自己框過，就沿用前面最近一張的框；前面都沒有，用第一個框過的
  const boxFor=i=>{for(let n=i;n>=0;n--)if(boxes[n])return boxes[n];return boxes.find(Boolean)||null};
  // 目前拖曳的是內文框（紅）還是註解框（藍）
  const which=el('select','');which.ariaLabel='框選對象';
  for(const[v,t]of[['body','框內文（紅框）'],['note','框註解（藍框）']]){const o=el('option',t);o.value=v;which.append(o)}
  const unnote=el('button','清除這張的藍框',()=>{delete notebox[sample.value];draw()});
  cv.before(which,unnote,el('p','要把註解變成夾注：選「框註解」，框住頁面上的註解。藍框只用於該張，沒有註解的頁面不用框。'));
  let angles=[],photo=null;
  const tilt=el('input',''),deg=el('span','');tilt.type='range';tilt.min=-15;tilt.max=15;tilt.step=.5;tilt.style.width='100%';tilt.ariaLabel='照片旋轉角度';
  const auto=el('button','自動轉正',()=>{if(photo)turn(angles[sample.value]=detect(photo))});
  cv.before(el('p','照片歪了就拉下面的滑桿，讓字行對齊淡色格線，再畫框。'),tilt,deg,auto);
  const turn=a=>{tilt.value=a;deg.textContent=`旋轉 ${a} 度　`;img=rotate(photo,a,1400);cv.width=Math.min(1000,img.width);cv.height=Math.round(img.height*cv.width/img.width);draw()};
  tilt.oninput=()=>{if(photo)turn(angles[sample.value]=+tilt.value)};
  function draw(){
    const g=cv.getContext('2d');g.drawImage(img,0,0,cv.width,cv.height);
    g.strokeStyle='#8886';g.lineWidth=1;g.beginPath();
    for(let k=1;k<10;k++){g.moveTo(cv.width*k/10,0);g.lineTo(cv.width*k/10,cv.height);g.moveTo(0,cv.height*k/10);g.lineTo(cv.width,cv.height*k/10)}
    g.stroke();
    const n=notebox[sample.value],blue=()=>{if(n){g.strokeStyle='#26d';g.lineWidth=4;g.strokeRect(n[0]*cv.width,n[1]*cv.height,n[2]*cv.width,n[3]*cv.height)}};
    if(!box)return blue();
    const[x,y,w,h]=[box[0]*cv.width,box[1]*cv.height,box[2]*cv.width,box[3]*cv.height];
    g.fillStyle='#0008';g.beginPath();g.rect(0,0,cv.width,cv.height);g.rect(x,y,w,h);g.fill('evenodd');
    g.strokeStyle='#e33';g.lineWidth=4;g.strokeRect(x,y,w,h);
    blue();
  }
  async function show(){
    try{
      const i=+sample.value,b=await bitmap(files[i]);
      if(i!==+sample.value)return b.close();
      photo?.close();photo=b;box=boxFor(i);turn(angles[i]??=detect(b));
    }catch(e){msg.textContent=e.message}
  }
  let start=null;
  const at=e=>{const r=cv.getBoundingClientRect(),n=v=>Math.min(1,Math.max(0,v));return[n((e.clientX-r.left)/r.width),n((e.clientY-r.top)/r.height)]};
  cv.onpointerdown=e=>{start=at(e);cv.setPointerCapture(e.pointerId)};
  cv.onpointermove=e=>{if(!start)return;const p=at(e);const r=[Math.min(p[0],start[0]),Math.min(p[1],start[1]),Math.abs(p[0]-start[0]),Math.abs(p[1]-start[1])];if(which.value==='note')notebox[sample.value]=r;else box=boxes[sample.value]=r;draw()};
  cv.onpointerup=cv.onpointercancel=()=>start=null;
  input.onchange=()=>{
    files=[...input.files].sort((a,b)=>a.name.localeCompare(b.name,'zh-Hant',{numeric:true}));
    if(!files.length)return;
    sample.textContent='';files.forEach((f,i)=>{const o=el('option','示範頁：第 '+(i+1)+' 張');o.value=i;sample.append(o)});
    box=null;boxes=[];notebox=[];angles=[];which.value='body';setup.hidden=false;msg.textContent='已選 '+files.length+' 張，會依檔名順序轉錄。';show();
  };
  sample.onchange=show;

  // 把握度低的字，逐一請使用者判斷
  let skip=false;
  async function review(c,data,page){
    let text=data.text,from=0;const doubts=[];
    for(const s of data.symbols){
      const at=text.indexOf(s.text,from);if(at<0)continue;from=at+s.text.length;
      if(s.confidence<SURE&&s.text.trim())doubts.push({s,at});
    }
    let shift=0;
    for(let n=0;n<doubts.length&&!skip&&!stop;n++){
      const{s,at}=doubts[n],p=at+shift,v=await ask(c,s,text,p,`第 ${page} 張，疑字 ${n+1}／${doubts.length}`);
      text=text.slice(0,p)+v+text.slice(p+s.text.length);shift+=v.length-s.text.length;
    }
    return text;
  }
  function ask(c,s,text,p,title){
    return new Promise(done=>{
      const w=el('dialog','');w.id='ocrask';
      const b=s.word.bbox,side=Math.max(b.x1-b.x0,b.y1-b.y0,20)*5,pic=el('canvas','');
      pic.width=pic.height=300;const g=pic.getContext('2d');g.fillStyle='#fff';g.fillRect(0,0,300,300);
      g.drawImage(c,(b.x0+b.x1-side)/2,(b.y0+b.y1-side)/2,side,side,0,0,300,300);
      const flat=t=>t.replace(/\s/g,''),line=el('p',flat(text.slice(0,p)).slice(-8)+'【'+s.text+'】'+flat(text.slice(p+s.text.length)).slice(0,8));
      const input=el('input','');input.value=s.text;input.ariaLabel='正確的字';
      const end=v=>{w.close();w.remove();done(v)};
      const row=el('div','');row.className='row';
      for(const t of new Set((s.choices||[]).map(x=>x.text)))if(t.trim()&&t!==s.text)row.append(el('button',t,()=>input.value=t));
      row.append(el('button','確定',()=>end(input.value.trim())),
        el('button','其餘都不再詢問',()=>{skip=true;end(input.value.trim())}),
        el('button','放棄轉錄',()=>{end(s.text);d.close()}));
      w.append(el('h3',title),el('p','照片中間附近的這個字，辨識結果正確嗎？不對請改掉；清空代表照片上沒有這個字。'),pic,line,input,row);
      w.oncancel=e=>e.preventDefault();d.append(w);w.showModal();
    });
  }

  function askNote({key,note,body,at,n,total},page){
    return new Promise(done=>{
      const w=el('dialog','');w.id='ocrask';
      const end=v=>{w.close();w.remove();done(v)};
      const show=t=>{const p=el('p',t);p.style.cssText='max-height:22vh;overflow:auto;white-space:pre-wrap;border:1px solid var(--line);padding:.5rem';return p};
      const input=el('textarea','');input.rows=3;input.style.width='100%';input.ariaLabel='夾注之前的句子';
      const warn=el('p','');warn.role='status';
      w.append(el('h3',`第 ${page} 張，註解 ${n}／${total}`),show((key?'註'+key+'：':'')+note));
      if(at!=null)w.append(el('p','依註號找到的位置（▼ 處）：'),el('p','…'+body.slice(Math.max(0,at-20),at)+'▼'+body.slice(at).replace(new RegExp('^'+MARK),'').slice(0,8)+'…'),el('button','就放在這裡',()=>end(at)),el('p','如果不對，請在下面打出正確位置。'));
      w.append(el('p','請照下面的內文，原樣打出夾注「之前」的句子：'),show(body),input,warn);
      const row=el('div','');row.className='row';
      row.append(el('button','確定',()=>{
        const found=locate(body,input.value);
        if(found.length===1)return end(found[0]);
        warn.textContent=found.length?`內文有 ${found.length} 處相同，請往前多打幾個字。`:'內文找不到這句，請照上面的內文再打一次。';
      }),el('button','先放頁末',()=>end(null)),el('button','放棄轉錄',()=>{end(null);d.close()}));
      w.append(row);w.oncancel=e=>e.preventDefault();d.append(w);w.showModal();
    });
  }

  go.onclick=async()=>{
    skip=false;
    const crops=files.map((_,i)=>boxFor(i)),bad=crops.findIndex(r=>!r||r[2]<.05||r[3]<.05);
    if(bad>=0)return msg.textContent='請在第 '+(bad+1)+' 張上框出內文範圍';
    const cloud=engine.value==='google';
    busy=true;setup.hidden=pick.hidden=true;
    const pages=[],missed=[];
    now=cap=0;paint();prog.hidden=false;
    timer=setInterval(()=>{if(cap>now){now+=(cap-now)*.03;paint()}},300);
    let page=0;
    let part=0,parts=1; // 有註解框的頁面分兩段辨識
    const step=(at,to)=>move((page+(part+at)/parts)/files.length,to===undefined?undefined:(page+(part+to)/parts)/files.length);
    try{
      if(!cloud){
        msg.textContent='準備辨識元件中（第一次需要下載，請稍候）…';
        await load();
        worker=await Tesseract.createWorker(dir.value,1,{logger:m=>{if(m.status==='recognizing text')step(m.progress*.98)}});
        if(dir.value==='chi_tra_vert')await worker.setParameters({tessedit_pageseg_mode:'5'});
      }
      for(let i=0;i<files.length&&!stop;i++){
        const note=notebox[i]&&notebox[i][2]>.02&&notebox[i][3]>.02?notebox[i]:null;
        page=i;part=0;parts=note?2:1;step(0);
        msg.textContent=`轉錄中：第 ${i+1} 張，共 ${files.length} 張。請不要關閉畫面。`;
        const raw0=await bitmap(files[i]),b=rotate(raw0,angles[i]??=detect(raw0));raw0.close();
        const read=async(box,shape)=>{
          const c=el('canvas',''),sw=box[2]*b.width,sh=box[3]*b.height,k=Math.min(1,(cloud?2600:2200)/Math.max(sw,sh));
          c.width=Math.round(sw*k);c.height=Math.round(sh*k);
          c.getContext('2d').drawImage(b,box[0]*b.width,box[1]*b.height,sw,sh,0,0,c.width,c.height);
          let t;
          if(shape){
            const m=el('canvas',''),z=Math.min(1,1000/Math.max(c.width,c.height));
            m.width=Math.max(1,Math.round(c.width*z));m.height=Math.max(1,Math.round(c.height*z));
            const g=m.getContext('2d');g.drawImage(c,0,0,m.width,m.height);
            shape.lines=layout(g.getImageData(0,0,m.width,m.height).data,m.width,m.height);
          }
          if(cloud)t=await gocr(c,step);
          else{const{data}=await worker.recognize(c);t=await review(c,data,i+1)}
          c.width=c.height=0;return t;
        };
        const shape={},raw=await read(crops[i],shape),para=paragraphs(raw,shape.lines);
        let text=para.text;
        if(note&&!stop){
          part=1;
          const r=await merge(text,await read(note),q=>stop?null:askNote(q,i+1));text=r.text;
          if(r.missed)missed.push(i+1);
        }
        b.width=b.height=0;if(text)pages.push({text,indent:para.indent,known:shape.lines.length>2});
        step(1);
      }
      if(stop)return;
      // 下一頁沒有低格起行，代表同一段接續
      const text=pages.reduce((all,p)=>!all?p.text:all+(p.known&&!p.indent?'':'\n')+p.text,'');
      if(!text)throw new Error('沒有辨識到文字，請確認排版方向、框選範圍與照片清晰度');
      const id=newId();notes[id]={title:name.value.trim()||'圖譯 '+new Date().toLocaleDateString('zh-TW'),ext:'txt',orig:text,md:null,folder:home(),own:true};
      put(id);d.close();openNote(id);
      if(missed.length)alert('第 '+missed.join('、')+' 張有註解放在該頁文末，請手動移到正確位置。');
    }catch(e){
      if(stop)return;
      msg.textContent='轉錄失敗：'+(e.message||e);setup.hidden=pick.hidden=false;
    }finally{clearInterval(timer);prog.hidden=true;busy=false;close.textContent='取消';worker?.terminate();worker=null}
  };
  document.body.append(d);d.showModal();
};
}
