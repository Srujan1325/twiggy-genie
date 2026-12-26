import fs from 'node:fs'
export const centers={Hyderabad:[17.385,78.487],Mumbai:[19.076,72.878],Bengaluru:[12.972,77.595],Delhi:[28.614,77.209],Pune:[18.52,73.857],Chennai:[13.083,80.27],Kolkata:[22.57,88.36]}
const load=name=>JSON.parse(fs.readFileSync(new URL('./data/'+name+'.json',import.meta.url)))
// Project trusted fields only. Descriptions are deliberately unreachable downstream.
export const restaurants=new Map(load('restaurants').map(({id,name,city,cuisine,lat,lng,rating,is_open})=>[id,{id,name,city,cuisine,lat,lng,rating,is_open}]))
export const dishes=new Map(load('dishes').map(d=>[d.id,d]))
export const cities=[...new Set([...restaurants.values()].map(r=>r.city))]
export const cuisines=[...new Set([...restaurants.values()].map(r=>r.cuisine))]
export function normalize(a){
 const k=a.trim().toLowerCase().replace(/[ -]/g,'_')
 return new Map(Object.entries({peanuts:'peanut',groundnut:'peanut',tree_nuts:'tree_nut',milk:'dairy',lactose:'dairy',wheat:'gluten',eggs:'egg',soya:'soy',prawn:'shellfish',shrimp:'shellfish'})).get(k)||k
}
export function risks(d){
 const a=new Set(d.allergens)
 if(/prawn|crab/i.test(d.name))a.add('shellfish')
 if(/paneer|butter|rasmalai|custard|gulab jamun|makhani/i.test(d.name))a.add('dairy')
 if(/peanut/i.test(d.name))a.add('peanut')
 if(d.veg_type==='egg')a.add('egg')
 return [...a]
}
export function safe(d,diet,avoid){
 if(diet==='jain'&&!d.jain_friendly)return false
 if(diet!=='nonveg'&&d.veg_type!=='veg'&&!(diet==='eggetarian'&&d.veg_type==='egg'))return false
 const tags=risks(d)
 return avoid.every(x=>{
  const a=normalize(x)
  if(a==='nuts'||a==='nut')return !tags.includes('peanut')&&!tags.includes('tree_nut')
  return ['dairy','egg','peanut','tree_nut','gluten','soy','shellfish'].includes(a)&&!tags.includes(a)
 })
}
export function travel(r,p){
 const rad=x=>x*Math.PI/180
 const h=Math.sin(rad(r.lat-p.lat)/2)**2+Math.cos(rad(p.lat))*Math.cos(rad(r.lat))*Math.sin(rad(r.lng-p.lon)/2)**2
 return Math.ceil(2*6371*Math.asin(Math.sqrt(Math.min(1,h)))*60/25)
}
