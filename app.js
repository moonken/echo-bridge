'use strict';
const $=id=>document.getElementById(id), SR=window.SpeechRecognition||window.webkitSpeechRecognition;
const speechRates=[0.60,0.75,0.92],defaultRate=0.75;
const languages={zh:{name:'中文',speech:'zh-CN'},en:{name:'English',speech:'en-US'}};
const examples=[
 ['各位下午好，欢迎来到今天的工作坊。','Good afternoon, everyone. Welcome to today’s workshop.'],
 ['我们先花两分钟做个自我介绍。','Let’s take two minutes to introduce ourselves.'],
 ['如果有什么问题，请随时举手。','If you have any questions, feel free to raise your hand.']
];
let radioSession=null, radioPrepared=false, readyJob=0, autoPreparing=false, automaticProbe=0;
let source='zh',target='en',rows=[],epoch=0,currentJob=0,phase='idle',wanted=false,recognizer=null,restartTimer,demoTimer,demoStep=0,awakeAt=0,interim='',model=null,modelPair='',voice=null,voiceTimer,afterVoice=null,noSpeech=0,flushing=0,preparing=null,writer=Promise.resolve();
const fmt=t=>String(t).padStart(2,'0');
const report=(message,kind='')=>{$('status').textContent=message;$('state').className='state '+kind;};
function packProgress(message,ratio){
 $('packProgress').hidden=false;$('progressLabel').textContent=message;
 if(typeof ratio==='number')$('progress').value=ratio;else $('progress').removeAttribute('value');
}
function hideProgress(){$('packProgress').hidden=true;}
function cancelPreparation(){
 if(phase!=='loading')return;
 currentJob++;automaticProbe++;preparing?.abort();autoPreparing=false;
 phase='idle';hideProgress();report('已取消准备');hint('已停止下载。需要时可手动重试。');label();
}
const hint=(message='')=>{$('notice').textContent=message;$('notice').hidden=!message;};
function label(){
 if(phase==='loading'&&$('packProgress').hidden)packProgress('正在准备翻译包…');
 if(phase!=='loading')hideProgress();
 $('startLabel').textContent=phase==='loading'?'取消准备':wanted?'停止听译':'开始听译';
 $('micIcon').textContent=wanted?'■':'●';$('swap').disabled=wanted||Boolean(radioSession)||phase==='loading'||phase==='demo'||flushing>0||Boolean(recognizer);
 $('demo').textContent=phase==='demo'?'停止示例':'体验示例';$('demo').disabled=wanted||Boolean(radioSession)||phase==='loading';
 $('translate').disabled=wanted||Boolean(radioSession)||phase==='loading'||phase==='demo';
 $('speechRate').disabled=$('autoSpeak').disabled=!('speechSynthesis' in window);
 $('start').classList.toggle('desktop-live',wanted);
 $('start').disabled=phase==='loading'||Boolean(radioSession);
 $('input').disabled=phase==='loading';
 for(const b of document.querySelectorAll('.listen-row'))b.disabled=phase==='loading';
 updateCounts();
 updateRadio();
}
function timeLine(now=Date.now()){const sec=awakeAt?Math.max(0,Math.floor((now-awakeAt)/1000)):0;return fmt(Math.floor(sec/60))+':'+fmt(sec%60);}
setInterval(()=>{if(awakeAt&&(wanted||phase==='demo'))$('clock').textContent=timeLine()},250);
function languageLabels(){
 $('sourceLabel').textContent=languages[source].name;$('targetLabel').textContent=languages[target].name;
 $('srcCode').textContent=source.toUpperCase();$('destCode').textContent=target.toUpperCase();
 $('input').placeholder=source==='zh'?'请输入中文，例如：请问下一班去市中心的地铁几点到？':'Enter English, for example: When is the next train to the city centre?';
}
function updateCounts(){
 $('count').textContent=rows.length+' 段记录';
 $('empty').hidden=Boolean(rows.length||interim);
 const blocked=phase==='loading'||!rows.length;
 $('clear').disabled=blocked;
 $('copy').disabled=blocked;$('save').disabled=blocked;
}
function showInterim(s=''){
 interim=s.trim();$('interim').textContent=interim;$('partial').hidden=!interim;updateCounts();
}
function makeRow(text,kind){
 const item={text,from:source,to:target,translation:'',time:timeLine(),kind,epoch};
 const row=document.createElement('article');row.className='line';
 const left=document.createElement('div'),right=document.createElement('div'),stamp=document.createElement('small'),orig=document.createElement('p'),dest=document.createElement('p');
 stamp.textContent=item.time+' · '+item.from.toUpperCase()+' → '+item.to.toUpperCase()+(kind==='demo'?' · 示例':kind==='text'?' · 文字':'');orig.lang=languages[item.from].speech;orig.textContent=text;
 right.className='translated';dest.lang=languages[item.to].speech;dest.className='waiting';dest.textContent='正在翻译…';
 left.append(stamp,orig);right.append(dest);row.append(left,right);
 const list=$('rows'),atBottom=list.scrollHeight-list.scrollTop-list.clientHeight<75;
 list.append(row);if(atBottom)list.scrollTop=list.scrollHeight;
 item.right=right;item.dest=dest;rows.push(item);updateCounts();return item;
}
function finishRow(item,result){
 if(item.epoch!==epoch||!result)return;
 item.translation=result;item.dest.className='';item.dest.textContent=result;
 if('speechSynthesis' in window){
  const play=document.createElement('button');play.className='listen-row';play.disabled=phase==='loading';play.textContent='听译文';play.type='button';play.onclick=()=>speak(item);item.right.append(play);
  if($('autoSpeak').checked)speak(item);
 }
}
function failRow(item,message){if(item.epoch===epoch){item.dest.className='failed';item.dest.textContent=message}}
function stopVoice(){clearTimeout(voiceTimer);if(voice){voice=null;window.speechSynthesis?.cancel();}afterVoice=null;}
function resumeListen(delay=280){
 clearTimeout(restartTimer);
 if(wanted&&!recognizer&&!voice)restartTimer=setTimeout(()=>{if(wanted&&!recognizer&&!voice)beginRecognition()},delay);
}
function speak(item){
 if(!item.translation||!window.SpeechSynthesisUtterance||!window.speechSynthesis)return;
 stopVoice();
 const u=new SpeechSynthesisUtterance(item.translation);u.lang=languages[item.to].speech;const speed=Number($('speechRate').value);u.rate=speechRates.includes(speed)?speed:defaultRate;
 const localVoice=window.speechSynthesis.getVoices().find(v=>v.localService&&v.lang.toLowerCase().startsWith(item.to));
 if(localVoice)u.voice=localVoice;
 voice=u;
 const done=()=>{if(voice!==u)return;clearTimeout(voiceTimer);voice=null;afterVoice=null;if(wanted){report('继续聆听','live');resumeListen(360)}};
 const launch=()=>{if(voice!==u)return;try{u.onend=done;u.onerror=done;window.speechSynthesis.speak(u);voiceTimer=setTimeout(()=>{if(voice===u){window.speechSynthesis.cancel();done()}},Math.min(160000,Math.max(9500,item.translation.length*175/u.rate)));}catch{done()}};
 if(wanted&&recognizer){report('朗读译文 · 暂停拾音','live');showInterim();afterVoice=launch;try{recognizer.abort()}catch{afterVoice=null;launch()}}
 else launch();
}
function modelMessage(error){
 if(error?.name==='NotSupportedError'||!window.Translator)return '这台设备暂不支持内置翻译。请在新版桌面 Chrome 外部标签页打开；仍可点「体验示例」。';
 if(error?.name==='NotAllowedError')return '浏览器没有允许准备语言包。请在独立的 Chrome 标签页里再点一次，检查浏览器设置。';
 return '语言包准备失败。请检查网络和可用空间后重试，也可先看示例。';
}
async function prepare(job){
 const key=source+'/'+target;
 if(model&&modelPair===key)return model;
 let active=true;
 const abort=new AbortController();preparing=abort;flushing++;
 try{
  const options={sourceLanguage:source,targetLanguage:target};
  const ready=window.Translator?await window.Translator.availability(options):'unavailable';
  if(job!==currentJob)throw new DOMException('Cancelled','AbortError');
  if(ready==='unavailable'){
   if(!window.Worker||!window.WebAssembly)throw new DOMException('Unsupported','NotSupportedError');
   const created=await loadMobileModel(job,abort.signal);
   if(job!==currentJob){created.destroy();throw new DOMException('Cancelled','AbortError')}
   model?.destroy?.();model=created;modelPair=key;return model;
  }
  if(ready!=='available'){report('首次准备翻译语言包');packProgress('正在准备 Chrome 语言包…');hint('首次需要下载语言包，请保持页面打开。麦克风还未打开。')}
  const timer=setTimeout(()=>abort.abort(),90000);
  let created;
  try{
   created=await window.Translator.create({...options,signal:abort.signal,monitor(m){
    m.addEventListener('downloadprogress',e=>{if(!active||job!==currentJob)return;const n=Math.max(0,Math.min(1,e.loaded));packProgress(n>=1?'下载完成，正在初始化…':'Chrome 语言包 '+Math.round(n*100)+'%',n);});
   }});
  }finally{clearTimeout(timer)}
  if(job!==currentJob){created.destroy?.();throw new DOMException('Cancelled','AbortError')}
  model?.destroy?.();model=created;modelPair=key;return model;
 }finally{active=false;if(preparing===abort)preparing=null;flushing--;label()}
}
function addSpeech(text){
 if(!text||!model)return Promise.resolve();const item=makeRow(text,'mic'),localModel=model;
 flushing++;label();
 writer=writer.catch(()=>{}).then(async()=>{
  if(item.epoch!==epoch)return;
  try{const t=await localModel.translate(text);finishRow(item,String(t||'').trim());if(!t)failRow(item,'没有返回译文。')}
  catch{failRow(item,'本句未译出，原文已保留。')}
 }).finally(()=>{flushing--;label()});
}
function doneMic(message='已停止听译',kind=''){
 wanted=false;phase='idle';clearTimeout(restartTimer);stopVoice();showInterim();report(message,kind);label();
 if(recognizer){try{recognizer.stop()}catch{}}
}
function beginRecognition(){
 if(!wanted||!SR||recognizer)return;
 const r=new SR();recognizer=r;r.lang=languages[source].speech;r.continuous=true;r.interimResults=true;r.maxAlternatives=1;
 r.onstart=()=>{if(recognizer!==r||!wanted)return;report('正在聆听','live')};
 r.onresult=e=>{
  if(recognizer!==r||(!wanted&&phase!=='idle'))return;
  noSpeech=0;const pending=[];
  for(let i=e.resultIndex;i<e.results.length;i++){const result=e.results[i], txt=(result[0]?.transcript||'').trim();if(!txt)continue;if(result.isFinal)addSpeech(txt);else pending.push(txt)}
  showInterim(wanted?pending.join(source==='zh'?'':' '):'');
 };
 r.onerror=e=>{
  if(recognizer!==r||!wanted)return;
  if(e.error==='aborted'&&voice)return;
  if(e.error==='no-speech'){noSpeech++;if(noSpeech<4){report('没听清，继续聆听','live');return}}
  const explains={'not-allowed':'未获麦克风权限。请在地址栏网站设置允许麦克风，再点「开始听译」。','service-not-allowed':'浏览器不允许使用语音识别服务。可以改用文字试译。','audio-capture':'找不到可用麦克风，请检查输入设备。',network:'无法连接浏览器的语音识别服务。请检查网络，或改用文字试译。','no-speech':'一直没收到语音。请检查麦克风，再试一次。'};
  doneMic('听译已停止','bad');hint(explains[e.error]||'语音识别被中断，请重新开始。');
 };
 r.onend=()=>{
  if(recognizer!==r)return;
  recognizer=null;showInterim();label();
  if(afterVoice){const f=afterVoice;afterVoice=null;f();return;}
  if(wanted&&!voice)resumeListen(Math.min(1100,280+noSpeech*200));
 };
 try{r.start()}catch{recognizer=null;doneMic('无法打开语音识别','bad');hint('浏览器未能启动识别，请刷新后重试。')}
}
async function begin(){
 if(phase==='loading'){cancelPreparation();return;}
 if(wanted){doneMic();return}
 if(radioSession)return;
 if(phase==='demo')stopDemo();
 if(recognizer){hint('上一次语音识别正在结束，请稍后再试。');return}
 if(!SR){report('此浏览器不支持语音识别','bad');hint('请用桌面 Chrome，或点「体验示例」查看字幕效果。');return;}
 stopVoice();const job=++currentJob;phase='loading';report('正在准备听译');hint();label();
 try{await prepare(job);if(job!==currentJob)return;
  wanted=true;phase='live';noSpeech=0;awakeAt=Date.now();$('clock').textContent='00:00';hint();report('正在等待麦克风…','live');label();beginRecognition();
 }catch(e){if(job!==currentJob)return;phase='idle';report('无法开始听译','bad');hint(modelMessage(e));label();}
}
function stopDemo(){clearTimeout(demoTimer);if(phase==='demo'){phase='idle';showInterim();report('示例已结束');label()}}
function demo(){
 if(phase==='demo'){stopDemo();return}if(wanted||phase==='loading')return;
 phase='demo';demoStep=0;awakeAt=Date.now();$('clock').textContent='00:00';report('预录示例 · 没有开麦','live');hint('这是预写的双语字幕示例，不代表麦克风或翻译模型已经启动。');label();
 function step(){
  if(phase!=='demo')return;
  if(demoStep===examples.length){stopDemo();return}
  const pair=examples[demoStep++],i=source==='zh'?0:1;
  showInterim(pair[i]);demoTimer=setTimeout(()=>{if(phase!=='demo')return;showInterim();finishRow(makeRow(pair[i],'demo'),pair[1-i]);demoTimer=setTimeout(step,700)},500);
 }step();
}
async function fromText(e){
 e.preventDefault();const text=$('input').value.trim();
 if(!text){$('input').focus();hint('先输入一段要翻译的文字。');return}
 if(wanted||radioSession||phase==='loading'||phase==='demo')return;
 const job=++currentJob;phase='loading';report('正在准备翻译');hint();label();
 let item=null;
 try{const m=await prepare(job);if(job!==currentJob)return;
   const chunks=text.match(/[\s\S]{1,400}/gu)||[];
   item=makeRow(text,'text');
   const output=[];for(const chunk of chunks){if(job!==currentJob||item.epoch!==epoch)return;output.push(await m.translate(chunk))}
   if(job!==currentJob)return;
   const result=output.join(item.to==='zh'?'':' ').trim();if(result){finishRow(item,result);$('input').value='';hint();report('文字翻译完成')}else{failRow(item,'没有返回译文。');report('没有返回译文','bad')}
 }catch(err){if(job===currentJob){if(item)failRow(item,'本段未译出，原文已保留。');report('暂时无法翻译','bad');hint(item?'翻译没有完成，请稍后再试。':modelMessage(err));}}
 finally{if(job===currentJob){phase='idle';label()}}
}
function textOutput(){return rows.map(r=>r.time+(r.kind==='demo'?' [示例]':'')+'  '+r.from.toUpperCase()+' → '+r.to.toUpperCase()+'\n'+r.text+'\n'+(r.translation||'[暂无译文]')).join('\n\n');}
async function loadMobileModel(job, signal){
  report('正在准备手机翻译包');
  hint((autoPreparing?'正在自动下载当前方向的翻译包。':'正在下载当前方向的翻译包。')+' 约 120 MB／方向，建议用 Wi‑Fi。麦克风未打开。');
  try{return await loadWorkerModel(job,signal,true);}
  catch(e){
    if(signal.aborted||job!==currentJob)throw new DOMException('Cancelled','AbortError');
    if(navigator.onLine===false)throw e;
    report('镜像未完成，改用原站');
    return await loadWorkerModel(job,signal,false);
  }
}
function loadWorkerModel(job,signal,mirror){
 const name=mirror?'HF-Mirror':'Hugging Face';
 packProgress('正在连接 '+name+'…');
 let worker;
 try{worker=new Worker('translate-worker.mjs?v=mirror-1',{type:'module'});}catch(err){return Promise.reject(err)}
 return new Promise((resolve,reject)=>{
  let ready=false,closed=false,seq=0,timer;const pending=new Map();
  const error=e=>{if(closed)return;closed=true;clearTimeout(timer);worker.terminate();signal.removeEventListener('abort',abort);for(const q of pending.values())q.reject(e);pending.clear();if(!ready)reject(e);};
  const abort=()=>error(new DOMException('Cancelled','AbortError'));
  const arm=()=>{clearTimeout(timer);timer=setTimeout(()=>error(new Error('Model download stalled')),75000);};
  arm();signal.addEventListener('abort',abort,{once:true});if(signal.aborted){abort();return;}
  worker.onerror=()=>error(new Error('Mobile model could not load'));
  worker.onmessage=({data:m})=>{
   if(m.type==='progress'&&!ready&&job===currentJob){
    arm();const n=Math.min(1,m.loaded/m.total),mb=(m.loaded/1e6).toFixed(1),total=(m.total/1e6).toFixed(1);
    packProgress(n>=1?name+' 下载完成，正在初始化…':name+' · '+Math.floor(n*100)+'% · '+mb+' / '+total+' MB',n);
   }
   if(m.type==='error'&&m.id==null){error(new Error(m.message));return}
   if(m.type==='ready'&&!ready){
    ready=true;clearTimeout(timer);signal.removeEventListener('abort',abort);
    resolve({translate(text){return new Promise((ok,no)=>{
     if(closed){no(new Error('Mobile model closed'));return;}
     const id=++seq;pending.set(id,{resolve:ok,reject:no});worker.postMessage({type:'translate',id,text,target});
    })},destroy(){error(new Error('Model closed'))}});
   }
   if(m.id!=null&&pending.has(m.id)){const q=pending.get(m.id);pending.delete(m.id);if(m.type==='translated')q.resolve(m.text);else if(m.type==='error')q.reject(new Error(m.message));}
  };
  worker.postMessage({type:'load',source,mirror});
 });
}

function radioReady(){return Boolean(radioPrepared&&model&&modelPair===source+'/'+target);}
function updateRadio(){
 const talk=$('talk'),sess=radioSession,ready=radioReady();
 talk.classList.toggle('recording',Boolean(sess?.held));
 $('talkLabel').textContent=sess?.held?'松手翻译':sess?'正在翻译…':phase==='loading'?'正在准备…':ready?'按住说话':'准备对讲';
 $('radioHint').textContent=!SR?'此浏览器不支持麦克风识别，可以用文字试译。':sess?.held?(sess.started?'正在听，一次说一小句。':'麦克风启动后再开口。'):sess?'已松手，正在处理。':ready?'按住说一句，松手后显示译文。':'首次先准备，随后按住说话。';
 talk.disabled=!SR||phase==='loading'||wanted||phase==='demo'||Boolean(sess&&!sess.held);
 $('tapTalk').hidden=!ready;$('tapTalk').disabled=talk.disabled||Boolean(sess&&sess.held&&!sess.tap);
 $('tapTalk').textContent=sess?.tap&&sess.held?'结束并翻译':'点按说话';
}
async function readyRadio(automatic=false){
 if(wanted||phase==='demo'||(!SR&&!automatic&&phase!=='loading'))return;
 if(phase==='loading'){
  if(readyJob!==currentJob)return;
  cancelPreparation();return;
 }
 if(radioReady()||radioSession)return;
 const job=++currentJob;readyJob=job;autoPreparing=automatic;phase='loading';hint();report(automatic?'正在自动准备翻译包':'正在准备对讲');label();
 try{await prepare(job);if(job!==currentJob)return;radioPrepared=true;hint();report(SR?'对讲已就绪':'翻译包已就绪，可输入文字');}
 catch(e){if(job!==currentJob)return;hint(modelMessage(e));report('准备失败','bad');}
 finally{if(job===currentJob){autoPreparing=false;phase='idle';label();}}
}
async function maybeAutoPrepare(){
 if(!window.Worker||!window.WebAssembly||phase!=='idle'||radioReady())return;
 const probe=++automaticProbe, from=source, to=target;
 let needsPack=!window.Translator;
 if(!needsPack){try{needsPack=await window.Translator.availability({sourceLanguage:from,targetLanguage:to})==='unavailable'}catch{return}}
 if(!needsPack||probe!==automaticProbe||source!==from||target!==to||phase!=='idle'||radioReady())return;
 if(navigator.onLine===false){hint('目前离线，联网后会自动准备当前方向的翻译包。');window.addEventListener('online',()=>{if(probe===automaticProbe)void maybeAutoPrepare();},{once:true});return;}
 void readyRadio(true);
}
function startRadio(tap=false){
 if(!radioReady()||!SR||radioSession||phase!=='idle'||wanted||recognizer)return false;
 stopVoice();hint();showInterim();awakeAt=Date.now();$('clock').textContent='00:00';
 let r;try{r=new SR()}catch{hint('当前浏览器无法启动麦克风识别，可以先用文字试译。');return false;}
 const s={r,tap,held:true,started:false,ended:false,cancelled:false,results:[],last:'',limit:null,drain:null,epoch,from:source,to:target,adapt:model};
 r.lang=languages[s.from].speech;r.interimResults=true;r.continuous=false;r.maxAlternatives=1;
 radioSession=s;report('正在打开麦克风','live');label();
 s.limit=setTimeout(()=>endRadio(false),20000);
 r.onstart=()=>{
  if(radioSession!==s||s.cancelled)return;
  s.started=true;if(s.held){report('正在收音','live');label();}
  else {try{r.stop()}catch{}}
 };
 r.onresult=e=>{
  if(radioSession!==s||s.cancelled)return;
  const final=[],partial=[];
  for(const x of e.results){const t=(x[0]?.transcript||'').trim();if(t)(x.isFinal?final:partial).push(t);}
  s.results=final;s.last=partial.join(s.from==='zh'?'':' ');
  if(s.held)showInterim([...final,...partial].join(s.from==='zh'?'':' '));
 };
 r.onerror=e=>{
  if(radioSession!==s||s.cancelled)return;
  if(e.error==='no-speech'){s.ended=true;if(!s.held)completeRadio(s);return}
  const map={'not-allowed':'请允许浏览器使用麦克风，再按住说话。','service-not-allowed':'这个浏览器未开通语音识别，可先试文字。','audio-capture':'没有找到可用麦克风。',network:'浏览器无法连接语音识别服务。请检查网络，也可以用文字试译。'};
  clearTimeout(s.limit);clearTimeout(s.drain);s.cancelled=true;radioSession=null;showInterim();label();report('没有录到这句','bad');hint(map[e.error]||'语音识别中断，请重试。');
 };
 r.onend=()=>{s.ended=true;if(radioSession===s&&!s.held)completeRadio(s);};
 try{r.start();return true}catch{clearTimeout(s.limit);radioSession=null;label();report('无法打开麦克风','bad');hint('请用手机浏览器的独立页面打开，不要在内嵌预览里使用。');return false;}
}
function endRadio(cancelled){
 const s=radioSession;if(!s||!s.held)return;
 s.held=false;s.cancelled=cancelled;clearTimeout(s.limit);
 if(cancelled){try{s.r.abort()}catch{};completeRadio(s);return;}
 showInterim();label();report('正在整理这一句');
 if(s.ended){completeRadio(s);return;}
 s.drain=setTimeout(()=>{try{s.r.abort()}catch{};completeRadio(s);},2200);
 if(s.started)try{s.r.stop()}catch{completeRadio(s);}
}
async function completeRadio(s){
 if(radioSession!==s||s.completing)return;
 s.completing=true; clearTimeout(s.limit);clearTimeout(s.drain);showInterim();
 const text=[...s.results,s.last].filter(Boolean).join(s.from==='zh'?'':' ').trim();
 if(s.cancelled||!text||s.epoch!==epoch){
  radioSession=null;label();report(s.cancelled?'已取消这句':s.epoch!==epoch?'字幕已清空':'没听清，请再试一句');return;
 }
 report('正在翻译这一句');const item=makeRow(text,'mic');item.time=timeLine();$('clock').textContent=item.time;
 try{const result=String(await s.adapt.translate(text)||'').trim();if(result){finishRow(item,result);report('译文已就绪');}else{failRow(item,'没有返回译文。');report('没有返回译文','bad');}}
 catch{failRow(item,'这句没译出来，原文仍在。');report('这句没译出来','bad');}
 finally{radioSession=null;label();}
}
const talk=$('talk');
let captured=null,keyHeld=false;
talk.addEventListener('contextmenu',e=>e.preventDefault());
talk.addEventListener('pointerdown',e=>{
 if(!e.isPrimary||e.button!==0||!radioReady()||talk.disabled)return;
 if(startRadio(false)){e.preventDefault();captured=e.pointerId;try{talk.setPointerCapture(e.pointerId)}catch{}}
});
talk.addEventListener('pointerup',e=>{if(e.pointerId===captured){captured=null;endRadio(false);}});
for(const type of ['pointercancel','lostpointercapture'])talk.addEventListener(type,e=>{if(e.pointerId===captured){captured=null;endRadio(true);}});
talk.addEventListener('keydown',e=>{if(!radioReady()||![' ','Enter'].includes(e.key)||e.repeat)return;e.preventDefault();keyHeld=startRadio(false);});
talk.addEventListener('keyup',e=>{if(keyHeld&&[' ','Enter'].includes(e.key)){e.preventDefault();keyHeld=false;endRadio(false);}});
talk.addEventListener('click',e=>{if(!radioReady())readyRadio();else if(e.detail===0&&!radioSession&&!keyHeld&&phase==='idle')startRadio(true);});
$('tapTalk').onclick=()=>{if(radioSession?.held)endRadio(false);else startRadio(true);};
$('cancelPack').onclick=cancelPreparation;$('start').onclick=begin;$('demo').onclick=demo;$('textForm').onsubmit=fromText;
$('swap').onclick=()=>{if($('swap').disabled)return;[source,target]=[target,source];languageLabels();hint();report('已切换翻译方向');label();void maybeAutoPrepare()};
$('copy').onclick=async()=>{try{await navigator.clipboard.writeText(textOutput());report('已复制双语字幕',wanted?'live':'');}catch{hint('浏览器不允许写入剪贴板，请使用「下载 TXT」。')}};
$('save').onclick=()=>{const u=URL.createObjectURL(new Blob(['\ufeff'+textOutput()],{type:'text/plain;charset=utf-8'})),a=document.createElement('a');a.href=u;a.download='声桥-双语字幕.txt';a.click();setTimeout(()=>URL.revokeObjectURL(u),1000)};
$('clear').onclick=()=>{epoch++;rows=[];$('rows').replaceChildren();updateCounts();if(phase!=='loading')report(wanted?'正在聆听':'字幕已清空',wanted?'live':'')};
window.addEventListener('pagehide',()=>{wanted=false;preparing?.abort();endRadio(true);try{recognizer?.abort()}catch{}});
document.addEventListener('visibilitychange',()=>{if(document.hidden)endRadio(true)});
window.addEventListener('blur',()=>{if(radioSession?.held&&radioSession.started&&!radioSession.tap)endRadio(true)});
languageLabels();label();
void maybeAutoPrepare();
