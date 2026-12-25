/* 圖譯：拍下的書頁轉成 txt。照片只在這台裝置處理，不上傳、不儲存 */
{
const LIB='https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js';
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

open.onclick=()=>{
  let files=[],img=null,box=null,stop=false,worker=null,busy=false;
  const d=el('dialog','');d.id='ocrbox';
  const add=(...a)=>(d.append(...a),a[0]);
  add(el('h2','圖譯'));
  const msg=add(el('p','第一步：選擇書頁照片（可一次選很多張）。照片不會上傳或儲存。'));
  const pick=el('label','選擇照片');pick.className='btn';
  const input=el('input','');input.type='file';input.accept='image/*';input.multiple=true;input.hidden=true;pick.append(input);add(pick);
  const setup=add(el('div',''));setup.hidden=true;
  const sample=el('select',''),cv=el('canvas',''),dir=el('select',''),name=el('input','');
  sample.ariaLabel='示範頁';dir.ariaLabel='排版方向';name.ariaLabel='文件名稱';name.placeholder='文件名稱（例如書名）';
  for(const[v,t]of[['chi_tra_vert','直排（由右到左）'],['chi_tra','橫排']]){const o=el('option',t);o.value=v;dir.append(o)}
  const go=el('button','開始轉錄');
  setup.append(el('p','第二步：在示範頁上用手指（或滑鼠）斜向拖出一個框，只框住內文。頁碼、頁首、頁尾留在框外。其他照片會照同樣位置裁切，請盡量用同樣的角度和距離拍攝。'),sample,cv,dir,name,go);
  const close=add(el('button','取消',()=>{
    if(busy&&close.textContent!=='確定放棄')return close.textContent='確定放棄';
    d.close();
  }));
  d.onclose=()=>{stop=true;worker?.terminate();d.remove()};
  d.oncancel=e=>{if(busy)e.preventDefault()};

  const bitmap=f=>createImageBitmap(f).catch(()=>{throw new Error('無法讀取「'+f.name+'」，請改用 JPG 或 PNG')});
  function draw(){
    const g=cv.getContext('2d');g.drawImage(img,0,0,cv.width,cv.height);
    if(!box)return;
    const[x,y,w,h]=[box[0]*cv.width,box[1]*cv.height,box[2]*cv.width,box[3]*cv.height];
    g.fillStyle='#0008';g.beginPath();g.rect(0,0,cv.width,cv.height);g.rect(x,y,w,h);g.fill('evenodd');
    g.strokeStyle='#e33';g.lineWidth=4;g.strokeRect(x,y,w,h);
  }
  async function show(){
    try{
      img?.close();img=await bitmap(files[sample.value]);
      cv.width=Math.min(1000,img.width);cv.height=Math.round(img.height*cv.width/img.width);draw();
    }catch(e){msg.textContent=e.message}
  }
  let start=null;
  const at=e=>{const r=cv.getBoundingClientRect(),n=v=>Math.min(1,Math.max(0,v));return[n((e.clientX-r.left)/r.width),n((e.clientY-r.top)/r.height)]};
  cv.onpointerdown=e=>{start=at(e);cv.setPointerCapture(e.pointerId)};
  cv.onpointermove=e=>{if(!start)return;const p=at(e);box=[Math.min(p[0],start[0]),Math.min(p[1],start[1]),Math.abs(p[0]-start[0]),Math.abs(p[1]-start[1])];draw()};
  cv.onpointerup=cv.onpointercancel=()=>start=null;
  input.onchange=()=>{
    files=[...input.files].sort((a,b)=>a.name.localeCompare(b.name,'zh-Hant',{numeric:true}));
    if(!files.length)return;
    sample.textContent='';files.forEach((f,i)=>{const o=el('option','示範頁：第 '+(i+1)+' 張');o.value=i;sample.append(o)});
    box=null;setup.hidden=false;msg.textContent='已選 '+files.length+' 張，會依檔名順序轉錄。';show();
  };
  sample.onchange=show;

  go.onclick=async()=>{
    if(!box||box[2]<.05||box[3]<.05)return msg.textContent='請先在示範頁上框出內文範圍';
    busy=true;setup.hidden=pick.hidden=true;
    const pages=[];
    try{
      msg.textContent='準備辨識元件中（第一次需要下載，請稍候）…';
      await load();
      worker=await Tesseract.createWorker(dir.value);
      if(dir.value==='chi_tra_vert')await worker.setParameters({tessedit_pageseg_mode:'5'});
      for(let i=0;i<files.length&&!stop;i++){
        msg.textContent=`轉錄中：第 ${i+1} 張，共 ${files.length} 張。請不要關閉畫面。`;
        const b=await bitmap(files[i]),c=el('canvas',''),sw=box[2]*b.width,sh=box[3]*b.height,k=Math.min(1,2200/Math.max(sw,sh));
        c.width=Math.round(sw*k);c.height=Math.round(sh*k);
        c.getContext('2d').drawImage(b,box[0]*b.width,box[1]*b.height,sw,sh,0,0,c.width,c.height);b.close();
        pages.push(tidyText((await worker.recognize(c)).data.text));
        c.width=c.height=0;
      }
      if(stop)return;
      const text=pages.filter(Boolean).join('\n');
      if(!text)throw new Error('沒有辨識到文字，請確認排版方向、框選範圍與照片清晰度');
      const id=newId();notes[id]={title:name.value.trim()||'圖譯 '+new Date().toLocaleDateString('zh-TW'),ext:'txt',orig:text,md:null,folder:home(),own:true};
      put(id);d.close();openNote(id);
    }catch(e){
      if(stop)return;
      msg.textContent='轉錄失敗：'+(e.message||e);setup.hidden=pick.hidden=false;
    }finally{busy=false;close.textContent='取消';worker?.terminate();worker=null}
  };
  document.body.append(d);d.showModal();
};
}
