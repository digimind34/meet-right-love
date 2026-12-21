// Only the signed application bridge may call this function. No request logging.
import postgres from "npm:postgres@3.4.7"
import {createCipheriv,createDecipheriv,createHmac,randomBytes,timingSafeEqual} from "node:crypto"
import {Buffer} from "node:buffer"
const env=(key:string)=>Deno.env.get(key)??""
const master=Buffer.from(env("AFFILIATION_KEY"),"hex")
const bridge=env("PRIVACY_BRIDGE")
const sql=env("PRIVACY_DATABASE_URL")?postgres(env("PRIVACY_DATABASE_URL"),{prepare:false,ssl:"require",max:2,idle_timeout:10,connect_timeout:3,onnotice:()=>{}}):null
function seal(data:Buffer,key:Buffer,id:string){
const iv=randomBytes(12),c=createCipheriv("aes-256-gcm",key,iv)
c.setAAD(Buffer.from(id))
return Buffer.concat([iv,c.update(data),c.final(),c.getAuthTag()])
}
function open(data:Buffer,key:Buffer,id:string){
const c=createDecipheriv("aes-256-gcm",key,data.subarray(0,12))
c.setAAD(Buffer.from(id));c.setAuthTag(data.subarray(-16))
return Buffer.concat([c.update(data.subarray(12,-16)),c.final()])
}
const norm=(s:string)=>s.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]/gu,"")
const uuid=(x:unknown)=>typeof x==="string"&&/^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i.test(x)
const reply=(body:unknown,status=200)=>Response.json(body,{status,headers:{"Cache-Control":"private,no-store",...(status===503?{"Retry-After":"5"}:{})}})
Deno.serve(async req=>{
try{
if(!sql||master.length!==32||bridge.length<32||req.method!=="POST")throw Error()
const raw=await req.text()
if(raw.length>20000||!timingSafeEqual(createHmac("sha256",bridge).update(raw).digest(),Buffer.from(req.headers.get("x-signature")??"","hex")))throw Error()
const {id,at,op,name,targets,hide,text}=JSON.parse(raw)
if(!uuid(id)||!Number.isFinite(at)||Math.abs(Date.now()-at)>10000)throw Error()
const ids=[id]
if(op==="filter"){
if(!Array.isArray(targets)||targets.length>50||typeof hide!=="boolean")throw Error()
for(const t of targets){if(!uuid(t.id)||typeof t.hideChurch!=="boolean")throw Error();ids.push(t.id)}
}
const rows=await sql`select "userId",ciphertext,nonce,"wrappedKey","keyVersion" from public."ChurchAffiliation" where "userId" in ${sql(ids)}`
const values=new Map<string,string>()
for(const row of rows){
if(row.keyVersion!==1)throw Error()
const key=open(Buffer.from(row.wrappedKey),master,row.userId)
values.set(row.userId,open(Buffer.concat([row.nonce,row.ciphertext]),key,row.userId).toString())
}
const mine=values.get(id)
if(op==="filter"){
const allowed=[]
for(const t of targets)if(!mine||mine!==values.get(t.id)||(!hide&&!t.hideChurch))allowed.push(t.id)
return reply({ok:true,ids:allowed,checked:targets.length})
}
if(op!=="save"&&op!=="screen")throw Error()
const value=name===undefined?mine:norm(name)
if(name&&(value!.length<3||name.length>100))throw Error()
if([mine,value].some(v=>v&&norm(text).includes(v)))return reply({ok:false})
if(op==="save"&&name!==undefined){
if(!value)await sql`DELETE FROM public."ChurchAffiliation" WHERE "userId"=${id}`
else{
const key=randomBytes(32),enc=seal(Buffer.from(value),key,id)
await sql`INSERT INTO public."ChurchAffiliation"(id,"userId",ciphertext,nonce,"wrappedKey","keyVersion") VALUES(gen_random_uuid(),${id},${enc.subarray(12)},${enc.subarray(0,12)},${seal(key,master,id)},1) ON CONFLICT("userId") DO UPDATE SET ciphertext=excluded.ciphertext,nonce=excluded.nonce,"wrappedKey"=excluded."wrappedKey","keyVersion"=1`
}}
return reply({ok:true,configured:!!value})
}catch{return reply({},503)}
})
