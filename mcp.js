import {execute} from './commerce.js'
import {change,check,diets} from './store.js'
const str={type:'string'},num={type:'number'},bool={type:'boolean'}
const arr=items=>({type:'array',items})
const obj=(properties,required=Object.keys(properties))=>({type:'object',properties,required,additionalProperties:false})
const int=(minimum,maximum)=>({type:'integer',minimum,maximum})
const restaurant=obj({id:str,name:str,city:str,cuisine:str,lat:num,lng:num,rating:num,is_open:bool})
const dish={id:str,name:str,restaurant_id:str,restaurant:str,cuisine:str,veg_type:str,jain_friendly:bool,spice_level:num,allergens:arr(str),price:num,prep_minutes:num,rating:num,eta_minutes:num}
const basket={items:arr(obj({...dish,quantity:num})),total:num,revision:num,eta_minutes:num}
const preview={confirmation_id:str,expires_at:num,requires_second_confirmation:bool}
const order={...basket,order_id:str,status:str,created:num,address:str,city:str,cancelled:bool}
const filters={query:str,restaurant_id:str,city:str,cuisine:str,veg:bool,diet:{...str,enum:diets},exclude_allergens:arr(str),max_price:num,min_rating:num,max_eta_minutes:num,min_spice:num,max_spice:num,limit:int(1,500)}
function tool(name,description,input,required,output,keys){
 return {name,description,inputSchema:obj(input,required),outputSchema:obj(output,keys)}
}
export const tools=[
 tool('search_restaurants','Find open restaurants and matching dishes in your city. Price is INR per dish. ETA includes travel. Profile restrictions always apply.',filters,[],{restaurants:arr(restaurant),dishes:arr(obj(dish))}),
 tool('get_menu','Read a restaurant and its eligible dishes by ID.',{restaurant_id:str},undefined,{restaurant,dishes:arr(obj(dish))}),
 tool('add_to_cart','Add quantity (default 1), set quantity (zero removes), or replace an existing dish by replace_id. One restaurant per cart.',{dish_id:str,restaurant_id:str,quantity:int(0,100),mode:{...str,enum:['add','set']},replace_id:str,revision:num},['dish_id'],basket),
 tool('view_cart','Show current items and total.',{},[],basket),
 tool('preview_order','Show this summary and ask for explicit consent. ID expires in five minutes.',{},[],{...basket,...preview,address:str,city:str}),
 tool('place_order','Only after explicit yes. AWAITING_SECOND_CONFIRMATION requires asking again and using the new ID.',{confirmation_id:str},undefined,{...order,...preview,second:bool},[...Object.keys(basket),'status']),
 ...['track_order','cancel_order'].map(n=>tool(n,n==='track_order'?'Read your order status.':'Cancel before preparation starts.',{order_id:str},undefined,order,['order_id','status','items','total']))
]
function validate(v,s,path='arguments'){
 if(s.type==='object'){
  check(v&&typeof v==='object'&&!Array.isArray(v),'Expected object at '+path)
  for(const key of s.required)check(Object.hasOwn(v,key),'Missing '+key)
  for(const [k,x] of Object.entries(v)){
   check(Object.hasOwn(s.properties,k),'Unknown field '+k)
   validate(x,s.properties[k],k)
  }
 }else if(s.type==='array'){
  check(Array.isArray(v),'Expected list at '+path)
  v.forEach(x=>validate(x,s.items,path))
 }else if(s.type==='integer')check(Number.isInteger(v)&&v>=s.minimum&&v<=s.maximum,'Invalid '+path)
 else check(typeof v===s.type&&(!s.enum||s.enum.includes(v))&&(s.type!=='number'||Number.isFinite(v)),'Invalid '+path)
}
export function call(uid,name,args={}){
 const spec=tools.find(t=>t.name===name)
 check(spec,'Unknown tool')
 validate(args,spec.inputSchema)
 return change(uid,s=>{
  const out=execute(s,name,args)
  validate(out,spec.outputSchema,'output')
  return out
 })
}
export function rpc(uid,req){
 const {id,method,params={}}=req??{}
 const base={jsonrpc:'2.0',id:id??null}
 const error=(code,message)=>({...base,error:{code,message}})
 if(req?.jsonrpc!=='2.0'||typeof method!=='string')return error(-32600,'Invalid request')
 if(id===undefined)return null
 let result
 switch(method){
 case 'initialize':{
  const versions=['2025-11-25','2025-06-18','2025-03-26']
  result={protocolVersion:versions.includes(params?.protocolVersion)?params.protocolVersion:versions[0],capabilities:{tools:{listChanged:false}},serverInfo:{name:'twiggy-genie',version:'1.0.0'}}
  break
 }
 case 'ping':result={};break
 case 'tools/list':result={tools};break
 case 'tools/call':{
  try{
   const data=call(uid,params.name,params.arguments)
   result={structuredContent:data,content:[{type:'text',text:JSON.stringify(data)}],isError:false}
  }catch(e){result={isError:true,content:[{type:'text',text:e.message}]}}
  break
 }
 default:return error(-32601,'Method not found')
 }
 return {...base,result}
}
export function client(uid,emit){
 let count=0
 return (name,args={})=>{
  const {result}=rpc(uid,{id:++count,jsonrpc:'2.0',method:'tools/call',params:{name,arguments:args}})
  emit({tool:name,args:Object.fromEntries(Object.entries(args).filter(([k])=>k!=='confirmation_id')),ok:!result.isError})
  check(!result.isError,result.content[0].text)
  return result.structuredContent
 }
}
