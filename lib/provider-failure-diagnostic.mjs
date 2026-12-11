const BODY_LIMIT=4096;
const numeric=value=>{const text=String(value??'').trim();return /^\d{1,13}$/.test(text)&&Number.isSafeInteger(Number(text))?Number(text):null;};
const headerNames=['x-ratelimit-limit','x-ratelimit-remaining','x-ratelimit-reset','ratelimit-limit','ratelimit-remaining','ratelimit-reset'];

// Never log raw headers, message text, URLs, credentials or provider payloads.
export function providerFailureFields(status,headers,payload,now=Date.now()){
 const rawRetry=headers?.get?.('retry-after');
 const output={event:'mls-provider-failure',status:Number.isInteger(status)?status:0,retryAfterHeaderPresent:rawRetry!==null&&rawRetry!==undefined};
 if(output.retryAfterHeaderPresent){
  const text=String(rawRetry).trim();
  const parsed=/^\d+$/.test(text)?Number(text):Math.ceil((Date.parse(text)-now)/1000);
  if(Number.isFinite(parsed)&&parsed>=0)output.providerRetryAfterSeconds=Math.min(86400,Math.ceil(parsed));
 }
 const limits={};
 for(const name of headerNames){const n=numeric(headers?.get?.(name));if(n!==null)limits[name]=n;}
 if(Object.keys(limits).length)output.rateLimitHeaders=limits;
 const code=payload?.D?.Code??payload?.error?.code??payload?.Code??payload?.code;
 if(/^\d{1,6}$/.test(String(code??'')))output.providerCode=Number(code);
 const message=payload?.D?.Message??payload?.error?.message?.value??payload?.error?.message??payload?.Message??payload?.message;
 if(typeof message==='string'&&message.length<=1000){
  if(/too many (?:concurrent|simultaneous) requests|concurrent request limit|concurrency limit (?:exceeded|reached)/i.test(message))output.classification='concurrency';
  else if(/(?:daily|monthly) (?:request )?(?:quota|limit) (?:exceeded|reached)|quota (?:has been )?exceeded/i.test(message))output.classification='quota';
  else if(/rate limit(?:s)? (?:exceeded|reached)|too many requests/i.test(message))output.classification='rate';
 }
 return output;
}

export async function recordProviderFailure(response,{report=entry=>console.warn('MLS provider failure',JSON.stringify(entry)),now=Date.now,timeoutMs=1000}={}){
 let reader,timer,payload,bodyState='unavailable';
 try{
  reader=response.body?.getReader?.();
  if(reader){
   const read=(async()=>{
    const parts=[];let size=0;
    for(;;){
     const {done,value}=await reader.read();
     if(done)break;
     size+=value.byteLength;
     if(size>BODY_LIMIT){bodyState='too-large';return;}
     parts.push(value);
    }
    const bytes=new Uint8Array(size);let offset=0;for(const part of parts){bytes.set(part,offset);offset+=part.byteLength;}
    try{payload=JSON.parse(new TextDecoder().decode(bytes));bodyState='json';}catch{bodyState='not-json';}
   })();
   await Promise.race([read,new Promise(resolve=>{timer=setTimeout(()=>{bodyState='timeout';resolve();},timeoutMs);})]);
  }
 }catch{bodyState='unavailable';}
 finally{
  if(timer)clearTimeout(timer);
  if(reader){try{Promise.resolve(reader.cancel()).catch(()=>{});}catch{}}
 }
 try{report({...providerFailureFields(response.status,response.headers,payload,now()),bodyState});}catch{}
}
