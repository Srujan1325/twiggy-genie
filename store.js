import { DatabaseSync } from 'node:sqlite'
import { randomBytes, createHash, scrypt, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'
import { cities,centers } from './catalog.js'
const db=new DatabaseSync(process.env.DB || 'twiggy.db')
db.exec(`PRAGMA journal_mode=WAL;
PRAGMA foreign_keys=ON;
CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY,email TEXT UNIQUE,salt TEXT,hash BLOB,state TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS sessions(digest TEXT PRIMARY KEY,uid INTEGER REFERENCES users(id),expires INTEGER);
CREATE INDEX IF NOT EXISTS by_expiry ON sessions(expires);`)
export function check(ok,msg){if(!ok)throw new Error(msg)}
export const nonce=()=>randomBytes(32).toString('hex')
const digest=t=>createHash('sha256').update(t).digest('hex')
export const diets=['veg','jain','eggetarian','nonveg']
export function profile(p){
 const city=cities.find(c=>c.toLowerCase()===String(p.city??cities[0]).trim().toLowerCase().replace(/^bangalore$/,'bengaluru'))
 check(city,'Choose a supported city')
 const {diet='veg',budget=500,address='City centre',allergens=[]}=p
 check(diets.includes(diet),'Unknown diet')
 check(Number.isSafeInteger(budget)&&budget>0&&budget<=100000,'Invalid budget')
 check(typeof address==='string'&&address.trim()&&address.length<=250,'Enter an address')
 check(Array.isArray(allergens)&&allergens.every(a=>typeof a==='string'&&a.trim()&&a.length<=60),'Invalid allergens')
 const [lat,lon]=[p.lat??centers[city][0],p.lng??p.lon??centers[city][1]]
 check(Number.isFinite(lat)&&Math.abs(lat)<=90&&Number.isFinite(lon)&&Math.abs(lon)<=180,'Invalid coordinates')
 return {city,diet,budget,address,allergens,lat,lon}
}
export async function issue(mode,p){
 let uid
 if(mode==='eval'){
  uid=create(null,null,null,p)
 }else{
  const email=String(p.email).trim().toLowerCase()
  check(/^\S+@\S+\.\S+$/.test(email)&&email.length<=200,'Enter a valid email')
  check(typeof p.password==='string'&&p.password.length>=8&&p.password.length<=200,'Use 8–200 characters')
  const user=db.prepare('SELECT id,salt,hash FROM users WHERE email=?').get(email)
  const salt=user?.salt??nonce()
  const hash=await promisify(scrypt)(p.password,salt,64)
  if(mode==='login'){
   check(user&&timingSafeEqual(hash,user.hash),'Invalid login')
   uid=user.id
  }else{
   check(!user,'Email already registered')
   uid=create(email,salt,hash,p)
  }
 }
 const token=nonce()
 db.prepare('DELETE FROM sessions WHERE expires<=?').run(Date.now())
 db.prepare('INSERT INTO sessions VALUES(?,?,?)').run(digest(token),uid,Date.now()+86400000)
 return {token}
}
function create(email,salt,hash,p){
 const state={profile:profile(p),cart:[],orders:[],revision:0,chat:{}}
 return db.prepare('INSERT INTO users(email,salt,hash,state) VALUES(?,?,?,?)').run(email,salt,hash,JSON.stringify(state)).lastInsertRowid
}
export function authenticate(token){
 const row=db.prepare('SELECT uid FROM sessions WHERE digest=? AND expires>?').get(digest(token),Date.now())
 check(row,'Unauthorized')
 return row.uid
}
export function logout(token){db.prepare('DELETE FROM sessions WHERE digest=?').run(digest(token))}
export function read(uid){return JSON.parse(db.prepare('SELECT state FROM users WHERE id=?').get(uid).state)}
// All callbacks are synchronous. A thrown validation error rolls the whole edit back.
export function change(uid,edit){
 db.exec('BEGIN IMMEDIATE')
 try{
  const state=read(uid)
  const result=edit(state)
  db.prepare('UPDATE users SET state=? WHERE id=?').run(JSON.stringify(state),uid)
  db.exec('COMMIT')
  return result
 }catch(e){db.exec('ROLLBACK');throw e}
}
