// SPDX-License-Identifier: MIT
// Local candidate for the exact production route. The production zone must
// enforce its own IP-based rate rule; this bounded in-memory fixture is not a
// distributed edge implementation. Only a trusted transport address is used.
export function createRateLimiter({now=Date.now, capacity=10000}={}) {
  const entries=new Map();
  return (method,path,peer) => {
    if (method!=='POST'||path!=='/api/ai/messages') return {allowed:true};
    if (!peer) return {allowed:false,retryAfter:600};
    const t=now();
    let entry=entries.get(peer);
    if (entry && entry.blockUntil>t) return {allowed:false,retryAfter:Math.ceil((entry.blockUntil-t)/1000)};
    if (!entry||entry.start+60000<=t) {
      if (!entry&&entries.size>=capacity) {
        for (const [key,value] of entries) {
          if (value.start+60000<=t&&value.blockUntil<=t) entries.delete(key);
        }
        if (entries.size>=capacity) return {allowed:false,retryAfter:60};
      }
      entry={count:0,start:t,blockUntil:0};
      entries.set(peer,entry);
    }
    if (++entry.count>10) {
      entry.blockUntil=t+600000;
      return {allowed:false,retryAfter:600};
    }
    return {allowed:true};
  };
}

// Authorization and provider are explicit, injected server-side dependencies.
// No secret, provider URL or arbitrary upstream destination from the client.
export function createAiHandler({limit=createRateLimiter(),authorize=async()=>false,provider}={}) {
  return async (request,peer) => {
    const path=new URL(request.url).pathname;
    if (path!=='/api/ai/messages'||request.method!=='POST') return new Response(null,{status:404});
    const json=(status,body,headers={})=>Response.json(body,{status,headers:{'Cache-Control':'no-store',...headers}});
    const decision=limit(request.method,path,peer);
    if (!decision.allowed) return json(429,{error:'rate_limited'},{'Retry-After':String(decision.retryAfter)});
    if (!provider) return json(503,{error:'provider_unavailable'});
    if (request.headers.get('origin')!==new URL(request.url).origin) return json(403,{error:'origin_denied'});
    try {
      if (!await authorize(request)) return json(401,{error:'access_required'});
      if (!/^application\/json(?:\s*;|$)/i.test(request.headers.get('content-type')??'')) return json(415,{error:'json_required'});
      if (Number(request.headers.get('content-length'))>24576) return json(413,{error:'body_too_large'});
      const reader=request.body?.getReader();
      if (!reader) return json(400,{error:'invalid_body'});
      let length=0; const chunks=[];
      try {
        while(true) {
          const {value,done}=await reader.read(); if(done) break;
          length+=value.byteLength;
          if(length>24576){await reader.cancel();return json(413,{error:'body_too_large'});}
          chunks.push(value);
        }
      } finally {reader.releaseLock();}
      const bytes=new Uint8Array(length); let offset=0;
      for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.byteLength;}
      let body;
      try {body=JSON.parse(new TextDecoder().decode(bytes));}
      catch{return json(400,{error:'invalid_json'});}
      if(!body||body.model!=='claude-opus-4-1'||body.max_tokens!==1024||
          !Array.isArray(body.messages)||body.messages.length!==1||
          body.messages[0]?.role!=='user'||typeof body.messages[0].content!=='string'||
          body.messages[0].content.length>16000) return json(400,{error:'invalid_input'});
      const result=await provider({prompt:body.messages[0].content,model:body.model,maxTokens:1024});
      if(typeof result!=='string'||result.length>262144) return json(502,{error:'invalid_provider_response'});
      return json(200,{content:[{type:'text',text:result}]});
    } catch {return json(502,{error:'request_failed'});}
  };
}
