// Server only. Verify a signed, time-limited job against a pending deletion.
import {createClient} from "npm:@supabase/supabase-js@2"
Deno.serve(async req=>{
try{
const key=Deno.env.get("ERASURE_SIGNING_KEY")
if(!key||req.method!=="POST")throw Error()
const raw=await req.text(),enc=new TextEncoder()
const signature=req.headers.get("x-signature")||""
if(!/^[0-9a-f]{64}$/.test(signature))throw Error()
const h=await crypto.subtle.importKey("raw",enc.encode(key),{name:"HMAC",hash:"SHA-256"},false,["verify"])
if(!await crypto.subtle.verify("HMAC",h,Uint8Array.from(signature.match(/../g)!,x=>parseInt(x,16)),enc.encode(raw)))throw Error()
const {id,at}=JSON.parse(raw)
if(!Number.isFinite(at)||Math.abs(Date.now()-at)>30000)throw Error()
const supa=createClient(Deno.env.get("SUPABASE_URL")!,Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!)
const {data}=await supa.from("User").select("authId").eq("id",id).eq("status","deleting").single()
if(!data||!/^[a-f0-9-]{36}$/.test(data.authId))throw Error()
const {error}=await supa.auth.admin.deleteUser(data.authId)
if(error&&error.status!==404)throw Error()
return new Response(null,{status:204})
}catch{return new Response(null,{status:403})}
})