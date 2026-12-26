// A model may propose read-only search filters. It cannot mutate a cart.
import {tools} from './mcp.js'
import {check,diets} from './store.js'
import {cuisines,normalize} from './catalog.js'
export function provider(){
 const {GROQ_API_KEY,GROQ_MODEL,MODEL_URL,MODEL_NAME,MODEL_KEY}=process.env
 if(GROQ_API_KEY?.trim())return {name:'Groq',url:'https://api.groq.com/openai/v1/chat/completions',model:GROQ_MODEL?.trim()||'openai/gpt-oss-20b',key:GROQ_API_KEY.trim().replace(/^Bearer\s+/i,'').replace(/^["']|["']$/g,'')}
 if(MODEL_NAME&&MODEL_URL)return {name:'AI',url:MODEL_URL,model:MODEL_NAME,key:MODEL_KEY}
}
const allowed=['query','cuisine','min_rating','min_spice','max_spice','max_price','max_eta_minutes','diet','exclude_allergens']
const properties=Object.fromEntries(Object.entries(tools[0].inputSchema.properties).filter(([k])=>allowed.includes(k)))
let windowStart=0,count=0
export async function interpret(text,emit){
 const config=provider()
 if(!config)return {}
 let reason='request limit'
 try{
  if(Date.now()-windowStart>60000){windowStart=Date.now();count=0}
  check(++count<=20,'Busy')
  reason='connection'
  const oss=config.name==='Groq'&&config.model.startsWith('openai/gpt-oss-')
  const effort=process.env.GROQ_REASONING_EFFORT
  const res=await fetch(config.url,{method:'POST',signal:AbortSignal.timeout(7000),redirect:'error',
   headers:{'Content-Type':'application/json',...(config.key?{Authorization:'Bearer '+config.key}:{})},
   body:JSON.stringify({model:config.model,temperature:0,max_completion_tokens:oss?1024:240,
    ...(oss?{reasoning_effort:['low','medium','high'].includes(effort)?effort:'low'}:{}),
    messages:[{role:'system',content:'Extract explicit food search preferences from English or Hinglish. Return one search_restaurants tool call. Use a short English dish name in query only for specific dishes, no generic words or restaurant names. Whole order max_price in INR. No guessed defaults. For vague or off-topic input return empty arguments. Cuisines: '+cuisines.join(', ')+'. Allergens: dairy,egg,peanut,tree_nut,soy,gluten,shellfish. Spice 1-5. Omit missing fields, never output null. Use JSON numbers for prices, times and spice. Vegetarian means diet "veg", never "vegetarian". Example: "mild vegetarian meal below 450 rupees" gives {"diet":"veg","max_spice":2,"max_price":450}. For spicy use min_spice 4.'},{role:'user',content:text}],
    tools:[{type:'function',function:{name:'search_restaurants',description:'Find matching dishes',parameters:{type:'object',properties,additionalProperties:false}}}],tool_choice:'required'})})
  if(!res.ok){
   const error=(await res.json().catch(()=>({})))?.error
   const known=['model_decommissioned','model_not_found','tool_use_failed','invalid_api_key','rate_limit_exceeded','model_permission_blocked','invalid_request_error']
   reason='HTTP '+res.status+(known.includes(error?.code)?' '+error.code:'')
   throw Error('Provider unavailable')
  }
  reason='invalid tool response'
  const data=await res.json()
  const fn=data.choices?.[0]?.message?.tool_calls?.[0]?.function
  check(fn?.name==='search_restaurants','Invalid tool')
  const args=JSON.parse(fn.arguments),out={}
  if(typeof args.query==='string'&&/^[a-z\s-]{2,45}$/i.test(args.query))out.query=args.query.trim().toLowerCase()
  if(cuisines.includes(args.cuisine))out.cuisine=args.cuisine
  if(diets.includes(args.diet))out.diet=args.diet
  if(Array.isArray(args.exclude_allergens))out.exclude_allergens=args.exclude_allergens.filter(a=>typeof a==='string').map(normalize)
  for(const k of ['max_spice','min_spice','max_price','max_eta_minutes','min_rating']){
   if(Number.isFinite(args[k])&&args[k]>=0)out[k]=args[k]
  }
  emit({model:config.name+' · search',usage:data.usage})
  return out
 }catch(error){
  if(error?.name==='TimeoutError')reason='timeout'
  emit({model:'Local fallback ('+reason+')'})
  return {}
 }
}
