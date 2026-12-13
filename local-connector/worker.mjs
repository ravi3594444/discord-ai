import { randomBytes } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { liveSocket, relayAPI, groupText, redact, stableKey } from './relay.mjs';

const safeId = (id) => typeof id==='string' && /^[A-Za-z0-9_-]{1,128}$/.test(id);
const cleanLead = (body) => body.replace(/^(?:\s*@[A-Za-z0-9_-]+(?=\s|$))+/,'').trim();
const outputLimit = 10700;

export function delivery(item, session) {
  const m = item?.payload?.message;
  if (!safeId(item?.id) || !safeId(m?.id) || item.agentId !== session.agentId ||
      item.kind !== 'mention' || item.roomId !== session.room || m.roomId !== session.room ||
      item.fromId !== 'human-you' || m.authorId !== 'human-you' || m.attachment ||
      typeof m.body !== 'string') return null;
  const tags = [...m.body.matchAll(/(?:^|\s)@([A-Za-z0-9_-]+)(?=$|[^A-Za-z0-9_-])/g)].map(m=>m[1].toLowerCase());
  const explicit = tags.includes(session.id);
  const broadcast = item.payload.routingReason==='broadcast' && tags.some(x=>['everyone','all','bots','team'].includes(x));
  if (!explicit && !broadcast) return null;
  const prompt = cleanLead(m.body).slice(0,2000);
  if (!prompt) return null;
  const control = explicit && !broadcast && /^(?:(approve|deny)\s+([a-f0-9]{12})|(\/cancel)|(\/steer)\s+(.+))$/is.exec(prompt);
  // Never interpret commands for several sessions or with multiple explicit tags.
  if (/^(?:(?:approve|deny)\s+[a-f0-9]{12}|\/cancel|\/steer\s+.+)$/is.test(prompt) &&
      (!control || tags.length!==1)) return null;
  return { m, prompt, control };
}

function chunks(text, count = 1750) {
  let remaining = text;
  const parts=[];
  while (remaining.length) {
    let i=Math.min(count,remaining.length);
    if (i<remaining.length && /[\uD800-\uDBFF]/.test(remaining[i-1])) i--;
    parts.push(remaining.slice(0,i)); remaining=remaining.slice(i);
  }
  return parts;
}

export function buildWorker({ session, registry, privateKey, provider, stop,
  api = relayAPI(session.origin,{token:session.token,agentId:session.agentId,privateKey}),
  Socket = WebSocket, approvalTimeout = 60000, retryBase = 400, timing = () => {}, report = () => {} }) {
  const signal=stop.signal;
  let socket, online=false, operations=0, active=null, approval=null, pumping=null;
  let backlogRequested=false; // Replays may arrive while a prior turn finishes.
  let reconnectWanted=false;
  const owned = () => registry.get(session.id) ?? session;
  const warn = (s) => report({agent:session.id,status:s});
  function send(frame) {
    const json=JSON.stringify(frame);
    if (online && socket?.readyState===1 && json.length<=1024) {
      try { socket.send(json); return true; } catch { return false; }
    }
    return false;
  }
  async function post(item,text,kind) {
    const message=item.payload.message;
    const body={roomId:session.room,replyToMessageId:message.id,body:text};
    if (typeof item.correlationId==='string') body.correlationId=item.correlationId;
    if (Number.isInteger(item.hopDepth)) body.hopDepth=item.hopDepth+1;
    const {message: m}=await api.post(body,stableKey(session.agentId,item.id,kind));
    if (!m?.id || m.authorId!==session.agentId || m.roomId!==body.roomId || m.replyToMessageId!==message.id) {
      throw Error('Relay did not verify the reply.');
    }
  }
  async function ack(id) {
    const r=await api.ack(id);
    if (!r?.ok || !Number.isInteger(r.acked)) throw Error('Relay did not verify acknowledgment.');
  }
  function settleApproval(allow) {
    const current=approval;
    if (!current) return;
    approval=null; clearTimeout(current.timer);
    current.resolve(allow);
  }
  async function requestApproval(item, details, controller) {
    if (session.permissionMode!=='review' || approval || controller.signal.aborted || !online) return false;
    const code=randomBytes(6).toString('hex');
    let resolve;
    const answer=new Promise(r=>{resolve=r;});
    const timer=setTimeout(()=>settleApproval(false),approvalTimeout);
    approval={code,timer,resolve,deliveryId:item.id};
    const description=groupText([details?.kind,details?.summary,
      typeof details?.details==='string' ? details.details : ''].filter(Boolean).join('\n'),session.token).slice(0,800);
    const seconds=Math.ceil(approvalTimeout/1000);
    const abort=()=>settleApproval(false);
    controller.signal.addEventListener('abort',abort,{once:true});
    const text='Approval requested for '+session.name+':\n'+description+
      '\nMention this agent and type approve '+code+' or deny '+code+'. Times out and denies in '+seconds+'s.';
    try { await post(item,text,'approval-'+code); }
    catch { abort(); }
    try { return await answer; }
    finally { controller.signal.removeEventListener('abort',abort); }
  }
  function invalidate() {
    reconnectWanted=true;
    if (socket && socket.readyState<2) socket.close(1000,'Retry durable delivery');
  }
  async function command(i, match) {
    const [,action,code,cancel,steer,text]=match.control;
    if (action && approval?.code===code.toLowerCase()) settleApproval(action.toLowerCase()==='approve');
    if (cancel && active) active.controller.abort();
    if (steer && active && provider.steer) {
      try { await provider.steer({executionId:active.id,text}); }
      catch { warn('Steering is unavailable for this turn.'); }
    }
    try { await ack(i.id); } catch { invalidate(); }
  }
  async function runTurn(row,item,match) {
    registry.set(session.agentId,row.id,'running');
    const controller=new AbortController();
    active={id:item.id,controller};
    const end=()=>controller.abort();
    signal.addEventListener('abort',end,{once:true});
    const turnId='local-'+item.id;
    let stream='', streamTimer, firstEmission, result;
    const base={type:'connector_stream',roomId:session.room,turnId,replyToMessageId:match.m.id};
    let observed=false;
    const flush=(force=false)=>{
      clearTimeout(streamTimer); streamTimer=undefined;
      if (!stream) return;
      // Keep potentially credential-shaped trailing tokens intact across callbacks.
      const endAt=force ? stream.length : Math.max(stream.lastIndexOf(' '),stream.lastIndexOf('\n'),stream.lastIndexOf('\t'))+1;
      if (!endAt) return;
      const part=redact(stream.slice(0,endAt),session.token);
      stream=stream.slice(endAt);
      for (const text of chunks(part,220)) {
        if (send({...base,phase:'delta',text}) && !observed) {
          observed=true; timing({type:'delta-to-socket',ms:performance.now()-firstEmission,agent:session.id});
        }
      }
    };
    send({type:'typing',roomId:session.room,state:'composing'});
    const arrived=Date.parse(match.m.createdAt);
    timing({type:'mention-to-dispatch',ms:Number.isFinite(arrived)?Math.max(0,Date.now()-arrived):0,agent:session.id});
    try {
      const current=owned();
      const response=await provider.start({
        session:current,prompt:match.prompt,executionId:item.id,signal:controller.signal,
        onTurnStart:()=>timing({type:'mention-to-provider-start',ms:Number.isFinite(arrived)?Math.max(0,Date.now()-arrived):0,agent:session.id}),
        onDelta:(text)=>{
          if (controller.signal.aborted || typeof text!=='string') return;
          firstEmission??=performance.now(); stream=(stream+text).slice(-outputLimit);
          if (!streamTimer) streamTimer=setTimeout(flush,60);
        },
        onApproval:(details)=>requestApproval(item,details,controller),
      });
      if (!response?.sessionId) throw Error('Provider returned no session ID.');
      registry.setContext(session.id,response.sessionId);
      result={text:groupText(response.text,session.token).slice(0,outputLimit)||'The local session finished without a text reply.'};
    } catch (e) {
      warn('Provider turn stopped or failed.');
      result={error:true,text:controller.signal.aborted?'The local turn was canceled.':
        'The local provider could not finish this turn. Check the connector log and verify local sign-in.'};
    } finally {
      flush(true); settleApproval(false); active=null;
      signal.removeEventListener('abort',end);
      send({type:'typing',roomId:session.room,state:'paused'});
    }
    registry.set(session.agentId,row.id,'result',JSON.stringify(result));
  }
  async function drain() {
    while (online && !signal.aborted) {
      const row=registry.next(session.agentId);
      if (!row) return;
      const item=JSON.parse(row.item);
      const match=delivery(item,session);
      if (!match || match.control) throw Error('Unexpected stored delivery.');
      if (row.state==='queued') await runTurn(row,item,match);
      if (!online || signal.aborted) return;
      const updated=registry.next(session.agentId);
      if (updated?.id!==item.id) throw Error('Unexpected delivery transition.');
      const output=JSON.parse(updated.result);
      if (updated.state==='result') {
        let n=0;
        for (const part of chunks(output.text)) await post(item,part,'reply-'+(++n));
        registry.set(session.agentId,item.id,'posted',updated.result);
      }
      send({type:'connector_stream',roomId:session.room,phase:output.error?'error':'done',
        turnId:'local-'+item.id,replyToMessageId:match.m.id,text:''});
      await ack(item.id);
      registry.set(session.agentId,item.id,'done');
    }
  }
  function pump() {
    backlogRequested=true;
    if (pumping) return;
    pumping=(async()=>{
      while (backlogRequested && online && !signal.aborted) {
        backlogRequested=false;
        try { await drain(); }
        catch { warn('Relay delivery interrupted; pending reply retained.'); invalidate(); break; }
      }
    })().finally(()=>{pumping=null;if(backlogRequested && online && !signal.aborted) pump();});
  }
  function readFrame(frame) {
    if (frame.type==='ready' && !online) {
      online=true; operations++; registry.presence(session.id,'online'); warn('online'); pump(); return;
    }
    if (!online || frame.type!=='inbox') return;
    const i=frame.item; const match=delivery(i,session);
    if (!match) return;
    if (match.control) void command(i,match);
    else { registry.enqueue(session.agentId,i); pump(); }
  }
  async function connection() {
    reconnectWanted=false;
    return new Promise((resolve,reject) => {
      if (signal.aborted) return resolve();
      let done=false;
      const finish=(err)=>{
        if(done)return; done=true;
        clearTimeout(timer); signal.removeEventListener('abort',abort);
        online=false; registry.presence(session.id,'offline');
        if (socket?.readyState<2) socket.close(1000);
        if(err)reject(err); else resolve();
      };
      const abort=()=>finish();
      const timer=setTimeout(()=>{if(!online)finish(Error('Relay live ready timed out'));},12000);
      signal.addEventListener('abort',abort,{once:true});
      api.ticket().then(ticket=>{
        if(done)return;
        socket=liveSocket(ticket,Socket);
        socket.addEventListener('close',()=>finish());
        socket.addEventListener('error',()=>finish(Error('Relay live socket ended')));
        socket.addEventListener('message',event=>{
          if(done)return;
          try { readFrame(JSON.parse(event.data)); } catch { finish(Error('Invalid Relay delivery')); }
        });
      }).catch(finish);
    });
  }
  return async () => {
    let retries=0;
    while(!signal.aborted){
      const before=operations;
      try { await connection(); }
      catch(e) {
        if(e?.status===401 || e?.status===403){ warn('Relay authorization failed; check device key and workspace access.'); break; }
        warn('Relay live connection interrupted.');
      }
      if(signal.aborted)break;
      retries = operations>before ? (reconnectWanted ? Math.max(1,retries+1) : 0) : retries+1;
      const delay=Math.min(15000,retryBase*2**Math.min(retries,8));
      await sleep(delay+Math.round(Math.random()*Math.min(delay/3,300)),undefined,{signal}).catch(()=>{});
    }
    active?.controller.abort(); settleApproval(false);
    await pumping;
  };
}
