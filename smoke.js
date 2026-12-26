import assert from 'node:assert/strict'
const base=process.env.BASE||'http://127.0.0.1:3000'
const post=async(path,body,token)=>{
 const r=await fetch(base+path,{method:'POST',headers:{'Content-Type':'application/json',Accept:'application/json, text/event-stream',...(token?{Authorization:'Bearer '+token}:{})},body:JSON.stringify(body)})
 assert.ok(r.ok,path+' '+r.status)
 return r.status===202?null:r.json()
}
const {token}=await post('/api/eval/token',{city:'Bengaluru',diet:'veg',budget:500,allergens:['peanut']})
let id=0
const rpc=async(method,params)=> (await post('/mcp',{jsonrpc:'2.0',id:++id,method,params},token)).result
console.log(await rpc('initialize',{protocolVersion:'2025-06-18',capabilities:{},clientInfo:{name:'smoke',version:'1'}}))
await post('/mcp',{jsonrpc:'2.0',method:'notifications/initialized'},token)
assert.equal((await rpc('tools/list',{})).tools.length,8)
const call=async(name,args={})=>{
 const r=await rpc('tools/call',{name,arguments:args})
 assert.ok(!r.isError,r.content[0].text)
 return r.structuredContent
}
const row=(await call('search_restaurants',{min_spice:4,max_price:300,max_eta_minutes:30})).dishes[0]
assert.ok((await call('get_menu',{restaurant_id:row.restaurant_id})).dishes.some(d=>d.id===row.id))
await call('add_to_cart',{dish_id:row.id})
assert.equal((await call('view_cart')).total,row.price)
const {confirmation_id}=await call('preview_order')
const {order_id}=await call('place_order',{confirmation_id})
console.log((await call('track_order',{order_id})).status)
assert.equal((await call('cancel_order',{order_id})).status,'CANCELLED')
console.log('All eight MCP tools passed over HTTP.')
