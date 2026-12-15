import {env,pipeline} from 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.8.1';
env.allowLocalModels=false;
const CONFIG_MIRROR='https://beta.hf-mirror.com';
const WEIGHT_MIRROR='https://hf-mirror.net';
const REVISIONS={
 'opus-mt-zh-en':'39d480d52a9ea3065a1f117adfe4dbc55de10e6f',
 'opus-mt-en-zh':'046f55aec303cdee3e0318604406d4df20f1e8ea'
};
env.remoteHost=CONFIG_MIRROR+'/';
const fetchOriginal=self.fetch.bind(self);
self.fetch=(input,options)=>{
 const original=new URL(input instanceof Request?input.url:input,self.location.href);
 if(/(^|\.)(huggingface\.co|hf\.co)$/i.test(original.hostname))return Promise.reject(new Error('Hugging Face download blocked: mirror-only mode'));
 if(original.origin!==CONFIG_MIRROR)return fetchOriginal(input,options);
 const match=original.pathname.match(/^\/Xenova\/(opus-mt-(?:zh-en|en-zh))\/resolve\/[^/]+\/(.+)$/);
 if(!match)return fetchOriginal(input,{...options,redirect:'error'});
 const [,name,file]=match, revision=REVISIONS[name];
 const direct=file.startsWith('onnx/')
  ? WEIGHT_MIRROR+'/Xenova/'+name+'/resolve/'+revision+'/'+file
  : CONFIG_MIRROR+'/api/resolve-cache/models/Xenova/'+name+'/'+revision+'/'+file;
 return fetchOriginal(direct,{...options,redirect:'error'});
};
env.useBrowserCache=true;
env.backends.onnx.wasm.numThreads=1;
let engine;
self.onmessage=async({data:m})=>{
 try{
  if(m.type==='load'){
   const model=m.source==='zh'?'Xenova/opus-mt-zh-en':'Xenova/opus-mt-en-zh';
   const totals=new Map();
   const weightBytes=113112546; // Quantized encoder + merged decoder.
   function emitProgress(){
    let loaded=0;for(const n of totals.values())loaded+=n;
    self.postMessage({type:'progress',loaded,total:weightBytes});
   }
   engine=await pipeline('translation',model,{device:'wasm',dtype:'q8',revision:REVISIONS[model.split('/')[1]],progress_callback(p){
    if(!p.file?.endsWith('.onnx'))return;
    if(p.status==='progress'&&Number.isFinite(p.loaded)){totals.set(p.file,p.loaded);emitProgress();}
    if(p.status==='done'){
     const size=p.file.includes('encoder_model')?52899742:p.file.includes('decoder_model_merged')?60212804:0;
     if(size){totals.set(p.file,Math.max(totals.get(p.file)||0,size));emitProgress();}
    }
   }});
   self.postMessage({type:'ready'});
  }
  if(m.type==='translate'){
   if(!engine)throw new Error('Not ready');
   const texts=m.text.match(/[^。！？.!?\n]+[。！？.!?]?|[。！？.!?]+/gu)||[m.text];
   const fragments=texts.flatMap(t=>Array.from(t.trim()).reduce((parts,c,i)=>{if(i%145===0)parts.push('');parts[parts.length-1]+=c;return parts},[]));
   const output=[];
   for(const f of fragments){const result=await engine(f,{max_new_tokens:180,num_beams:1});if(result?.[0]?.translation_text)output.push(result[0].translation_text);}
   self.postMessage({type:'translated',id:m.id,text:output.join(m.target==='zh'?'':' ')});
  }
 }catch(e){self.postMessage({type:'error',id:m.id,message:String(e?.message||e)})}
};
