import { createHash, randomBytes, randomUUID, scrypt as scryptCallback, timingSafeEqual } from 'node:crypto';
import { database, ensureSchema } from './database.js';
import { applyDemoBalanceEffect, seedDemoBalances } from './balances.js';

type User = { id: string; name: string; email: string; salt: string; password_hash: string; created_at: string; is_active: boolean };
type State = Record<string, any>;
const isGuest = (u: Pick<User, 'email'>) => u.email.startsWith('guest+') && u.email.endsWith('@demo.invalid');
const safeUser = (u: User) => ({ id: u.id, name: u.name, email: u.email, demoOnly: true, guest: isGuest(u) });
const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');
const makeId = (prefix: string) => prefix + '-' + randomUUID();
const derive = (password: string, salt: string) => new Promise<Buffer>((resolve, reject) => scryptCallback(password, salt, 64, (error, key) => error ? reject(error) : resolve(key as Buffer)));
const json = (data: unknown, status = 200) => Response.json(data, { status, headers: { 'cache-control': 'no-store' } });
async function readBody(request: Request) { try { return await request.json() as Record<string, any>; } catch { return {}; } }
function seedState(user: Pick<User, 'id' | 'name' | 'email'>): State {
  const suffix=user.id.slice(-8).toUpperCase(), customerId='DEMO-CUSTOMER-'+suffix, accountId='DEMO-ACCOUNT-'+suffix, accountNumber='DEMO-ACCT-'+suffix;
  const controls={UPI:true,IMPS:true,NEFT:true,RTGS:true,'Debit card':true,'Credit card':true};
  const sample=[['UPI',850,'Sample Grocery Store','Approved'],['IMPS',12500,'Sample Rent Account','Approved'],['NEFT',48000,'Sample Supplier','Blocked'],['RTGS',175000,'Sample Project Account','Approved'],['Debit card',2350,'Sample Department Store','Approved'],['Credit card',7200,'Sample Online Shop','Rejected']];
  const transactions=sample.map(([paymentType,amount,beneficiary,status],i)=>({id:'TX-'+suffix+'-'+String(i+1).padStart(3,'0'),occurredAt:new Date(Date.now()-(sample.length-i)*60000).toISOString(),customerId,accountId,accountNumber,paymentType,amount:Number(amount),currency:'INR',beneficiary,status,result:status,reason:'Synthetic sample transaction.',simulated:true,demoOnly:true}));
  const instruments=[
    {id:'DEMO-DEBIT-'+suffix,accountId,type:'Debit card',holder:user.name.toUpperCase(),cardNumber:'0000000000000000',expiry:'12/30',cvv:'000',pin:'0000',masked:'•••• 0000',demoOnly:true},
    {id:'DEMO-CREDIT-'+suffix,accountId,type:'Credit card',holder:user.name.toUpperCase(),cardNumber:'0000000000000000',expiry:'12/30',cvv:'000',pin:'0000',masked:'•••• 0000',demoOnly:true},
    {id:'DEMO-UPI-'+suffix,accountId,type:'UPI',upiId:'demo.customer@example.test',status:'Active',demoOnly:true},
    {id:'DEMO-IMPS-'+suffix,accountId,type:'IMPS',mmid:'0000000',mobile:'+91 00000 00000',status:'Active',demoOnly:true},
    {id:'DEMO-NEFT-'+suffix,accountId,type:'NEFT',reference:'DEMO-NEFT-REF-001',status:'Active',demoOnly:true},
    {id:'DEMO-RTGS-'+suffix,accountId,type:'RTGS',reference:'DEMO-RTGS-REF-001',status:'Active',demoOnly:true},
  ];
  return {schemaVersion:1,customer:{id:customerId,name:user.name,email:user.email,address:'DEMO ADDRESS, SAMPLE CITY',mobile:'+91 00000 00000',demoOnly:true},accounts:[{id:accountId,customerId,accountNumber,accountType:'Savings',status:'Active',demoOnly:true}],balances:seedDemoBalances(accountId,instruments),instruments,trustedPersons:[],controls,stopSwitchActive:false,tpm:{enabled:false,threshold:25000,channels:['UPI','IMPS','NEFT','RTGS'],activationState:'OFF',coolingCompleted:false},demoSettings:{approvalWindowSeconds:60,activationCoolingSeconds:60},demoSession:{stopSwitchActive:false,controls,cardSettings:{debit:{ATM:true,POS:true,Online:true,Contactless:true,Domestic:true,International:false},credit:{ATM:false,POS:true,Online:true,Contactless:true,Domestic:true,International:false}},trustedPersons:[],tpmEnabled:false,tpmThreshold:'25000',tpmChannels:['UPI','IMPS','NEFT','RTGS'],paymentRequests:[],auditEvents:[],testCount:0,updatedAt:Date.now(),updatedBy:'seed'},transactions,approvalRequests:[]};
}
async function getUser(request:Request):Promise<User|null>{
 const bearer=request.headers.get('authorization')||'';if(!bearer.startsWith('Bearer '))return null;
 const rows=await database()`SELECT u.id,u.name,u.email,u.salt,u.password_hash,u.created_at,u.is_active FROM trustflow_demo_sessions s JOIN trustflow_demo_users u ON u.id=s.user_id WHERE s.token_hash=${hashToken(bearer.slice(7))} AND s.expires_at>now() AND u.is_active=true LIMIT 1`;
 return (rows[0] as User|undefined)||null;
}
async function loadState(userId:string):Promise<State>{
 const rows=await database()`SELECT state FROM trustflow_demo_state WHERE user_id=${userId} LIMIT 1`;if(rows[0]){const state=(rows[0] as {state:State}).state;if(!Array.isArray(state.balances)){state.balances=seedDemoBalances(String(state.accounts?.[0]?.id||''),state.instruments||[]);await saveState(userId,state)}return state}
 const users=await database()`SELECT id,name,email FROM trustflow_demo_users WHERE id=${userId} LIMIT 1`;if(!users[0])throw new Error('Demo account was not found.');
 const state=seedState(users[0] as Pick<User,'id'|'name'|'email'>);await saveState(userId,state);return state;
}
async function saveState(userId:string,state:State){await database()`INSERT INTO trustflow_demo_state(user_id,state,updated_at) VALUES(${userId},${JSON.stringify(state)}::jsonb,now()) ON CONFLICT(user_id) DO UPDATE SET state=EXCLUDED.state,updated_at=now()`}
const tpAuditDetails=(person:any)=>({trustedPersonId:String(person?.recordId||person?.id||''),trustedPersonName:String(person?.name||''),trustedPersonRole:String(person?.role||'')});
async function addAudit(userId:string,event:string,actor='Demo user',refs:Record<string,unknown>={}){await database()`INSERT INTO trustflow_demo_audit(id,user_id,actor,event,payment_type,amount,transaction_id,request_id,trusted_person_id,trusted_person_name,trusted_person_role) VALUES(${makeId('AUD')},${userId},${actor.slice(0,80)},${event.slice(0,160)},${String(refs.paymentType||'')||null},${Number(refs.amount)||null},${String(refs.transactionId||'')||null},${String(refs.requestId||'')||null},${String(refs.trustedPersonId||'')||null},${String(refs.trustedPersonName||'')||null},${String(refs.trustedPersonRole||'')||null})`}
function preview(state:State){
 const transactions=[...state.transactions].sort((a,b)=>Date.parse(String(b.occurredAt||0))-Date.parse(String(a.occurredAt||0))).slice(0,100).map((r:any)=>({id:r.id,occurredAt:r.occurredAt,paymentType:r.paymentType,amount:r.amount,currency:r.currency,beneficiary:r.beneficiary,status:r.status,result:r.result,reason:r.reason,simulated:true}));
 const approvalRequests=state.approvalRequests.map((r:any)=>{const t=state.transactions.find((x:any)=>x.id===r.transactionId);return{id:r.id,transactionId:r.transactionId,trustedPersonId:r.trustedPersonId,paymentType:t?.paymentType,amount:t?.amount,currency:t?.currency||'INR',transactionAt:t?.occurredAt,beneficiary:t?.beneficiary,createdAt:r.createdAt,expiresAt:r.expiresAt,status:r.status}});
 return {transactions,approvalRequests,balances:state.balances,tpm:{enabled:state.tpm.enabled,activationState:state.tpm.activationState,coolingCompleted:state.tpm.coolingCompleted===true,activationEndsAt:state.tpm.activationEndsAt||null,coolingRemainingSeconds:state.tpm.activationState==='Cooling'?Math.max(0,Math.ceil((Number(state.tpm.activationEndsAt)-Date.now())/1000)):0,activationGuidancePending:!!state.tpm.activationGuidancePending,activationGuidanceAt:state.tpm.activationGuidanceAt||null}};
}
async function expire(userId:string,state:State){
 let changed=false;const now=Date.now();
 for(const person of Array.isArray(state.demoSession.trustedPersons)?state.demoSession.trustedPersons:[])if(person.role==='Alternate'&&(person.status==='Accepted'||person.status==='Registered')&&!person.coolingCompleted&&Number(person.coolingEndsAt)>0&&Number(person.coolingEndsAt)<=now){person.coolingCompleted=true;person.activationGuidancePending=true;person.activationGuidanceAt=now;const storedPerson=(state.trustedPersons||[]).find((record:any)=>String(record.recordId||record.id)===String(person.recordId||person.id));if(storedPerson){storedPerson.coolingCompleted=true;storedPerson.activationGuidancePending=true;storedPerson.activationGuidanceAt=now}state.demoSession.updatedAt=now;state.demoSession.updatedBy='system';const refs=tpAuditDetails(person);await addAudit(userId,'TP_COOLING_COMPLETED_ALTERNATE','System',refs);await addAudit(userId,'TP_ALTERNATE_ACTIVATION_GUIDANCE_SENT','System',refs);changed=true}
  if(state.tpm.activationState==='Cooling'&&Number(state.tpm.activationEndsAt)<=now){const primary=(state.demoSession.trustedPersons||[]).find((person:any)=>person.role==='Primary'&&(person.status==='Accepted'||person.status==='Registered'));if(primary){primary.coolingCompleted=true;await addAudit(userId,'TP_COOLING_COMPLETED_PRIMARY','System',tpAuditDetails(primary))}state.tpm.activationState='Ready';state.tpm.enabled=false;state.tpm.coolingCompleted=true;state.tpm.activationGuidancePending=true;state.tpm.activationGuidanceAt=now;state.demoSession.tpmEnabled=false;state.demoSession.updatedAt=now;state.demoSession.updatedBy='system';await addAudit(userId,'TPM_COOLING_COMPLETED','System',tpAuditDetails(primary));await addAudit(userId,'TPM_ACTIVATION_GUIDANCE_SENT','System',tpAuditDetails(primary));changed=true}
 for(const r of state.approvalRequests)if(r.status==='Pending approval'&&Number(r.expiresAt)<=now){r.status='Expired';const t=state.transactions.find((x:any)=>x.id===r.transactionId);if(t){t.status='Expired';applyDemoBalanceEffect(state,t,'release')}await addAudit(userId,'TP_APPROVAL_EXPIRED','System',{requestId:r.id,transactionId:r.transactionId,paymentType:t?.paymentType,amount:t?.amount});changed=true}
 if(changed)await saveState(userId,state);return state;
}
async function startSession(user:User,lifetimeMs=7*24*60*60*1000){const token=randomBytes(32).toString('base64url');await database()`INSERT INTO trustflow_demo_sessions(token_hash,user_id,expires_at) VALUES(${hashToken(token)},${user.id},now()+(${lifetimeMs} * interval '1 millisecond'))`;return token}
async function adminAllowed(request:Request){const a=Buffer.from(process.env.TRUSTFLOW_ADMIN_KEY||''),b=Buffer.from(request.headers.get('x-trustflow-admin-key')||'');return a.length>0&&a.length===b.length&&timingSafeEqual(a,b)}
export async function handleApi(request:Request):Promise<Response>{
 try{
  await ensureSchema();const sql=database(),url=new URL(request.url),requestedApiPath=url.searchParams.get('__trustflow_path'),path=url.pathname==='/api'&&requestedApiPath?'/api/'+requestedApiPath.replace(/^\/+/, ''):url.pathname;
  if(path==='/api/auth/demo'&&request.method==='POST'){
   await sql`DELETE FROM trustflow_demo_audit WHERE user_id IN (SELECT id FROM trustflow_demo_users WHERE email LIKE 'guest+%@demo.invalid' AND created_at < now()-interval '14 days')`;
   await sql`DELETE FROM trustflow_demo_state WHERE user_id IN (SELECT id FROM trustflow_demo_users WHERE email LIKE 'guest+%@demo.invalid' AND created_at < now()-interval '14 days')`;
   await sql`DELETE FROM trustflow_demo_users WHERE email LIKE 'guest+%@demo.invalid' AND created_at < now()-interval '14 days'`;
   const suffix=randomBytes(12).toString('hex'),userId=makeId('GST'),name='Demo Visitor',email='guest+'+suffix+'@demo.invalid',salt=randomBytes(16).toString('hex'),passwordHash=randomBytes(64).toString('hex');
   await sql`INSERT INTO trustflow_demo_users(id,name,email,salt,password_hash) VALUES(${userId},${name},${email},${salt},${passwordHash})`;
   const user:User={id:userId,name,email,salt,password_hash:passwordHash,created_at:new Date().toISOString(),is_active:true};
   await saveState(userId,seedState(user));await addAudit(userId,'DEMO_GUEST_STARTED','Visitor');
   return json({token:await startSession(user,12*60*60*1000),user:safeUser(user)},201);
  }
  if(path==='/api/auth/signup'&&request.method==='POST'){
   const x=await readBody(request),name=String(x.name||'').trim().replace(/\s+/g,' ').slice(0,80),email=String(x.email||'').trim().toLowerCase().slice(0,254),password=String(x.password||'');
   if(name.length<2||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||password.length<8||password.length>200)return json({error:'Enter your name, a valid email, and a password of at least 8 characters.'},400);
   const salt=randomBytes(16).toString('hex'),hash=(await derive(password,salt)).toString('hex'),userId=makeId('USR');
   try{await sql`INSERT INTO trustflow_demo_users(id,name,email,salt,password_hash) VALUES(${userId},${name},${email},${salt},${hash})`}catch(error:any){if(error?.code==='23505')return json({error:'An account with this email already exists. Sign in instead.'},409);throw error}
   const user={id:userId,name,email,salt,password_hash:hash,created_at:new Date().toISOString(),is_active:true};await saveState(userId,seedState(user));await addAudit(userId,'DEMO_USER_SIGNED_UP',name);return json({token:await startSession(user),user:safeUser(user)},201);
  }
  if(path==='/api/auth/login'&&request.method==='POST'){
   const x=await readBody(request),email=String(x.email||'').trim().toLowerCase(),password=String(x.password||''),rows=await sql`SELECT id,name,email,salt,password_hash,created_at,is_active FROM trustflow_demo_users WHERE email=${email} AND is_active=true LIMIT 1`;
   const user=rows[0] as User|undefined;if(!user||password.length>200)return json({error:'Email or password is incorrect.'},401);const candidate=await derive(password,user.salt),expected=Buffer.from(user.password_hash,'hex');if(candidate.length!==expected.length||!timingSafeEqual(candidate,expected))return json({error:'Email or password is incorrect.'},401);return json({token:await startSession(user),user:safeUser(user)});
  }
  if(path.startsWith('/api/admin/')){
   if(!await adminAllowed(request))return json({error:'Backend administrator access is required.'},401);
   if(path==='/api/admin/users'&&request.method==='GET'){const users=await sql`SELECT u.id,u.name,u.email,u.created_at,u.is_active,s.updated_at FROM trustflow_demo_users u LEFT JOIN trustflow_demo_state s ON s.user_id=u.id ORDER BY u.created_at DESC`;return json({users})}
   if(path==='/api/admin/user-action'&&(request.method==='PUT'||request.method==='DELETE')){
    const x=await readBody(request),userId=String(x.userId||'');if(!userId)return json({error:'Choose a tester account.'},400);
    if(request.method==='DELETE'){await sql`DELETE FROM trustflow_demo_users WHERE id=${userId}`;await sql`DELETE FROM trustflow_demo_state WHERE user_id=${userId}`;await sql`DELETE FROM trustflow_demo_audit WHERE user_id=${userId}`;return json({deleted:true})}
    const password=String(x.password||'');if(password.length<8||password.length>200)return json({error:'Use a password between 8 and 200 characters.'},400);const salt=randomBytes(16).toString('hex'),hash=(await derive(password,salt)).toString('hex');await sql`UPDATE trustflow_demo_users SET salt=${salt},password_hash=${hash} WHERE id=${userId}`;await sql`DELETE FROM trustflow_demo_sessions WHERE user_id=${userId}`;return json({passwordReset:true});
   }
   if(path==='/api/state'&&(request.method==='GET'||request.method==='PUT')){
    const selected=request.headers.get('x-trustflow-user-id')||url.searchParams.get('userId')||'';if(!selected)return json({error:'Select a tester account in the backend console.'},400);if(request.method==='GET')return json(await loadState(selected));const state=await readBody(request) as State;if(!Array.isArray(state.accounts)||!Array.isArray(state.instruments)||!Array.isArray(state.trustedPersons))return json({error:'The demo data is incomplete.'},400);state.customer.demoOnly=true;await saveState(selected,state);return json(state);
   }
   return json({error:'Not found.'},404);
  }
  const privileged=await adminAllowed(request);
  if(privileged&&(path==='/api/state'||path==='/api/reset')){
   const selected=request.headers.get('x-trustflow-user-id')||url.searchParams.get('userId')||'';
   if(!selected)return json({error:'Select a tester account in the backend console.'},400);
   if(path==='/api/reset'&&request.method==='POST'){
    const rows=await sql`SELECT id,name,email FROM trustflow_demo_users WHERE id=${selected} LIMIT 1`;
    if(!rows[0])return json({error:'Tester account was not found.'},404);
    const state=seedState(rows[0] as Pick<User,'id'|'name'|'email'>);await saveState(selected,state);await sql`DELETE FROM trustflow_demo_audit WHERE user_id=${selected}`;await addAudit(selected,'DEMO_DATA_RESET','Backend operator');return json(state);
   }
   if(path==='/api/state'&&request.method==='GET')return json(await loadState(selected));
   if(path==='/api/state'&&request.method==='PUT'){
    const state=await readBody(request) as State;if(!Array.isArray(state.accounts)||!Array.isArray(state.instruments)||!Array.isArray(state.trustedPersons))return json({error:'The demo data is incomplete.'},400);state.customer.demoOnly=true;await saveState(selected,state);await addAudit(selected,'BACKEND_DEMO_RECORDS_UPDATED','Backend operator');return json(state);
   }
  }
  if(path==='/api/auth/me'){const user=await getUser(request);return user?json({user:safeUser(user)}):json({error:'Please sign in again.'},401)}
  if(path==='/api/auth/logout'&&request.method==='POST'){const h=request.headers.get('authorization')||'';if(h.startsWith('Bearer '))await sql`DELETE FROM trustflow_demo_sessions WHERE token_hash=${hashToken(h.slice(7))}`;return json({signedOut:true})}
  let user=await getUser(request);
  if(!user&&privileged){const selected=request.headers.get('x-trustflow-user-id')||url.searchParams.get('userId')||'';if(selected){const rows=await sql`SELECT id,name,email,salt,password_hash,created_at,is_active FROM trustflow_demo_users WHERE id=${selected} LIMIT 1`;user=(rows[0] as User|undefined)||null}}
  if(!user)return json({error:'Please sign in to your TrustFlow demo account.'},401);const userId=user.id;
  if(path==='/api/feedback'&&request.method==='POST'){
   const input=await readBody(request),rating=Number(input.rating),area=String(input.area||'stop-switch'),previewMode=input.view==='mobile'?'mobile':'web',message=String(input.message||'').replace(/[\u0000-\u001f\u007f]/g,' ').trim().slice(0,1000);
   if(!Number.isInteger(rating)||rating<1||rating>5||!['stop-switch','trusted-person-mechanism'].includes(area)||message.length<3)return json({error:'Choose a rating and area, then add feedback of at least 3 characters.'},400);
   const id=makeId('FB');await sql`INSERT INTO trustflow_demo_feedback(id,user_id,rating,area,preview_mode,message) VALUES(${id},${userId},${rating},${area},${previewMode},${message})`;return json({id,submittedAt:new Date().toISOString()},201);
  }
  if(path==='/api/demo-settings'&&request.method==='GET'){const s=await expire(userId,await loadState(userId));return json(s.demoSettings)}
  if(path==='/api/demo-session'&&request.method==='GET'){const s=await expire(userId,await loadState(userId));return json({...s.demoSession,activationState:s.tpm.activationState,coolingCompleted:s.tpm.coolingCompleted===true,activationEndsAt:s.tpm.activationEndsAt||null,coolingRemainingSeconds:s.tpm.activationState==='Cooling'?Math.max(0,Math.ceil((Number(s.tpm.activationEndsAt)-Date.now())/1000)):0,activationGuidancePending:!!s.tpm.activationGuidancePending,activationGuidanceAt:s.tpm.activationGuidanceAt||null,demoSettings:s.demoSettings})}
  if(path==='/api/customer-preview'&&request.method==='GET')return json(preview(await expire(userId,await loadState(userId))));
  if(path==='/api/demo-session'&&request.method==='PUT'){
    const x=await readBody(request),session=x.session as Record<string,any>;if(!session||!Array.isArray(session.paymentRequests)||!Array.isArray(session.trustedPersons)||!session.controls)return json({error:'The demo session data is incomplete.'},400);
    const s=await loadState(userId),was=!!s.tpm.enabled;
    const previousPeople=Array.isArray(s.demoSession.trustedPersons)?s.demoSession.trustedPersons:[];
    const incomingPeople=session.trustedPersons.map((person:any)=>({...person}));for(const person of incomingPeople){const previous=previousPeople.find((candidate:any)=>String(candidate.id)===String(person.id));person.recordId=String(previous?.recordId||person.recordId||makeId('TP'))}
    const personKey=(person:any)=>person.id!==undefined&&person.id!==null?`id:${person.id}`:`${person.role==='Primary'?'Primary':'Alternate'}:${String(person.name||'').trim()}`;
    const previousPersonKeys=new Set(previousPeople.map(personKey)),incomingPersonKeys=new Set(incomingPeople.map(personKey));
    for(const person of incomingPeople)if(!previousPersonKeys.has(personKey(person)))await addAudit(userId,'TP_INVITATION_SENT_'+(person.role==='Primary'?'PRIMARY':'ALTERNATE'),'Customer',tpAuditDetails(person));
    for(const person of previousPeople)if(!incomingPersonKeys.has(personKey(person)))await addAudit(userId,person.status==='Pending acceptance'||person.status==='Invitation pending acceptance'?'TP_INVITATION_DECLINED_OR_REMOVED':'TP_REMOVED','Customer',tpAuditDetails(person));
    for(const person of incomingPeople){const previous=previousPeople.find((candidate:any)=>personKey(candidate)===personKey(person)),wasAccepted=previous&&(previous.status==='Pending acceptance'||previous.status==='Invitation pending acceptance'),isAccepted=person.status==='Accepted'||person.status==='Registered';if(wasAccepted&&isAccepted)await addAudit(userId,'TP_INVITATION_ACCEPTED_'+(person.role==='Primary'?'PRIMARY':'ALTERNATE'),'Trusted Person',tpAuditDetails(person));else if(previous&&['name','phone','relationship','role'].some(key=>String(previous[key]||'')!==String(person[key]||'')))await addAudit(userId,'TP_DETAILS_UPDATED','Customer',tpAuditDetails(person));if(!isAccepted)continue;const previouslyAccepted=previous&&(previous.status==='Accepted'||previous.status==='Registered'),configuredEndsAt=Number(person.coolingEndsAt)||0;if(!previouslyAccepted||wasAccepted){const seconds=Math.max(0,Number(s.demoSettings.activationCoolingSeconds)||0);person.coolingEndsAt=Date.now()+seconds*1000;person.coolingCompleted=seconds===0;if(person.role==='Alternate'&&seconds>0)await addAudit(userId,'TP_COOLING_STARTED_ALTERNATE','System',tpAuditDetails(person))}else if(!person.coolingCompleted&&!configuredEndsAt){if(previous.role==='Primary'&&s.tpm.activationState==='Cooling'&&Number(s.tpm.activationEndsAt)>Date.now())person.coolingEndsAt=Number(s.tpm.activationEndsAt);else if(previous.role==='Primary'&&(s.tpm.coolingCompleted||s.tpm.enabled||s.tpm.activationState==='Active'||s.tpm.activationState==='Ready'))person.coolingCompleted=true;else if(previous.role==='Primary'){const seconds=Math.max(0,Number(s.demoSettings.activationCoolingSeconds)||0);person.coolingEndsAt=Date.now()+seconds*1000;person.coolingCompleted=seconds===0;if(seconds>0){s.tpm.enabled=false;s.tpm.coolingCompleted=false;s.tpm.activationState='Cooling';s.tpm.activationEndsAt=person.coolingEndsAt;s.demoSession.tpmEnabled=false;await addAudit(userId,'TPM_COOLING_STARTED_AFTER_PRIMARY_ACCEPTANCE','System',tpAuditDetails(person))}else{s.tpm.coolingCompleted=true;s.tpm.activationState='Ready'}}else{const seconds=Math.max(0,Number(s.demoSettings.activationCoolingSeconds)||0);person.coolingEndsAt=Date.now()+seconds*1000;person.coolingCompleted=seconds===0;if(seconds>0)await addAudit(userId,'TP_COOLING_STARTED_ALTERNATE','System',tpAuditDetails(person))}}if(Number(person.coolingEndsAt)>0&&Number(person.coolingEndsAt)<=Date.now())person.coolingCompleted=true}
    const coolingPromotion=incomingPeople.find((person:any)=>{const previous=previousPeople.find((candidate:any)=>personKey(candidate)===personKey(person));return person.role==='Primary'&&previous?.role==='Alternate'});if(coolingPromotion&&coolingPromotion.status!=='Accepted'&&coolingPromotion.status!=='Registered')return json({error:'This Alternate must accept their invitation and complete their personal cooling period before becoming Primary.'},400);if(coolingPromotion&&!coolingPromotion.coolingCompleted){const remaining=Math.max(1,Math.ceil((Number(coolingPromotion.coolingEndsAt)-Date.now())/1000));return json({error:`This Trusted Person must finish their personal cooling period before becoming Primary (${remaining} seconds remaining).`},400)}
    if(!!s.stopSwitchActive!==!!session.stopSwitchActive)await addAudit(userId,session.stopSwitchActive?'STOP_SWITCH_ACTIVATED':'STOP_SWITCH_DEACTIVATED','Customer');
    if(String(s.tpm.threshold??'')!==String(session.tpmThreshold??''))await addAudit(userId,'TPM_THRESHOLD_UPDATED','Customer',{amount:Number(session.tpmThreshold)||null});
    const previousChannels=[...(Array.isArray(s.tpm.channels)?s.tpm.channels:[])].sort().join(',');
    const nextChannels=[...(Array.isArray(session.tpmChannels)?session.tpmChannels:[])].sort().join(',');
    if(previousChannels!==nextChannels)await addAudit(userId,'TPM_APPROVAL_CHANNELS_UPDATED'+(nextChannels?'_'+nextChannels.replace(/[^A-Z0-9,]/gi,''):'_NONE'),'Customer');
    const acceptedPrimary=incomingPeople.find((p:any)=>p.role==='Primary'&&(p.status==='Accepted'||p.status==='Registered'));
    const previouslyAcceptedPrimary=acceptedPrimary&&previousPeople.some((p:any)=>p.role==='Primary'&&(p.status==='Accepted'||p.status==='Registered')&&String(p.phone||'')===String(acceptedPrimary.phone||''));
    const primaryJustAccepted=!!acceptedPrimary&&!previouslyAcceptedPrimary;
    const primaryPromoted=!!acceptedPrimary&&previousPeople.some((p:any)=>p.role==='Alternate'&&(p.status==='Accepted'||p.status==='Registered')&&String(p.phone||'')===String(acceptedPrimary.phone||''));
    if(s.tpm.enabled||s.tpm.activationState==='Active')s.tpm.coolingCompleted=true;
    s.demoSession={...s.demoSession,...session,trustedPersons:incomingPeople,demoOnly:true,updatedAt:Date.now(),updatedBy:String(x.clientId||'demo-tab')};s.stopSwitchActive=!!session.stopSwitchActive;s.controls=session.controls;
    s.tpm.enabled=!!session.tpmEnabled;s.tpm.threshold=Number(session.tpmThreshold)||0;s.tpm.channels=Array.isArray(session.tpmChannels)?session.tpmChannels:[];
    if(was!==s.tpm.enabled)await addAudit(userId,s.tpm.enabled?'TPM_ACTIVATED':'TPM_DEACTIVATED','Customer');
    if(primaryJustAccepted&&primaryPromoted&&acceptedPrimary?.coolingCompleted){s.tpm.enabled=false;s.tpm.coolingCompleted=true;s.tpm.activationState='Ready';s.demoSession.tpmEnabled=false;delete s.tpm.activationEndsAt;s.tpm.activationGuidancePending=false;await addAudit(userId,'TPM_PRIMARY_PROMOTED_AFTER_PERSONAL_COOLING','Customer',tpAuditDetails(acceptedPrimary))}
    else if(primaryJustAccepted){const seconds=Math.max(0,Number(s.demoSettings.activationCoolingSeconds)||0);s.tpm.enabled=false;s.tpm.coolingCompleted=seconds===0;s.tpm.activationState=seconds?'Cooling':'Ready';if(seconds)s.tpm.activationEndsAt=Number(acceptedPrimary.coolingEndsAt)||Date.now()+seconds*1000;else{delete s.tpm.activationEndsAt;s.tpm.activationGuidancePending=true;s.tpm.activationGuidanceAt=Date.now()}s.demoSession.tpmEnabled=false;if(seconds)await addAudit(userId,'TPM_COOLING_STARTED_AFTER_PRIMARY_ACCEPTANCE','System',tpAuditDetails(acceptedPrimary));else await addAudit(userId,'TPM_ACTIVATION_GUIDANCE_SENT','System',tpAuditDetails(acceptedPrimary))}
    else if(s.tpm.activationState!=='Cooling'&&s.tpm.activationState!=='Ready')s.tpm.activationState=s.tpm.enabled?'Active':s.tpm.coolingCompleted?'Ready':'OFF';
    s.trustedPersons=incomingPeople.map((p:any,i:number)=>({id:String(p.recordId||p.id||makeId('TP')),recordId:String(p.recordId||p.id||makeId('TP')),customerId:s.customer.id,name:String(p.name||'').slice(0,80),mobile:String(p.phone||''),email:'trusted'+(i+1)+'@example.test',relationship:String(p.relationship||'Other'),role:p.role==='Primary'?'Primary':'Alternate',status:p.status==='Registered'||p.status==='Accepted'?'Registered':'Pending acceptance',coolingEndsAt:Number(p.coolingEndsAt)||null,coolingCompleted:p.coolingCompleted===true,activationGuidancePending:p.activationGuidancePending===true,activationGuidanceAt:Number(p.activationGuidanceAt)||null,demoOnly:true}));
   if(!s.trustedPersons.some((p:any)=>p.role==='Primary'&&p.status==='Registered')){s.tpm.enabled=false;s.tpm.coolingCompleted=false;s.tpm.activationState='OFF';delete s.tpm.activationEndsAt;s.tpm.activationGuidancePending=false;s.demoSession.tpmEnabled=false}
   if(was&&!s.tpm.enabled)for(const r of s.approvalRequests.filter((p:any)=>p.status==='Pending approval')){r.status='Cancelled';const t=s.transactions.find((q:any)=>q.id===r.transactionId);if(t){t.status='Cancelled';applyDemoBalanceEffect(s,t,'release')}await addAudit(userId,'TP_APPROVAL_CANCELLED_TPM_DISABLED','Customer',{requestId:r.id,transactionId:r.transactionId,paymentType:t?.paymentType,amount:t?.amount})}
   await saveState(userId,s);return json({...s.demoSession,activationState:s.tpm.activationState,coolingCompleted:s.tpm.coolingCompleted===true,activationEndsAt:s.tpm.activationEndsAt||null,activationGuidancePending:!!s.tpm.activationGuidancePending,activationGuidanceAt:s.tpm.activationGuidanceAt||null,demoSettings:s.demoSettings});
  }
  if(path==='/api/tpm/activation'&&request.method==='POST'){
    const s=await expire(userId,await loadState(userId));if(!(Number(s.tpm.threshold)>0)||!s.tpm.channels.length||!s.trustedPersons.some((p:any)=>p.role==='Primary'&&p.status==='Registered'))return json({error:'Add a registered Primary, threshold, and at least one channel before activation.'},400);
    if(s.tpm.activationState==='Cooling'&&!s.tpm.coolingCompleted){const remaining=Math.max(1,Math.ceil((Number(s.tpm.activationEndsAt)-Date.now())/1000));return json({activationBlocked:true,coolingRemainingSeconds:remaining,tpm:{enabled:false,activationState:'Cooling'},demoSettings:s.demoSettings})}
    if(s.tpm.coolingCompleted||s.tpm.activationState==='Active'||s.tpm.enabled){s.tpm.coolingCompleted=true;s.tpm.enabled=true;s.tpm.activationState='Active';delete s.tpm.activationEndsAt;s.demoSession.tpmEnabled=true;s.demoSession.updatedAt=Date.now();s.demoSession.updatedBy='customer-preview';await saveState(userId,s);await addAudit(userId,'TPM_ACTIVATED','Customer');return json(s)}
    s.tpm.enabled=false;s.tpm.activationState='OFF';s.demoSession.tpmEnabled=false;s.demoSession.updatedAt=Date.now();s.demoSession.updatedBy='customer-preview';await saveState(userId,s);return json(s);
  }
  if(path==='/api/tpm/guidance-notice/read'&&request.method==='POST'){const s=await loadState(userId);s.tpm.activationGuidancePending=false;await saveState(userId,s);await addAudit(userId,'TPM_ACTIVATION_GUIDANCE_VIEWED','Trusted Person');return json({read:true})}
  if(path==='/api/transactions'&&request.method==='POST'){
   const x=await readBody(request),s=await expire(userId,await loadState(userId)),amount=Number(x.amount||0),paymentType=String(x.paymentType||'UPI'),incoming=paymentType.startsWith('Incoming '),rail=incoming?paymentType.slice('Incoming '.length):paymentType,isSetup=['New payment mandate','New UPI registration'].includes(paymentType),transactionId=makeId('TF');
   if((!isSetup&&(!Number.isFinite(amount)||amount<=0))||amount>100000000)return json({error:'Enter a valid positive amount for this fictional demo scenario.'},400);
   const account=s.accounts[0],method=s.instruments.find((i:any)=>i.type===rail&&i.accountId===account?.id),direction=incoming?'credit':'debit';let status='Approved',reason=incoming?'Fictional incoming credit recorded in the demo ledger.':'Saved demo controls permit this simulated transaction.';
   if(!incoming&&s.stopSwitchActive){status='Blocked';reason=isSetup?'Stop Switch blocks creating new payment instructions or registering this account in a new UPI app.':'Stop Switch is active.'}
   else if(!incoming&&!isSetup&&s.controls[rail]===false){status='Blocked';reason=rail+' is switched off.'}
   else if(!incoming&&!isSetup&&(rail==='Debit card'||rail==='Credit card')){
    const cardKey=rail==='Debit card'?'debit':'credit',usage=String(x.cardUsage||'POS'),region=String(x.cardRegion||'Domestic'),cardSettings=s.demoSession.cardSettings?.[cardKey]||{};
    if(!cardSettings[usage]){status='Blocked';reason=cardKey+' card '+usage+' control is switched off.'}else if(!cardSettings[region]){status='Blocked';reason=cardKey+' card '+region.toLowerCase()+' usage is switched off.'}
   }
   const balance=s.balances.find((b:any)=>b.kind===(rail==='Credit card'?'credit-card':'deposit')&&(!b.instrumentId||b.instrumentId===method?.id));
   if(status==='Approved'&&!incoming&&!isSetup&&balance&&Number(balance.availableBalance)<amount){status='Blocked';reason=rail==='Credit card'?'Amount exceeds the available demo credit.':'Insufficient available demo balance.'}
   const creditBalance=s.balances.find((b:any)=>b.kind==='credit-card');
   if(status==='Approved'&&paymentType==='Credit-card repayment'&&amount>Number(creditBalance?.ledgerBalance||0)){status='Blocked';reason='Repayment exceeds the current credit-card outstanding.'}
   if(status==='Approved'&&!incoming&&!isSetup&&s.tpm.enabled&&s.tpm.channels.includes(rail)&&amount>Number(s.tpm.threshold)){if(!s.trustedPersons.some((p:any)=>p.role==='Primary'&&p.status==='Registered')){status='Blocked';reason='No registered Primary Trusted Person is available.'}else status='Pending approval'}
   const transaction:any={id:transactionId,occurredAt:new Date().toISOString(),customerId:s.customer.id,accountId:account?.id,accountNumber:account?.accountNumber,paymentMethodId:method?.id,instrumentId:method?.id,paymentType,direction,amount,currency:'INR',beneficiary:String(x.beneficiary||(incoming?'Sending account':'Beneficiary')).slice(0,100),details:String(x.details||'').slice(0,120),reference:String(x.reference||'').slice(0,60),cardUsage:String(x.cardUsage||''),cardRegion:String(x.cardRegion||''),result:status,status,reason,simulated:true,demoOnly:true};s.transactions.unshift(transaction);
   let approvalRequestId='';if(status==='Pending approval'){const tp=s.trustedPersons.find((p:any)=>p.role==='Primary'&&p.status==='Registered');approvalRequestId=makeId('REQ');s.approvalRequests.unshift({id:approvalRequestId,transactionId,trustedPersonId:tp.id,createdAt:Date.now(),expiresAt:Date.now()+Number(s.demoSettings.approvalWindowSeconds||60)*1000,status:'Pending approval'});applyDemoBalanceEffect(s,transaction,'hold')}
   else if(status==='Approved'&&amount>0&&!isSetup)applyDemoBalanceEffect(s,transaction,'settle');
   await saveState(userId,s);await addAudit(userId,status==='Pending approval'?'TRANSACTION_HELD_FOR_TP':incoming&&status==='Approved'?'INCOMING_CREDIT_POSTED':isSetup?'PAYMENT_SETUP_'+status.toUpperCase():'TRANSACTION_'+status.toUpperCase(),'System',{paymentType,amount,transactionId,accountId:account?.id,accountNumber:account?.accountNumber});if(status==='Pending approval')await addAudit(userId,'TP_PAYMENT_NOTIFICATION_SENT','System',{paymentType,amount,transactionId,requestId:approvalRequestId});return json({transaction,state:preview(s)},201);
  }
  const approval=path.match(/^\/api\/approvals\/([^/]+)$/);if(approval&&request.method==='POST'){
   const s=await expire(userId,await loadState(userId)),x=await readBody(request),requestId=decodeURIComponent(approval[1]),r=s.approvalRequests.find((p:any)=>p.id===requestId);if(!r||r.status!=='Pending approval')return json({error:'This request is no longer pending.'},409);const decision=x.decision==='Approved'?'Approved':'Rejected';r.status=decision;const t=s.transactions.find((p:any)=>p.id===r.transactionId);if(t){t.status=decision==='Approved'&&s.stopSwitchActive?'Blocked':decision;t.result=t.status;if(t.status==='Approved')applyDemoBalanceEffect(s,t,'settle');else applyDemoBalanceEffect(s,t,'release')}await saveState(userId,s);await addAudit(userId,'TP_'+decision.toUpperCase(),'Trusted Person',{paymentType:t?.paymentType,amount:t?.amount,requestId,transactionId:r.transactionId});return json({request:r,transaction:t,state:preview(s)});
  }
  if(path==='/api/audit'&&request.method==='GET'){const rows=await sql`SELECT id,occurred_at AS "occurredAt",actor,event,payment_type AS "paymentType",amount,transaction_id AS "transactionId",request_id AS "requestId",trusted_person_id AS "trustedPersonId",trusted_person_name AS "trustedPersonName",trusted_person_role AS "trustedPersonRole" FROM trustflow_demo_audit WHERE user_id=${userId} ORDER BY occurred_at DESC LIMIT 500`;return json(rows)}
  if(path==='/api/audit.csv'&&request.method==='GET'){
   const rows=await sql`SELECT id,occurred_at,actor,event,payment_type,amount,transaction_id,request_id,trusted_person_id,trusted_person_name,trusted_person_role FROM trustflow_demo_audit WHERE user_id=${userId} ORDER BY occurred_at DESC LIMIT 500`;
   const quote=(value:unknown)=>'"'+String(value??'').replaceAll('"','""')+'"';
   const csv=['id,occurredAt,actor,event,paymentType,amount,transactionId,requestId,trustedPersonId,trustedPersonName,trustedPersonRole',...rows.map((row:any)=>[row.id,row.occurred_at,row.actor,row.event,row.payment_type,row.amount,row.transaction_id,row.request_id,row.trusted_person_id,row.trusted_person_name,row.trusted_person_role].map(quote).join(','))].join('\r\n');
   return new Response(csv,{headers:{'content-type':'text/csv; charset=utf-8','content-disposition':'attachment; filename="trustflow-demo-audit.csv"','cache-control':'no-store'} });
  }
  return json({error:'Not found.'},404);
 }catch(error){console.error('[TrustFlow API]',error);return json({error:error instanceof Error?error.message:'Request failed.'},500)}
}

