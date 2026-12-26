import {restaurants,dishes,safe,travel,risks} from './catalog.js'
import {check,nonce} from './store.js'
const stages=['PLACED','ACCEPTED','PREPARING','OUT_FOR_DELIVERY','DELIVERED']
export function status(o,now=Date.now()){
 return {...o,status:o.cancelled?'CANCELLED':stages[Math.min(4,Math.floor((now-o.created)/15000))]}
}
function item(d,p){
 const r=restaurants.get(d.restaurant_id)
 return {...d,allergens:risks(d),restaurant:r.name,cuisine:r.cuisine,eta_minutes:d.prep_minutes+travel(r,p)}
}
export function cart(s){
 const items=s.cart.map(({dish_id,quantity})=>{
  const d=dishes.get(dish_id),r=restaurants.get(d.restaurant_id)
  check(r.is_open&&r.city===s.profile.city,'Restaurant closed or outside your city')
  check(safe(d,s.profile.diet,s.profile.allergens),'Blocked by diet or allergy')
  return {...item(d,s.profile),quantity}
 })
 const total=items.reduce((v,d)=>v+d.quantity*d.price,0)
 check(total<=s.profile.budget,'Above your ₹'+s.profile.budget+' budget. Adjust your profile or reduce the quantity.')
 return {items,total,eta_minutes:Math.max(0,...items.map(d=>d.eta_minutes)),revision:s.revision}
}
function search(s,a){
 const p=s.profile, found=new Map(),matches=[]
 for(const d of dishes.values()){
  const r=restaurants.get(d.restaurant_id)
  if(r.city!==p.city||!r.is_open||a.restaurant_id&&r.id!==a.restaurant_id)continue
  if(a.city&&a.city.toLowerCase()!==p.city.toLowerCase())continue
  if(a.cuisine&&!r.cuisine.toLowerCase().includes(a.cuisine.toLowerCase()))continue
  if(r.rating<(a.min_rating??0)||d.price>Math.min(p.budget,a.max_price??Infinity)||d.spice_level<(a.min_spice??0)||d.spice_level>(a.max_spice??5))continue
  if(!safe(d,p.diet,p.allergens)||!safe(d,a.diet??'nonveg',a.exclude_allergens??[])||a.veg&&d.veg_type!=='veg')continue
  const row=item(d,p)
  if(row.eta_minutes>(a.max_eta_minutes??Infinity))continue
  if(a.query&&!(d.name+' '+r.name+' '+r.cuisine).toLowerCase().includes(a.query.toLowerCase()))continue
  found.set(r.id,r)
  matches.push(row)
 }
 matches.sort((x,y)=>y.rating-x.rating||x.price-y.price||x.eta_minutes-y.eta_minutes)
 return {restaurants:[...found.values()],dishes:matches.slice(0,a.limit??50)}
}
export function invalidate(s){
 s.revision++
 delete s.preview
 delete s.chat.pending
}
export function execute(s,name,a,now=Date.now()){
 switch(name){
 case 'search_restaurants':return search(s,a)
 case 'get_menu':{
  const restaurant=restaurants.get(a.restaurant_id)
  check(restaurant,'Restaurant not found')
  return {restaurant,dishes:search(s,a).dishes}
 }
 case 'add_to_cart':{
  const d=dishes.get(a.dish_id)
  check(d,'Dish not found')
  check(!a.restaurant_id||d.restaurant_id===a.restaurant_id,'Wrong restaurant')
  if(a.revision!==undefined)check(s.revision===a.revision,'Cart changed. Review again.')
  if(a.replace_id){
   check(s.cart.some(i=>i.dish_id===a.replace_id),'Item not in cart')
   s.cart=s.cart.filter(i=>i.dish_id!==a.replace_id)
  }
  const existing=s.cart.find(i=>i.dish_id===d.id)
  const quantity=(a.mode==='set'?0:existing?.quantity??0)+(a.quantity??1)
  check(quantity<=100,'Maximum 100 per item')
  if(!quantity)check(existing&&a.mode==='set','Use set to remove an item')
  s.cart=s.cart.filter(i=>i.dish_id!==d.id)
  if(quantity)s.cart.push({dish_id:d.id,quantity})
  check(new Set(s.cart.map(i=>dishes.get(i.dish_id).restaurant_id)).size<=1,'One restaurant per order. Remove existing items first.')
  invalidate(s)
  return cart(s)
 }
 case 'view_cart':return cart(s)
 case 'preview_order':{
  const c=cart(s)
  check(c.items.length,'Your cart is empty')
  s.preview={confirmation_id:nonce(),expires_at:now+300000,revision:s.revision,requires_second_confirmation:c.total>2000}
  return {...c,...s.preview,address:s.profile.address,city:s.profile.city}
 }
 case 'place_order':{
  const v=s.preview,c=cart(s)
  check(v&&v.confirmation_id===a.confirmation_id&&v.revision===s.revision&&v.expires_at>now&&c.items.length,'Invalid or expired confirmation. Preview again.')
  if(c.total>2000&&!v.second){
   v.second=true
   v.confirmation_id=nonce()
   return {...c,...v,status:'AWAITING_SECOND_CONFIRMATION'}
  }
  const order={...c,order_id:nonce().slice(0,16),created:now,address:s.profile.address,city:s.profile.city}
  s.orders.unshift(order)
  s.cart=[]
  invalidate(s)
  return status(order,now)
 }
 case 'track_order':
 case 'cancel_order':{
  const o=s.orders.find(o=>o.order_id===a.order_id)
  check(o,'Order not found')
  if(name==='cancel_order'){
   check(['PLACED','ACCEPTED'].includes(status(o,now).status),'Cancellation ends when preparation starts')
   o.cancelled=true
  }
  return status(o,now)
 }
 default:throw Error('Unknown tool')
 }
}
