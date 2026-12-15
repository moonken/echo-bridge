import {env,pipeline} from 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.8.1';
env.allowLocalModels=false;
env.useBrowserCache=true;
env.backends.onnx.wasm.numThreads=1;
let engine;
self.onmessage=async({data:m})=>{
 try{
  if(m.type==='load'){
   const model=m.source==='zh'?'Xenova/opus-mt-zh-en':'Xenova/opus-mt-en-zh';
   const totals=new Map();
   engine=await pipeline('translation',model,{device:'wasm',dtype:'q8',progress_callback(p){
    if(p.status==='progress'&&p.file&&p.total){totals.set(p.file,{loaded:p.loaded,total:p.total});let loaded=0;for(const f of totals.values())loaded+=f.loaded;
    self.postMessage({type:'progress',loaded});}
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
