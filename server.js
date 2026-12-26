import {provider} from './model.js'
import http from 'node:http'
import fs from 'node:fs'
import {cities} from './catalog.js'
import {check,issue,authenticate,read,change,logout,profile} from './store.js'
import {status,cart,invalidate} from './commerce.js'
import {rpc,call,tools} from './mcp.js'
import {turn} from './agent.js'
import {setTimeout as sleep} from 'node:timers/promises'
const busy=new Set(),hits=new Map()
const staticFiles=new Map([['/',['index.html','text/html']],['/app.js',['app.js','text/javascript']],['/style.css',['style.css','text/css']],['/food.webp',['food.webp','image/webp']]])
function snapshot(uid){
 const s=read(uid)
 return {profile:s.profile,cart:cart(s),orders:s.orders.slice(0,10).map(o=>status(o)),pending:!!s.chat.pending}
}
export async function handle(req,res){
 const path=req.url.split('?')[0],method=req.method
 res.setHeader('Cache-Control','no-store')
 res.setHeader('X-Content-Type-Options','nosniff')
 res.setHeader('Content-Security-Policy',"default-src 'self'; frame-ancestors 'none'; base-uri 'none'")
 const send=(data,code=200)=>{
  res.writeHead(code,{'Content-Type':'application/json; charset=utf-8'})
  res.end(JSON.stringify(data))
 }
 const event=data=>res.write('data: '+JSON.stringify(data)+'\n\n')
 const stream=()=>res.writeHead(200,{'Content-Type':'text/event-stream','X-Accel-Buffering':'no'})
 try{
  const origin=req.headers.origin
  if(origin&&origin!==process.env.PUBLIC_ORIGIN&&!['http://localhost:'+port,'http://127.0.0.1:'+port].includes(origin))return send({error:'Origin denied'},403)
  if(method==='OPTIONS'){
   res.writeHead(204,{'Access-Control-Allow-Origin':origin||'null','Access-Control-Allow-Headers':'Authorization, Content-Type, MCP-Protocol-Version, MCP-Session-Id','Access-Control-Allow-Methods':'GET, POST, OPTIONS'})
   return res.end()
  }
  if(origin)res.setHeader('Access-Control-Allow-Origin',origin)
  if(staticFiles.has(path)&&method==='GET'){
   const [file,type]=staticFiles.get(path)
   res.writeHead(200,{'Content-Type':type+'; charset=utf-8'})
   return res.end(fs.readFileSync(new URL('./public/'+file,import.meta.url)))
  }
  if(path==='/api/config')return send({cities,model:!!provider(),provider:provider()?.name})
  let body={}
  if(method==='POST'){
   check(req.headers['content-type']?.startsWith('application/json'),'JSON required')
   let raw=''
   req.setEncoding('utf8')
   for await(const chunk of req){raw+=chunk;check(raw.length<=32768,'Request too large')}
   try{body=JSON.parse(raw)}catch{return send({jsonrpc:'2.0',id:null,error:{code:-32700,message:'Parse error'}},400)}
  }
  if(method==='POST'&&['/api/signup','/api/login','/api/eval/token'].includes(path)){
   const key=req.socket.remoteAddress+path
   let bucket=hits.get(key)
   if(!bucket||bucket.until<Date.now())hits.set(key,bucket={count:0,until:Date.now()+60000})
   if(++bucket.count>(path.includes('eval')?180:30))return send({error:'Try again in a minute'},429)
   return send(await issue(path.split('/')[2],body))
  }
  const token=req.headers.authorization?.match(/^Bearer ([a-f0-9]{64})$/i)?.[1]||''
  const uid=authenticate(token)
  if(path==='/api/me'&&method==='GET')return send(snapshot(uid))
  if(path==='/api/events'&&method==='GET'){
   stream()
   let last=''
   const timer=setInterval(()=>{
    try{
     const data=snapshot(authenticate(token))
     const key=JSON.stringify(data)
     if(key!==last){event(data);last=key}
     else res.write(': heartbeat\n\n')
    }catch{clearInterval(timer);res.end()}
   },2000)
   res.on('close',()=>clearInterval(timer))
   return
  }
  if(method!=='POST'){res.setHeader('Allow','POST');return send({error:'POST required'},405)}
  if(path==='/mcp'){
   const out=rpc(uid,body)
   if(!out){res.writeHead(202);return res.end()}
   return send(out)
  }
  if(path==='/api/logout'){logout(token);return send({ok:true})}
  if(path==='/api/profile'){
   const next=profile(body)
   change(uid,s=>{s.profile=next;s.chat={};invalidate(s);cart(s)})
   return send(snapshot(uid))
  }
  const name=path.split('/').at(-1)
  if(path==='/api/'+name&&tools.some(t=>t.name===name))return send(call(uid,name,body))
  if(path==='/api/chat'){
   check(typeof body.message==='string'&&body.message.trim()&&body.message.length<=600,'Write a short message')
   check(!busy.has(uid),'Please wait for the previous reply')
   busy.add(uid)
   try{
    stream()
    const reply=await turn(uid,body.message,event)
    for(const part of reply.text.match(/\S+\s*/g)||[]){event({delta:part});await sleep(22)}
    event({done:true,kind:reply.kind,options:reply.options,state:snapshot(uid)})
    return res.end()
   }finally{busy.delete(uid)}
  }
  send({error:'Unknown path'},404)
 }catch(e){
  if(res.headersSent){event({error:'Unable to complete the request'});res.end();return}
  if(e.message==='Unauthorized')res.setHeader('WWW-Authenticate','Bearer')
  send({error:e.code?'Request failed':e.message},e.message==='Unauthorized'?401:400)
 }
}
const port=Number(process.env.PORT||3000)
if(import.meta.main)http.createServer(handle).listen(port,process.env.HOST||'127.0.0.1',()=>console.log('Twiggy Genie at http://127.0.0.1:'+port))
