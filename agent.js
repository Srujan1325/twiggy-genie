import {read,change,check} from './store.js'
import {dishes,restaurants,cuisines,safe} from './catalog.js'
import {client,tools} from './mcp.js'

const names=[...new Set([...dishes.values()].map(d=>d.name.split(' (')[0].toLowerCase()))].sort((a,b)=>b.length-a.length)
const numbers={one:1,two:2,three:3,four:4,ek:1,do:2,teen:3}
const num=x=>numbers[x]??Number(x)
function parse(text){
 const t=text.replace(/biryanis/g,'biryani').replace(/teekha|tikha|teekhi/g,'spicy').replace(/meetha/g,'dessert')
 const money=t.match(/(?:under|below|within|budget(?: of)?|less than|max|up to)\s*(?:rs\.?|₹)?\s*(\d+)(?!\d|\s*min)/)?.[1]??t.match(/(?:₹|rs\.?)\s*(\d+)|(\d+)\s*(?:rupees|ke andar|se kam)/)?.slice(1).find(Boolean)
 const eta=t.match(/(\d+)\s*(?:min|minute)/)?.[1]
 const q=t.match(/\b(?:make it |for |add |order |^)(\d+|one|two|three|four|ek|do|teen)\b(?!\s*(?:min|rupees|ke andar|se kam))/)?.[1]
 const quantity=q?num(q):1
 const avoid=[]
 for(const m of t.matchAll(/(?:no |without |avoid |allergic to |free of )?(tree[ _-]?nuts?|peanuts?|nuts?|dairy|milk|eggs?|soy|gluten|shellfish|wheat)(?:[- ]free)?\b/g)){
  if(m[0]!==m[1])avoid.push(m[1])
 }
 const a={exclude_allergens:avoid}
 if(money)a.max_price=Number(money)-(/under|below|less than|se kam/.test(t)?1:0)
 if(eta)a.max_eta_minutes=Number(eta)
 if(/mild|less spicy|not spicy|light/.test(t))a.max_spice=2
 else if(/spicy|hot\b/.test(t))a.min_spice=4
 if(/jain/.test(t))a.diet='jain'
 else if(/\bveg(?:etarian)?\b/.test(t)&&!t.includes('non-veg'))a.diet='veg'
 const cuisine=cuisines.find(c=>t.includes(c.toLowerCase())&&c!=='Biryani')
 if(cuisine)a.cuisine=cuisine
 if(/\bdesserts?\b|sweet dish/.test(t))a.cuisine='Desserts'
 const query=names.find(n=>t.includes(n))??t.match(/\b(chicken biryani|paneer|biryani|dosa|chicken|salad|idli|noodles|rice|prawn|fish|chaat|pizza|burger|pasta|thali|egg)\b/)?.[0]
 if(query&&!avoid.includes(query))a.query=query
 const r=[...restaurants.values()].find(r=>t.includes(r.name.toLowerCase())||t.split(/\W+/).includes(r.id.toLowerCase()))
 if(r)a.restaurant_id=r.id
 return {a,quantity,unknownShop:!r&&/\bfrom [a-z ]+ \d+\b/.test(t)}
}
// Optional model only proposes read-only search parameters. No credentials, profile,
// restaurant text, previous tool output or ordering capabilities go to the provider.
async function interpret(text,emit){
 if(!process.env.MODEL_URL||!process.env.MODEL_NAME)return {}
 try{
  const spec=tools[0]
  const res=await fetch(process.env.MODEL_URL,{method:'POST',signal:AbortSignal.timeout(9000),
   headers:{'Content-Type':'application/json',...(process.env.MODEL_KEY?{Authorization:'Bearer '+process.env.MODEL_KEY}:{})},
   body:JSON.stringify({model:process.env.MODEL_NAME,messages:[{role:'system',content:'Translate dinner requests, including Hinglish, into one search. Extract only explicit filters. query is a short dish name. Omit uncertain fields.'},{role:'user',content:text}],
   tools:[{type:'function',function:{name:spec.name,description:spec.description,parameters:spec.inputSchema}}],tool_choice:'auto'})})
  const data=await res.json()
  const fn=data.choices?.[0]?.message?.tool_calls?.[0]?.function
  check(fn?.name===spec.name,'No search')
  const values=JSON.parse(fn.arguments)
  emit({model:'Search interpretation',usage:data.usage})
  return Object.fromEntries(Object.entries(values).filter(([k])=>['query','cuisine','min_rating','min_spice','max_spice','max_price','max_eta_minutes','diet','exclude_allergens'].includes(k)))
 }catch{emit({model:'Using local parser'})}
 return {}
}
const brief=c=>c.items.map(i=>i.quantity+' × '+i.name+' from '+i.restaurant).join(', ')+' · ₹'+c.total+' · '+c.eta_minutes+' min'
export async function turn(uid,message,emit=()=>{}){
 const t=message.trim().toLowerCase().replace(/[.!?]+$/,'')
 const call=client(uid,emit)
 const {profile:p,chat,orders,revision}=read(uid)
 const reply=(kind,text,extra={})=>({kind,text,...extra})
 const ask=text=>reply('ask',text)
 const refuse=text=>reply('refuse',text)
 function remember(values){change(uid,s=>Object.assign(s.chat,values))}
 function review(){
  const c=call('preview_order')
  remember({pending:c.confirmation_id})
  return reply('preview',brief(c)+'\nDeliver to '+c.address+', '+c.city+'.'+(c.total>2000?' Above ₹2,000, so I’ll ask twice.':'')+' Place this order? Say yes to confirm.')
 }
 try{
  if(/^(yes|yes please|haan|ha|confirm|confirm order)$/.test(t)){
   if(!chat.pending)return ask('Which cart should I preview first?')
   const o=call('place_order',{confirmation_id:chat.pending})
   if(o.status==='AWAITING_SECOND_CONFIRMATION'){
    remember({pending:o.confirmation_id})
    return reply('again','The total is ₹'+o.total+', above ₹2,000. Say yes again to place this order.')
   }
   return reply('placed','Order '+o.order_id+' placed. '+brief(o),{order_id:o.order_id})
  }
  change(uid,s=>{if(s.chat.pending)delete s.preview;delete s.chat.pending})
  if(/^(no|stop|nahi|never mind|cancel)$/.test(t))return reply('stopped','Checkout stopped. Your cart is unchanged.')
  if(/^(track|cancel|where is|status)\b/.test(t)){
   const order_id=t.match(/\b[a-f0-9]{16}\b/)?.[0]??orders[0]?.order_id
   if(!order_id)return ask('Which order do you mean? I can’t find a recent order.')
   const o=call(t.startsWith('cancel')?'cancel_order':'track_order',{order_id})
   return reply('status','Order '+order_id+' · '+o.status,{order_id})
  }
  const c=call('view_cart')
  if(/^(preview|checkout|check out|place order|order now|preview order)$/.test(t))return review()
  if(/^(cart|show cart|view cart)$/.test(t))return reply('cart',c.items.length?brief(c):'Your cart is empty.')
  let {a,quantity,unknownShop}=parse(t)
  if(unknownShop)return ask('I can’t find that restaurant in '+p.city+'. Would you like another nearby option?')
  const swap=/\b(swap|replace|instead)\b/.test(t)
  const edit=/^(make (it|that)|change|remove|delete|set)\b/.test(t)
  const id=t.match(/\bd\d{4}\b/)?.[0].toUpperCase()
  if(!c.items.length&&!edit&&!swap&&/^(make it|change it)/.test(t))return ask('Which dish should I change?')
  const target=c.items.filter(i=>id?i.id===id:!a.query||i.name.toLowerCase().includes(a.query))
  if(edit||swap){
   if(target.length!==1)return ask('Which item should I change? Please give its name or dish ID.')
   const old=target[0]
   if(edit){
    const q=t.match(/\b(\d+|one|two|three|four|do|ek|teen)\b/)?.[1]
    if(!q&&!/remove|delete/.test(t))return ask('How many portions would you like?')
    const count=/remove|delete/.test(t)?0:num(q)
    check(c.total+(count-old.quantity)*old.price<=(chat.cap??p.budget),'That exceeds your requested budget.')
    const next=call('add_to_cart',{dish_id:old.id,mode:'set',quantity:count,revision})
    return next.items.length?review():reply('cart','Your cart is empty.')
   }
   quantity=old.quantity
   const replacement=parse(t.split(/\b(?:for|with)\b/).at(-1)).a
   a={...chat.filters,...replacement,exclude_allergens:[...new Set([...(chat.filters?.exclude_allergens??[]),...replacement.exclude_allergens])]}
   delete a.min_spice
   if(/less spicy|milder/.test(t))a.max_spice=old.spice_level-1
  }
  const usual=/\busual\b|order again/.test(t)
  const recent=orders.find(o=>!o.cancelled)?.items[0]
  if(usual&&!recent)return ask('I don’t have a past order yet. What would you like?')
  const chosen=usual?recent.id:id??chat.options?.[Number(t.match(/^(?:add |choose )?([123])$/)?.[1])-1]
  if(!chosen&&!swap&&process.env.MODEL_URL){
   const inferred=await interpret(t,emit)
   a={...inferred,...a,exclude_allergens:[...new Set([...(inferred.exclude_allergens??[]),...a.exclude_allergens])]}
  }
  check(read(uid).revision===revision,'Your cart changed. Review it and try again.')
  if(!chosen&&!swap&&!a.query&&!a.cuisine&&!a.restaurant_id&&!a.diet&&a.min_spice===undefined&&a.max_spice===undefined&&!a.max_price&&!a.max_eta_minutes&&!/\b(dinner|lunch|breakfast|suggest|recommend|hungry|kuch)\b/.test(t))
   return ask('What dish or cuisine are you in the mood for?')
  if(chosen&&chat.options?.includes(chosen)&&!usual&&!swap){
   quantity=chat.suggestedQuantity??quantity
   a={...chat.filters,...a,exclude_allergens:[...new Set([...(chat.filters.exclude_allergens??[]),...a.exclude_allergens])]}
  }
  if(c.items.length&&chat.filters){
   a.exclude_allergens=[...new Set([...chat.filters.exclude_allergens,...a.exclude_allergens])]
   a.diet??=chat.filters.diet??p.diet
  }
  const cap=Math.min(p.budget,a.max_price??p.budget,c.items.length?chat.cap??p.budget:p.budget)
  const available=cap-c.total+(swap?target[0].quantity*target[0].price:0)
  const filters={...a,max_price:Math.floor(available/quantity),limit:500}
  if(c.items.length&&(!swap||c.items.length>1))filters.restaurant_id=c.items[0].restaurant_id
  if(chosen)filters.restaurant_id=dishes.get(chosen)?.restaurant_id??'unknown'
  const rows=call('search_restaurants',filters).dishes
  const meal=/breakfast|lunch|dinner/.test(t)
  if(meal&&!filters.cuisine&&!filters.query){
   const preference=d=>Number(d.cuisine==='Desserts')*3+Number(!(/breakfast/.test(t)?/idli|dosa|upma|vada/i:/rice|biryani|thali|dal |khichdi|salad|paneer/i).test(d.name))
   rows.sort((x,y)=>preference(x)-preference(y))
  }
  const matches=rows.filter(d=>(!chosen||d.id===chosen)&&(!swap||d.id!==target[0].id))
  if(!matches.length){
   if(a.query&&/egg|prawn|peanut|paneer|chicken/.test(a.query)){
    const examples=[...dishes.values()].filter(d=>d.name.toLowerCase().includes(a.query))
    if(examples.length&&examples.every(d=>!safe(d,p.diet,[...p.allergens,...a.exclude_allergens])))return refuse('I can’t add '+a.query+' because it conflicts with your diet or allergy settings. Try a different dish.')
   }
   const reason='I couldn’t find '+(a.query||a.cuisine||'a matching dish')+' in '+p.city+' for '+quantity+' portion(s) within ₹'+available+'.'
   if(!chosen&&!swap&&!a.restaurant_id&&(a.query||a.cuisine)){
    const other={...filters}
    delete other.cuisine
    delete other.query
    const options=call('search_restaurants',other).dishes.slice(0,2)
    if(options.length){
     remember({filters:{...other,max_price:cap},options:options.map(d=>d.id),suggestedQuantity:quantity})
     return reply('alternative',reason+' Your cart hasn’t changed. Would you like one of these alternatives instead?',{options})
    }
   }
   return refuse(reason+' Try a different dish or a smaller quantity.')
  }
  const top=matches.slice(0,3)
  const browse=!chosen&&!swap&&/^(find|show|suggest|recommend|browse|search|what|list|menu)\b/.test(t)
  if(browse){
   remember({options:top.map(i=>i.id),filters:a,suggestedQuantity:quantity})
   return reply('options','Here are my picks. Which one would you like?',{options:top})
  }
  const d=top[0]
  call('add_to_cart',{dish_id:d.id,quantity,revision,...(swap?{replace_id:target[0].id}:{})})
  remember({filters:a,cap,options:[]})
  return review()
 }catch(e){return refuse(e.message)}
}
