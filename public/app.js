const $=s=>document.querySelector(s)
const form=$('#settings'),field=n=>form.elements.namedItem(n)
let token=sessionStorage.token,account=sessionStorage.account,mode,state,watch,speaking=false,busy=false
function add(parent,tag,text,cls){
 const el=document.createElement(tag)
 if(cls)el.className=cls
 el.textContent=text
 parent.append(el)
 return el
}
function button(parent,text,action){
 const el=add(parent,'button',text)
 el.type='button'
 el.onclick=action
 return el
}
function bubble(text,cls=''){
 $('#welcome').hidden=true
 const el=add($('#feed'),'div',text,'bubble '+cls)
 scrollFeed()
 return el
}
function scrollFeed(){$('#feed').scrollTop=$('#feed').scrollHeight}
async function request(path,body,signal){
 const r=await fetch('/api/'+path,{method:body?'POST':'GET',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined,signal})
 if(!r.ok)throw Error((await r.json()).error||'Connection failed')
 return r
}
async function api(path,body){return (await request(path,body)).json()}
async function stream(path,body,cb,signal){
 const r=await request(path,body,signal)
 const reader=r.body.getReader(),dec=new TextDecoder()
 let buffer=''
 while(true){
  const {value,done}=await reader.read()
  if(done)return
  buffer+=dec.decode(value,{stream:true})
  const frames=buffer.split('\n\n')
  buffer=frames.pop()
  frames.filter(f=>f.startsWith('data: ')).forEach(f=>cb(JSON.parse(f.slice(6))))
 }
}
let catalog=[],activeCuisine='',openShop='',catalogRequest=0
const cuisines=['South Indian','Chinese','Biryani','Street Food','Healthy','Desserts','North Indian','Seafood']
function tab(name){
 document.body.dataset.tab=name
 for(const b of document.querySelectorAll('#tabs button'))b.setAttribute('aria-pressed',String(b.id===name))
 if(name==='assistant')scrollFeed()
}
for(const b of document.querySelectorAll('#tabs button'))b.onclick=()=>tab(b.id)
function photo(parent,cuisine){
 const el=add(parent,'div','','photo food'+cuisines.indexOf(cuisine))
 el.setAttribute('aria-hidden','true')
}
function drawCards(){
 const query=$('#lookup').value.trim().toLowerCase()
 const cards=$('#cards')
 cards.replaceChildren()
 const shops=catalog.filter(r=>(!activeCuisine||activeCuisine===r.cuisine)&&[r.name,r.cuisine,...r.menu.map(d=>d.name)].some(x=>x.toLowerCase().includes(query)))
 $('#area').textContent=state.profile.city+'  /  '+shops.length+' open '+(shops.length===1?'restaurant':'restaurants')
 if(!shops.length)add(cards,'p','No matches. Try another search or review your saved preferences.')
 for(const r of shops){
  const b=button(cards,'',()=>showMenu(r.id))
  b.className='shop'
  photo(b,r.cuisine)
  const line=add(b,'div','','shopline')
  add(line,'strong',r.name)
  add(line,'span','★ '+r.rating.toFixed(1),'stars')
  add(b,'small',r.cuisine+' · From ₹'+Math.min(...r.menu.map(d=>d.price)))
  add(b,'div','From '+Math.min(...r.menu.map(d=>d.eta_minutes))+' min   ·   View menu →','go')
 }
}
async function loadCatalog(){
 const seq=++catalogRequest
 try{
  const {restaurants,dishes}=await api('search_restaurants',{limit:500})
  if(seq!==catalogRequest)return
  catalog=restaurants.map(r=>({...r,menu:dishes.filter(d=>d.restaurant_id===r.id)})).filter(r=>r.menu.length).sort((a,b)=>b.rating-a.rating)
  const groups=[...new Set(catalog.map(r=>r.cuisine))]
  catalog.sort((a,b)=>catalog.filter(x=>x.cuisine===a.cuisine&&x.rating>a.rating).length-catalog.filter(x=>x.cuisine===b.cuisine&&x.rating>b.rating).length)
  activeCuisine=''
  $('#filters').replaceChildren()
  for(const c of ['',...groups]){
   const b=button($('#filters'),c||'All',()=>{
    activeCuisine=c
    for(const x of $('#filters').children)x.setAttribute('aria-pressed',String(x===b))
    drawCards()
   })
   b.setAttribute('aria-pressed',String(!c))
  }
  drawCards()
  if(openShop)showMenu(openShop)
 }catch(e){$('#area').textContent=e.message}
}
$('#lookup').oninput=drawCards
function backToList(){
 openShop=''
 $('#listing').hidden=false
 $('#menu').hidden=true
 $('#explore').scrollTop=0
}
async function showMenu(id){
 const shop=catalog.find(r=>r.id===id)
 if(!shop)return backToList()
 openShop=id
 const menu=$('#menu')
 menu.hidden=false
 $('#listing').hidden=true
 $('#explore').scrollTop=0
 menu.replaceChildren()
 button(menu,'← Restaurants',backToList)
 photo(menu,shop.cuisine)
 add(menu,'h2',shop.name)
 add(menu,'small',shop.cuisine+' · ★ '+shop.rating.toFixed(1)+' · '+state.profile.city)
 button(menu,'Ask Genie to compare dishes',()=>send('Compare dishes at '+shop.id,'Compare dishes at '+shop.name)).className='consult'
 const box=add(menu,'div','Checking your preferences…')
 try{
  const {dishes}=await api('get_menu',{restaurant_id:id})
  box.textContent=dishes.length?'':'No dishes fit this profile.'
  const q=$('#lookup').value.toLowerCase().trim()
  dishes.sort((a,b)=>Number(b.name.toLowerCase().includes(q))-Number(a.name.toLowerCase().includes(q))||a.price-b.price)
  for(const d of dishes){
   const line=add(box,'div','','dish')
   const left=add(line,'div','')
   add(left,'strong',d.name+' · ₹'+d.price)
   add(left,'div',d.veg_type+' · '+d.eta_minutes+' min · Spice '+d.spice_level+'/5'+(d.jain_friendly?' · Jain':''))
   add(left,'small',d.allergens.length?'Contains '+d.allergens.join(', '):'No allergens listed')
   button(line,'+ Add',()=>send('Add '+d.id,'Add '+d.name))
  }
 }catch(e){box.textContent=e.message}
}
function render(next){
 const prev=state
 state=next
 const {profile:p,cart:c,orders}=next
 if(JSON.stringify(prev?.profile)!==JSON.stringify(p)){if(prev&&prev.profile.city!==p.city)$('#lookup').value='';loadCatalog()}
 $('#basket').textContent='Cart · ₹'+c.total
 $('#clear').hidden=!c.items.length
 $('#where').textContent=p.city+' ⌄'
 $('#prefs').textContent=field('diet').querySelector('[value="'+p.diet+'"]').textContent+' · ₹'+p.budget+' limit\n'+(p.allergens.length?'Avoid '+p.allergens.join(', '):'No allergies listed')+'\n'+p.address
 const n=c.items.reduce((s,d)=>s+d.quantity,0);$('#count').textContent=n+(n===1?' item':' items')
 $('#items').replaceChildren()
 for(const d of c.items){
  const item=add($('#items'),'div','','item')
  add(item,'b',d.name)
  add(item,'div',d.restaurant)
  const row=add(item,'div','','row')
  button(row,'−',()=>send('set '+d.id+' to '+(d.quantity-1)))
  add(row,'span',d.quantity)
  button(row,'+',()=>send('set '+d.id+' to '+(d.quantity+1)))
  add(row,'b','₹'+d.price*d.quantity)
 }
 $('#total').textContent=''
 if(c.total)add($('#total'),'b','Total  ₹'+c.total+'  ·  '+c.eta_minutes+' min','row')
 $('#review').disabled=!c.total
 $('#orders').replaceChildren()
 if(orders.length)add($('#orders'),'b','Recent orders')
 for(const o of orders){
  const old=prev?.orders.find(v=>v.order_id===o.order_id)
  if(old&&old.status!==o.status)bubble(o.items[0].restaurant+' · '+o.status.replaceAll('_',' '))
  const item=add($('#orders'),'div',o.items[0].name+' · ₹'+o.total+'\n'+o.status.replaceAll('_',' '),'item')
  if(['PLACED','ACCEPTED'].includes(o.status))button(item,'Cancel order',()=>send('cancel order '+o.order_id))
 }
}
async function send(message,label=message){
 if(busy||!message.trim())return
 busy=true
 $('#prompt').value=''
 $('#send').disabled=true
 tab('assistant')
 for(const b of document.querySelectorAll('#feed .chips button'))b.disabled=true
 bubble(label,'mine')
 const trace=add($('#feed'),'details',''),summary=add(trace,'summary','Checking…')
 const answer=bubble(''),calls=[]
 try{
  await stream('chat',{message},e=>{
   if(e.error)throw Error(e.error)
   if(e.tool||e.model){
    calls.push(e.tool||e.model)
    summary.textContent=calls.join(' → ')
    add(trace,'pre',JSON.stringify(e,null,2))
   }
   if(e.delta)answer.textContent+=e.delta
   if(e.done){
    render(e.state)
    if(!calls.length)trace.remove()
    const row=add($('#feed'),'div','','chips')
    for(const [i,d] of (e.options||[]).entries())button(row,d.name+' · ₹'+d.price+' · '+d.eta_minutes+' min',()=>send(String(i+1),'Add '+d.name))
    if(['preview','again'].includes(e.kind)){
     button(row,e.kind==='again'?'Yes, confirm again':'Yes, place order',()=>send('yes'))
     button(row,'No',()=>send('no'))
    }
    if(speaking)window.speechSynthesis.speak(new SpeechSynthesisUtterance(answer.textContent))
   }
   scrollFeed()
  })
 }catch(e){answer.textContent=e.message;trace.remove()}
 finally{busy=false;$('#send').disabled=false;if(!matchMedia('(max-width:850px)').matches)$('#prompt').focus()}
}
function settings(m){
 mode=m
 $('#error').textContent=''
 $('#credentials').hidden=m==='profile'
 $('#details').hidden=m==='login'
 $('#switch').hidden=m==='profile'
 $('#logout').hidden=!account
 $('#switch').textContent=m==='login'?'Create an account':'Already registered? Sign in'
 $('#title').textContent={profile:'Delivery profile',login:'Sign in',signup:'Create account'}[m]
 $('#save').textContent=m==='profile'?'Save preferences':$('#title').textContent
 for(const x of form.querySelectorAll('input,select'))x.disabled=!!x.closest('[hidden]')
 for(const k of ['city','diet','address','allergens','budget'])field(k).value=state.profile[k]
 field('lat').value=field('lon').value=''
 if(!form.parentElement.open)form.parentElement.showModal()
}
field('city').onchange=()=>{field('lat').value=field('lon').value=''}
form.onsubmit=async e=>{
 e.preventDefault()
 const data=Object.fromEntries(new FormData(form))
 if(mode!=='login'){
  data.allergens=data.allergens.split(',').map(s=>s.trim()).filter(Boolean)
  data.budget=Number(data.budget)
  for(const key of ['lat','lon']){
   if(data[key])data[key]=Number(data[key])
   else if(data.city===state.profile.city)data[key]=state.profile[key]
   else delete data[key]
  }
 }
 try{
  const result=await api(mode,data)
  if(result.token){
   sessionStorage.token=result.token
   sessionStorage.account='1'
   location.reload()
  }else{render(result);form.parentElement.close()}
 }catch(e){$('#error').textContent=e.message}
}
$('#switch').onclick=()=>settings(mode==='login'?'signup':'login')
$('#logout').onclick=async()=>{await api('logout',{});sessionStorage.clear();location.reload()}
$('#close').onclick=()=>form.parentElement.close()
$('#edit').onclick=$('#where').onclick=()=>settings('profile')
$('#account').onclick=()=>settings(account?'profile':'login')
$('#clear').onclick=()=>send('clear cart')
$('#review').onclick=()=>send('preview')
$('#compose').onsubmit=e=>{e.preventDefault();send($('#prompt').value)}
$('#speak').onclick=()=>{
 if(!window.speechSynthesis)return bubble('Speech output is unavailable in this browser.')
 speaking=!speaking
 if(!speaking)window.speechSynthesis.cancel()
 $('#speak').textContent=speaking?'Voice on':'Voice off'
}
$('#mic').onclick=()=>{
 const Recognition=window.SpeechRecognition||window.webkitSpeechRecognition
 if(!Recognition)return bubble('Dictation is unavailable in this browser. Type your request below.')
 const r=new Recognition()
 r.lang='en-IN'
 r.onresult=e=>{$('#prompt').value=e.results[0][0].transcript}
 r.onerror=()=>bubble('Couldn’t hear you. Check microphone access or type instead.')
 r.onend=()=>{$('#prompt').placeholder='Ask Genie for a meal…'}
 r.start()
 $('#prompt').placeholder='Listening…'
}
async function start(){
 const config=await api('config')
 for(const city of config.cities)add(field('city'),'option',city)
 if(config.model){
  $('#engine').textContent=config.provider+' assisted'
  $('#disclosure').textContent='Simulated orders · Search messages go to '+config.provider+'. Avoid personal details.'
 }
 if(!token)token=sessionStorage.token=(await api('eval/token',{city:'Bengaluru',diet:'veg',budget:500,allergens:[]})).token
 render(await api('me'))
 $('#account').textContent=account?'Account':'Sign in'
 const hour=new Date().getHours()
 const idea=hour<11?'Show breakfast options':hour<17?'Show lunch options':'Show dinner options'
 for(const text of ['Spicy under ₹300',idea,state.orders.length?'My usual':'Dessert under ₹150'])button($('#ideas'),text,()=>send(text))
 watch=new AbortController()
 while(!watch.signal.aborted){
  try{await stream('events',null,render,watch.signal)}catch(e){if(e.message==='Unauthorized')break}
  await new Promise(resolve=>setTimeout(resolve,3000))
 }
}
start().catch(e=>{if(e.message==='Unauthorized'){sessionStorage.clear();location.reload()}else bubble(e.message)})
