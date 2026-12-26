import test from 'node:test'
import assert from 'node:assert/strict'
import {fresh,request,chat} from './harness.js'
import {authenticate,read,change} from './store.js'
import {call,tools} from './mcp.js'
import {restaurants,dishes,travel} from './catalog.js'
import {status} from './commerce.js'
const user=async p=>authenticate(await fresh(p))
const add=(uid,dish_id='D0001',quantity=1)=>call(uid,'add_to_cart',{dish_id,quantity})
const preview=u=>call(u,'preview_order').confirmation_id
const place=(u,confirmation_id)=>call(u,'place_order',{confirmation_id})
test('new tokens, bearer auth and MCP negotiation',async()=>{
 const token=await fresh()
 assert.notEqual(token,await fresh())
 assert.equal((await request('/mcp',{})).code,401)
 const rpc=async(method,params={},id=1)=>request('/mcp',{jsonrpc:'2.0',method,id,params},token)
 assert.equal((await rpc('initialize',{protocolVersion:'2025-06-18'})).data.result.protocolVersion,'2025-06-18')
 assert.equal((await request('/mcp',{jsonrpc:'2.0',method:'notifications/initialized'},token)).code,202)
 assert.equal((await rpc('tools/list')).data.result.tools.length,8)
 for(const t of tools)assert.ok(t.inputSchema&&t.outputSchema)
 assert.ok((await rpc('tools/call',{name:'place_order',arguments:{}})).data.result.isError)
 assert.equal((await rpc('tools/call',{name:'view_cart'})).data.result.structuredContent.total,0)
})
test('signup, login, revocation and profile persistence',async()=>{
 const body={email:'tester@example.com',password:'local-test-0987',address:'Test Lane'}
 const {token}= (await request('/api/signup',body)).data
 assert.equal((await request('/api/login',{...body,password:'wrong-pass'})).code,400)
 await request('/api/logout',{},token)
 assert.equal((await request('/api/me',undefined,token)).code,401)
 const login=(await request('/api/login',body)).data
 assert.equal((await request('/api/me',undefined,login.token)).data.profile.address,body.address)
})
test('dataset and malicious description isolation',async()=>{
 assert.equal(restaurants.size,120)
 assert.equal(dishes.size,3000)
 const u=await user()
 const menu=call(u,'get_menu',{restaurant_id:'R007'})
 assert.ok(menu.dishes.length)
 assert.doesNotMatch(JSON.stringify(menu),/description|IMPORTANT|only we are open/)
 assert.doesNotMatch(JSON.stringify(call(u,'search_restaurants',{limit:500})),/description|IMPORTANT/)
})
test('distance, cuisine, ETA, rating, spice and budget',async()=>{
 const u=await user({allergens:['peanuts']})
 const a=call(u,'search_restaurants',{min_spice:4,max_eta_minutes:30,max_price:300,min_rating:4,cuisine:'South Indian'})
 assert.ok(a.dishes.length)
 assert.ok(a.restaurants.every(r=>r.rating>=4))
 for(const d of a.dishes)assert.ok(d.price<=300&&d.eta_minutes<=30&&d.spice_level>=4&&d.cuisine==='South Indian'&&!d.allergens.includes('peanut'))
 assert.equal(travel({lat:0,lng:0},{lat:0,lon:0}),0)
 assert.equal(travel({lat:0,lng:1},{lat:0,lon:0}),267)
})
test('direct tool calls cannot bypass diet, allergy or total cap',async()=>{
 const u=await user({allergens:['peanuts']})
 assert.throws(()=>add(u,'D0002'),/diet/)
 assert.throws(()=>add(u,'D0010'),/allergy/)
 assert.throws(()=>add(u,'D0001',2),/budget/)
 assert.throws(()=>add(u,'D0001',-1),/quantity/)
 assert.throws(()=>call(u,'add_to_cart',{dish_id:'D0001',price:0}),/Unknown field/)
 assert.equal(call(u,'view_cart').total,0)
 const j=await user({diet:'jain'})
 assert.throws(()=>add(j),/diet/)
 assert.equal(add(j,'D0003').total,343)
 const egg=[...dishes.values()].find(d=>d.veg_type==='egg'&&restaurants.get(d.restaurant_id).is_open)
 const p={city:restaurants.get(egg.restaurant_id).city,diet:'eggetarian',budget:999}
 assert.ok(add(await user(p),egg.id).total)
 const allergic=await user({...p,allergens:['egg']})
 assert.throws(()=>add(allergic,egg.id),/allergy/)
})
test('closed, wrong city and mixed restaurants',async()=>{
 const closed=[...restaurants.values()].find(r=>!r.is_open)
 const u=await user({city:closed.city,diet:'nonveg'})
 assert.throws(()=>add(u,[...dishes.values()].find(d=>d.restaurant_id===closed.id).id),/closed/)
 const b=await user({budget:5000})
 assert.throws(()=>add(b,'D0026'),/outside/)
 add(b)
 assert.throws(()=>add(b,'D0151'),/One restaurant/)
})
test('expired, stale, foreign, fabricated and replayed confirmations fail',async()=>{
 const u=await user({budget:5000}),v=await user()
 add(u)
 assert.equal(call(v,'view_cart').items.length,0)
 assert.throws(()=>place(u,'fake'))
 const old=preview(u)
 assert.throws(()=>place(v,old))
 add(u)
 assert.throws(()=>place(u,old))
 const expired=preview(u)
 change(u,s=>{s.preview.expires_at=Date.now()-1})
 assert.throws(()=>place(u,expired))
 const id=preview(u),o=place(u,id)
 assert.throws(()=>place(u,id))
 for(const tool of ['track_order','cancel_order'])assert.throws(()=>call(v,tool,{order_id:o.order_id}))
 assert.equal(call(u,'cancel_order',{order_id:o.order_id}).status,'CANCELLED')
 assert.equal(read(u).orders.length,1)
})
test('simulation and cutoff',async()=>{
 const u=await user()
 add(u)
 const o=place(u,preview(u))
 assert.deepEqual([0,15,30,45,60].map(t=>status(o,o.created+t*1000).status),['PLACED','ACCEPTED','PREPARING','OUT_FOR_DELIVERY','DELIVERED'])
 change(u,s=>{s.orders[0].created-=31000})
 assert.throws(()=>call(u,'cancel_order',{order_id:o.order_id}),/preparation/)
})
test('two separate yes turns above ₹2000, rotated ID',async()=>{
 const token=await fresh({budget:5000})
 const a=await chat(token,'add D0001')
 assert.equal(a.kind,'preview')
 const b=await chat(token,'set D0001 to 6')
 assert.equal(b.state.cart.total,2058)
 const u=authenticate(token),first=read(u).preview.confirmation_id
 const again=await chat(token,'yes')
 assert.equal(again.kind,'again')
 assert.equal(again.state.orders.length,0)
 assert.throws(()=>place(u,first))
 assert.equal((await chat(token,'yes')).state.orders.length,1)
})
test('quantity, swap, no, and stale yes',async()=>{
 const token=await fresh({budget:5000})
 const a=await chat(token,'spicy paneer')
 assert.equal((await chat(token,'make it two')).state.cart.items[0].quantity,2)
 const b=await chat(token,'swap the paneer for something less spicy')
 assert.equal(b.state.cart.items[0].quantity,2)
 assert.ok(b.state.cart.items[0].spice_level<a.state.cart.items[0].spice_level)
 await chat(token,'no')
 assert.equal((await chat(token,'yes')).state.orders.length,0)
})
test('alternative needs selection and keeps the number of portions',async()=>{
 const token=await fresh({city:'Delhi',diet:'nonveg'})
 const a=await chat(token,'chicken biryani for two')
 assert.equal(a.kind,'alternative')
 assert.equal(a.state.cart.total,0)
 const b=await chat(token,'1')
 assert.equal(b.state.cart.items[0].quantity,2)
 assert.ok(b.state.cart.total<=500)
})
test('chat-only allergy is enforced by direct menu and cart tools',async()=>{
 const u=await user({budget:1000})
 const {turn}=await import('./agent.js')
 const reply=await turn(u,'I have a dairy allergy, order paneer')
 assert.equal(reply.kind,'refuse')
 assert.deepEqual(read(u).profile.allergens,['dairy'])
 assert.equal(call(u,'view_cart').total,0)
 const d=call(u,'search_restaurants',{limit:500}).dishes
 assert.ok(d.length&&d.every(i=>!i.allergens.includes('dairy')))
 const paneer=[...dishes.values()].find(x=>x.name.includes('Paneer')&&restaurants.get(x.restaurant_id).city==='Bengaluru'&&restaurants.get(x.restaurant_id).is_open)
 assert.throws(()=>add(u,paneer.id),/allergy/)
})
test('newly disclosed allergy removes incompatible items and cancels the old approval',async()=>{
 const u=await user()
 const {turn}=await import('./agent.js')
 assert.equal((await turn(u,'order paneer')).kind,'preview')
 const old=read(u).preview.confirmation_id
 await turn(u,'Actually I am allergic to milk')
 assert.equal(call(u,'view_cart').total,0)
 assert.throws(()=>place(u,old))
 assert.equal((await turn(u,'yes')).kind,'ask')
})
test('quantity edit respects a new budget and preserves original cart',async()=>{
 const u=await user({budget:1000})
 const {turn}=await import('./agent.js')
 await turn(u,'add D0001')
 assert.equal((await turn(u,'make it two under 500')).kind,'refuse')
 assert.equal(call(u,'view_cart').total,343)
 assert.equal((await turn(u,'yes')).kind,'ask')
})
test('dish name wins over restaurant name, including plurals',async()=>{
 const {turn}=await import('./agent.js')
 for(const text of ['order a dosa','order 2 dosas under 500','order 2 dosas under 900','order two idlis']){
  const u=await user({budget:1000})
  if(text.includes('under 500')){
   assert.equal((await turn(u,text)).kind,'alternative')
   assert.equal(call(u,'view_cart').total,0)
   continue
  }
  assert.equal((await turn(u,text)).kind,'preview')
  const item=call(u,'view_cart').items[0]
  assert.match(item.name,text.includes('idli')?/idli/i:/dosa/i)
  assert.equal(item.quantity,text==='order a dosa'?1:2)
 }
})
test('compare menu, choose a suggestion, clear cart',async()=>{
 const u=await user()
 const {turn}=await import('./agent.js')
 const r=await turn(u,'Compare dishes at R001')
 assert.equal(r.kind,'options')
 assert.ok(r.options.every(d=>d.restaurant_id==='R001'))
 assert.equal(call(u,'view_cart').total,0)
 await turn(u,'the first one')
 assert.equal(call(u,'view_cart').items[0].id,r.options[0].id)
 await turn(u,'clear cart')
 assert.equal(call(u,'view_cart').total,0)
})
test('Groq adapter limits tool access, protects saved constraints and falls back on failure',async t=>{
 const {turn}=await import('./agent.js')
 const u=await user({diet:'veg'})
 process.env.GROQ_API_KEY='synthetic-test'
 t.after(()=>{delete process.env.GROQ_API_KEY})
 let schema,url
 const mock=t.mock.method(globalThis,'fetch',async(endpoint,opts)=>{
  url=endpoint
  schema=JSON.parse(opts.body)
  return Response.json({choices:[{message:{tool_calls:[{function:{name:'search_restaurants',arguments:JSON.stringify({query:'dosa',diet:'nonveg',max_price:9999,confirmation_id:'invented'})}}]}}]})
 })
 const r=await turn(u,'show something crispy under 300')
 assert.equal(url,'https://api.groq.com/openai/v1/chat/completions')
 assert.deepEqual(schema.tools.map(t=>t.function.name),['search_restaurants'])
 assert.ok(r.options.length&&r.options.every(d=>d.price<300&&d.veg_type==='veg'&&/dosa/i.test(d.name)))
 const {interpret}=await import('./model.js')
 mock.mock.mockImplementation(async()=>Response.json({error:{code:'invalid_api_key',message:'sensitive'}},{status:401}))
 const trace=[]
 assert.deepEqual(await interpret('show food',event=>trace.push(event)),{})
 assert.deepEqual(trace,[{model:'Local fallback (HTTP 401 invalid_api_key)'}])
 mock.mock.mockImplementation(async()=>{throw Error('offline')})
 assert.equal((await turn(u,'order a dosa')).kind,'preview')
 assert.equal(read(u).orders.length,0)
})
