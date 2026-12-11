const cors = {
  "Access-Control-Allow-Origin": "https://feature-automatic-admin-pane.live-path-santhiya-platform.pages.dev",
  "Access-Control-Allow-Methods": "GET,POST,PATCH,OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type,Authorization",
  "Access-Control-Max-Age": "86400"
};
const json=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{"Content-Type":"application/json; charset=utf-8",...cors}});
const fail=(message,status=400)=>json({ok:false,error:message},status);
const hex=b=>[...new Uint8Array(b)].map(x=>x.toString(16).padStart(2,"0")).join("");
const hash=async s=>hex(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(s)));
const randomId=()=>crypto.randomUUID();
async function passwordHash(password,salt){
  const key=await crypto.subtle.importKey("raw",new TextEncoder().encode(password),"PBKDF2",false,["deriveBits"]);
  const bits=await crypto.subtle.deriveBits({name:"PBKDF2",salt:new TextEncoder().encode(salt),iterations:210000,hash:"SHA-256"},key,256);
  return hex(bits);
}
async function body(req){try{return await req.json()}catch{return null}}
async function auth(req,env){
  const token=(req.headers.get("Authorization")||"").replace(/^Bearer\s+/i,"");
  if(!token)return null;
  const row=await env.DB.prepare("SELECT a.id,a.full_name,a.email,a.role FROM admin_sessions s JOIN admin_users a ON a.id=s.admin_id WHERE s.token_hash=? AND s.expires_at>? AND a.active=1").bind(await hash(token),new Date().toISOString()).first();
  return row||null;
}
async function audit(env,admin,action,type=null,id=null,details=null){
  await env.DB.prepare("INSERT INTO admin_audit_logs(id,admin_id,action,target_type,target_id,details) VALUES(?,?,?,?,?,?)").bind(randomId(),admin.id,action,type,id,details?JSON.stringify(details):null).run();
}
async function issueSession(env,admin){
  const token=Array.from(crypto.getRandomValues(new Uint8Array(32)),b=>b.toString(16).padStart(2,"0")).join("");
  const expires=new Date(Date.now()+8*60*60*1000).toISOString();
  await env.DB.prepare("INSERT INTO admin_sessions(token_hash,admin_id,expires_at) VALUES(?,?,?)").bind(await hash(token),admin.id,expires).run();
  await env.DB.prepare("UPDATE admin_users SET last_login_at=CURRENT_TIMESTAMP WHERE id=?").bind(admin.id).run();
  return {token,expires_at:expires};
}
export default {
 async fetch(req,env){
  if(req.method==="OPTIONS")return new Response(null,{status:204,headers:cors});
  const url=new URL(req.url), path=url.pathname.replace(/\/+$/,"")||"/";
  try{
   if(path==="/api/health"&&req.method==="GET")return json({ok:true,service:"Live Path Santhiya API"});\n   if(path==="/api/setup/status"&&req.method==="GET"){const count=await env.DB.prepare("SELECT COUNT(*) AS n FROM admin_users").first();return json({ok:true,setup_required:count.n===0});}
   if(path==="/api/setup"&&req.method==="POST"){
    const data=await body(req); if(!data||!env.BOOTSTRAP_TOKEN)return fail("Admin setup is not configured",503);
    if(data.bootstrap_token!==env.BOOTSTRAP_TOKEN)return fail("Invalid setup token",401);
    const count=await env.DB.prepare("SELECT COUNT(*) AS n FROM admin_users").first();
    if(count.n>0)return fail("Initial setup has already been completed",409);
    if(!data.full_name||!data.email||!data.password||String(data.password).length<12)return fail("Name, email and a password of at least 12 characters are required");
    const salt=Array.from(crypto.getRandomValues(new Uint8Array(16)),b=>b.toString(16).padStart(2,"0")).join("");
    const admin={id:randomId(),full_name:String(data.full_name).trim(),email:String(data.email).trim().toLowerCase(),role:"super_admin"};
    await env.DB.prepare("INSERT INTO admin_users(id,full_name,email,password_salt,password_hash,role) VALUES(?,?,?,?,?,'super_admin')").bind(admin.id,admin.full_name,admin.email,salt,await passwordHash(data.password,salt)).run();
    await audit(env,admin,"initial_admin_created","admin",admin.id);
    const session=await issueSession(env,admin); return json({ok:true,admin, ...session},201);
   }
   if(path==="/api/login"&&req.method==="POST"){
    const data=await body(req); if(!data?.email||!data?.password)return fail("Email and password are required");
    const admin=await env.DB.prepare("SELECT * FROM admin_users WHERE email=? COLLATE NOCASE AND active=1").bind(String(data.email).trim()).first();
    if(!admin||await passwordHash(String(data.password),admin.password_salt)!==admin.password_hash)return fail("Invalid email or password",401);
    const session=await issueSession(env,admin); await audit(env,admin,"login");
    return json({ok:true,admin:{id:admin.id,full_name:admin.full_name,email:admin.email,role:admin.role},...session});
   }
   if(path==="/api/logout"&&req.method==="POST"){
    const admin=await auth(req,env); if(!admin)return fail("Please sign in",401);
    const token=(req.headers.get("Authorization")||"").replace(/^Bearer\s+/i,"");
    await env.DB.prepare("DELETE FROM admin_sessions WHERE token_hash=?").bind(await hash(token)).run(); await audit(env,admin,"logout"); return json({ok:true});
   }
   const admin=await auth(req,env); if(!admin)return fail("Please sign in",401);
   if(path==="/api/me"&&req.method==="GET")return json({ok:true,admin});
   if(path==="/api/dashboard"&&req.method==="GET"){
    const [teachers,videos,pending,approved]=await Promise.all([
     env.DB.prepare("SELECT COUNT(*) n FROM teachers").first(),
     env.DB.prepare("SELECT COUNT(*) n FROM santhiya_videos").first(),
     env.DB.prepare("SELECT COUNT(*) n FROM santhiya_videos WHERE status='pending'").first(),
     env.DB.prepare("SELECT COUNT(*) n FROM santhiya_videos WHERE status='approved'").first()
    ]);
    return json({ok:true,stats:{teachers:teachers.n,videos:videos.n,pending:pending.n,approved:approved.n}});
   }
   if(path==="/api/teachers"&&req.method==="GET"){
    const rows=await env.DB.prepare("SELECT id,full_name,email,active,created_at FROM teachers ORDER BY created_at DESC LIMIT 200").all(); return json({ok:true,teachers:rows.results});
   }
   if(path==="/api/videos"&&req.method==="GET"){
    const rows=await env.DB.prepare("SELECT v.id,v.title,v.description,v.status,v.created_at,v.teacher_id,t.full_name AS teacher_name FROM santhiya_videos v LEFT JOIN teachers t ON t.id=v.teacher_id ORDER BY v.created_at DESC LIMIT 200").all(); return json({ok:true,videos:rows.results});
   }
   const match=path.match(/^\/api\/videos\/([\w-]+)\/(approve|reject)$/);
   if(match&&req.method==="POST"){
    if(admin.role==="content_manager"&&match[2]!=="approve")return fail("Insufficient permission",403);
    const result=await env.DB.prepare("UPDATE santhiya_videos SET status=?,reviewed_at=CURRENT_TIMESTAMP,reviewed_by=? WHERE id=?").bind(match[2]==="approve"?"approved":"rejected",admin.id,match[1]).run();
    if(!result.meta.changes)return fail("Video not found",404);
    await audit(env,admin,"video_"+match[2],"video",match[1]); return json({ok:true});
   }
   if(path==="/api/audit"&&req.method==="GET"){
    const rows=await env.DB.prepare("SELECT l.id,l.action,l.target_type,l.target_id,l.details,l.created_at,a.full_name AS admin_name FROM admin_audit_logs l JOIN admin_users a ON a.id=l.admin_id ORDER BY l.created_at DESC LIMIT 100").all(); return json({ok:true,logs:rows.results});
   }
   return fail("Not found",404);
  }catch(e){return fail("Server error",500);}
 }
};
