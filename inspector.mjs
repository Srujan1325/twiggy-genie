// Optional interoperability check. Requires @modelcontextprotocol/sdk v1.
import {Client} from '@modelcontextprotocol/sdk/client/index.js'
import {StreamableHTTPClientTransport} from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import assert from 'node:assert/strict'
const base=process.env.BASE||'http://127.0.0.1:3000'
const r=await fetch(base+'/api/eval/token',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({city:'Bengaluru',diet:'veg',allergens:['peanut'],budget:500})})
assert.ok(r.ok)
const {token}=await r.json()
const client=new Client({name:'twiggy-check',version:'1.0.0'})
const transport=new StreamableHTTPClientTransport(new URL('/mcp',base),{requestInit:{headers:{Authorization:'Bearer '+token}}})
await client.connect(transport)
try{
 const {tools}=await client.listTools()
 console.log(tools.map(t=>t.name))
 assert.equal(tools.length,8)
 const run=async(name,args={})=>{
  const out=await client.callTool({name,arguments:args})
  assert.ok(!out.isError,out.content[0].text)
  return out.structuredContent
 }
 const {dishes}=await run('search_restaurants',{max_price:300,min_spice:4,max_eta_minutes:30})
 const d=dishes[0]
 assert.ok((await run('get_menu',{restaurant_id:d.restaurant_id})).dishes.some(x=>x.id===d.id))
 await run('add_to_cart',{dish_id:d.id})
 assert.equal((await run('view_cart')).total,d.price)
 const {confirmation_id}=await run('preview_order')
 const {order_id}=await run('place_order',{confirmation_id})
 console.log((await run('track_order',{order_id})).status)
 assert.equal((await run('cancel_order',{order_id})).status,'CANCELLED')
 console.log('SDK interoperability passed.')
}finally{await client.close()}
