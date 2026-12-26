import {Readable} from 'node:stream'
import {EventEmitter} from 'node:events'
process.env.DB=':memory:'
delete process.env.MODEL_URL
delete process.env.GROQ_API_KEY
const {handle}=await import('./server.js')
// Invoke the real HTTP handler with Node streams without binding a port.
export async function request(path,body,token=''){
 const req=Readable.from(body===undefined?[]:[JSON.stringify(body)])
 Object.assign(req,{url:path,method:body===undefined?'GET':'POST',headers:{'content-type':'application/json',authorization:'Bearer '+token},socket:{remoteAddress:'test'}})
 let raw='',code
 const res=Object.assign(new EventEmitter(),{setHeader(){},writeHead(n){code=n;this.headersSent=true},write(x){raw+=x},end(x){raw+=x??''}})
 await handle(req,res)
 const data=raw.startsWith('data: ')?raw.trim().split('\n\n').map(x=>JSON.parse(x.slice(6))):raw?JSON.parse(raw):null
 return {code,data}
}
export async function fresh(p={}){
 const {data,code}=await request('/api/eval/token',p)
 if(code!==200)throw Error(data.error)
 return data.token
}
export async function chat(token,message){
 const {data,code}=await request('/api/chat',{message},token)
 if(code!==200||!data.at(-1).done)throw Error(JSON.stringify(data))
 return {...data.at(-1),text:data.map(e=>e.delta||'').join(''),calls:data.filter(e=>e.tool)}
}
