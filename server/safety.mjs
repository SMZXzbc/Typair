import { randomUUID } from 'node:crypto';

export const SAFETY_RETENTION_DAYS = 180;
export const REPORT_CATEGORIES = Object.freeze([
  {id:'harassment',label:'骚扰或威胁'}, {id:'fraud',label:'欺诈'},
  {id:'illegal',label:'违法违规'}, {id:'privacy',label:'隐私或侵权'}, {id:'other',label:'其他'}
]);
const STATES = ['active','restricted','suspended'];
const REPORT_STATES = ['pending','reviewing','resolved','dismissed'];

// The operator CLI uses the same database rules, never an unauthenticated HTTP endpoint.
export function safetyStore(db, {now=Date.now}={}) {
  db.exec(`CREATE TABLE IF NOT EXISTS safety_blocks (
    owner_id TEXT NOT NULL REFERENCES users(id), target_id TEXT NOT NULL REFERENCES users(id),
    created_at TEXT NOT NULL, PRIMARY KEY(owner_id,target_id), CHECK(owner_id<>target_id));
    CREATE TABLE IF NOT EXISTS safety_accounts (
    user_id TEXT PRIMARY KEY REFERENCES users(id), state TEXT NOT NULL CHECK(state IN ('active','restricted','suspended')),
    reason TEXT NOT NULL, updated_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS safety_reports (
    id TEXT PRIMARY KEY, reporter_id TEXT NOT NULL REFERENCES users(id), target_id TEXT NOT NULL REFERENCES users(id),
    category TEXT NOT NULL, description TEXT NOT NULL, conversation_id TEXT, message_id TEXT,
    evidence_json TEXT NOT NULL, status TEXT NOT NULL, resolution TEXT NOT NULL,
    created_at TEXT NOT NULL, updated_at TEXT NOT NULL, expires_at INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS safety_reports_owner ON safety_reports(reporter_id,created_at);
    CREATE TABLE IF NOT EXISTS safety_appeals (
    id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id), description TEXT NOT NULL,
    status TEXT NOT NULL, resolution TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, expires_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS safety_audit (
    id TEXT PRIMARY KEY, actor TEXT NOT NULL, action TEXT NOT NULL, subject_id TEXT NOT NULL,
    detail TEXT NOT NULL, created_at TEXT NOT NULL, expires_at INTEGER NOT NULL);`);
  const query=(sql,...args)=>db.prepare(sql).get(...args);
  const all=(sql,...args)=>db.prepare(sql).all(...args);
  const run=(sql,...args)=>db.prepare(sql).run(...args);
  const timestamp=()=>new Date(now()).toISOString();
  const expires=()=>now()+SAFETY_RETENTION_DAYS*86400_000;
  function transaction(fn){ db.exec('BEGIN IMMEDIATE');try {const value=fn();db.exec('COMMIT');return value;}catch(error){db.exec('ROLLBACK');throw error;} }
  function audit(actor,action,subject,detail='') {
    run('INSERT INTO safety_audit VALUES(?,?,?,?,?,?,?)',randomUUID(),actor,action,subject,detail,timestamp(),expires());
  }
  const account=id=>{const row=query('SELECT state,reason,updated_at FROM safety_accounts WHERE user_id=?',id);return {state:row?.state??'active',reason:row?.reason??''};};
  const blocked=(a,b)=>!!query('SELECT 1 FROM safety_blocks WHERE (owner_id=? AND target_id=?) OR (owner_id=? AND target_id=?)',a,b,b,a);
  const active=id=>account(id).state==='active';
  const allowed=(a,b)=>active(a)&&active(b)&&!blocked(a,b);
  function setAccount(userId,state,reason,actor){
    if(!STATES.includes(state)||typeof reason!=='string'||!reason.trim()||reason.length>1000)throw new Error('STATE_OR_REASON_INVALID');
    if(typeof actor!=='string'||!actor.trim()||actor.length>100)throw new Error('OPERATOR_REQUIRED');
    if(!query('SELECT 1 FROM users WHERE id=?',userId))throw new Error('USER_NOT_FOUND');
    transaction(()=>{run('INSERT INTO safety_accounts VALUES(?,?,?,?) ON CONFLICT(user_id) DO UPDATE SET state=excluded.state,reason=excluded.reason,updated_at=excluded.updated_at',userId,state,reason.trim(),timestamp());audit(actor,'account.'+state,userId,reason.trim());
      if(state!=='active') {
        run("UPDATE friend_requests SET status='rejected' WHERE status='pending' AND (from_id=? OR to_id=?)",userId,userId);
        run("UPDATE same_page_invites SET status='expired' WHERE status='pending' AND (sender_id=? OR recipient_id=?)",userId,userId);
        run('DELETE FROM push_outbox WHERE message_id IN (SELECT id FROM messages WHERE sender_id=?) OR device_id IN (SELECT device_id FROM push_devices WHERE user_id=?)',userId,userId);
      }
    });
    return account(userId);
  }
  function resolve(kind,id,status,resolution,actor){
    const table=kind==='report'?'safety_reports':kind==='appeal'?'safety_appeals':null;
    if(!table||!REPORT_STATES.includes(status)||!actor?.trim()||actor.length>100||typeof resolution!=='string'||!resolution.trim()||resolution.length>2000)throw new Error('RESOLUTION_INVALID');
    transaction(()=>{
      if(!query(`SELECT 1 FROM ${table} WHERE id=? AND expires_at>?`,id,now()))throw new Error('CASE_NOT_FOUND');
      run(`UPDATE ${table} SET status=?,resolution=?,updated_at=? WHERE id=?`,status,resolution.trim(),timestamp(),id);
      audit(actor,kind+'.'+status,id,resolution.trim());
    });
  }
  function sweep(){ for(const table of ['safety_reports','safety_appeals','safety_audit'])run(`DELETE FROM ${table} WHERE expires_at<=?`,now()); }
  return {query,all,run,transaction,now,timestamp,expires,audit,account,active,blocked,allowed,setAccount,resolve,sweep};
}

export function createSafety(ctx,options={}) {
  const {db,fail,readBody,ok,getUser,requireConversation,listState,onChange}=ctx;
  const store=safetyStore(db,{now:options.safetyNow??Date.now});
  const {query,all,run,transaction,timestamp,expires,audit,account,active,blocked,allowed}=store;
  store.sweep();
  function text(value,label,max=2000){if(typeof value!=='string'||!value.trim()||value.length>max)fail(400,'VALIDATION',`${label}不能为空，最多${max}字`);return value.trim();}
  function requireActive(id){if(!active(id))fail(403,'ACCOUNT_RESTRICTED','账号通信功能已受限，请在安全与帮助中查看原因或申诉');}
  function requirePair(a,b){requireActive(a);if(!allowed(a,b))fail(403,'COMMUNICATION_BLOCKED','当前无法与此用户交流');}
  function requireRequest(request,userId){
    const path=new URL(request.url,'http://local').pathname;
    if(!active(userId)) {
      const accessible=path.startsWith('/api/safety/')||path.startsWith('/api/account/')||path==='/api/auth/logout'||
        request.method==='GET'&&(['/api/me','/api/bootstrap','/api/chat/preferences'].includes(path)||/^\/api\/conversations\/[^/]+(?:\/messages)?$/.test(path)||/^\/api\/chat\/media\/[^/]+$/.test(path));
      if(!accessible)requireActive(userId);
    }
    // Repeat in authenticate after every async body read / media transform.
    const match=/^\/api\/conversations\/([^/]+)\/(messages|draft|media|expressions|codewords|live-reaction|paper-knock|same-page-invites)(?:\/|$)/.exec(path);
    const interaction=/^\/api\/conversations\/([^/]+)\/messages\/[^/]+\//.exec(path);
    const id=match?.[1]??interaction?.[1];
    if(request.method!=='GET'&&id)ctx.requireCommunication(id,userId);
  }
  const publicReport=row=>({id:row.id,targetUserId:row.target_id,category:row.category,description:row.description,status:row.status,resolution:row.resolution,createdAt:row.created_at,updatedAt:row.updated_at});
  const publicAppeal=row=>({id:row.id,description:row.description,status:row.status,resolution:row.resolution,createdAt:row.created_at,updatedAt:row.updated_at});
  function cap(table,column,userId,max){if(query(`SELECT COUNT(*) AS n FROM ${table} WHERE ${column}=? AND created_at>?`,userId,new Date(store.now()-86400_000).toISOString()).n>=max)fail(429,'SAFETY_RATE_LIMIT','今日提交较多，请稍后再试');}
  async function route(request,response,url,auth){
    const path=url.pathname,method=request.method,userId=auth.userId;
    if(!path.startsWith('/api/safety/'))return false;
    if(path==='/api/safety/status'&&method==='GET'){ok(response,{account:account(userId),reportCategories:REPORT_CATEGORIES,retentionDays:SAFETY_RETENTION_DAYS});return true;}
    if(path==='/api/safety/blocks'&&method==='GET'){
      ok(response,{blocks:all('SELECT target_id,created_at FROM safety_blocks WHERE owner_id=? ORDER BY created_at DESC',userId).map(row=>{const value=getUser(row.target_id,userId);return {user:{id:value.id,username:value.username,nickname:value.nickname,avatar:value.avatar},createdAt:row.created_at};})});return true;
    }
    if(path==='/api/safety/blocks'&&method==='POST'){
      const body=await readBody(request),target=text(body.userId,'用户标识',128);
      if(typeof body.blocked!=='boolean'||target===userId)fail(400,'VALIDATION','请选择其他用户及有效的拉黑状态');
      cap('safety_audit','actor','user:'+userId,200);
      if(!query('SELECT 1 FROM users WHERE id=?',target))fail(404,'USER_NOT_FOUND','用户不存在');
      if(body.blocked && query('SELECT COUNT(*) n FROM safety_blocks WHERE owner_id=?',userId).n>=500&&!query('SELECT 1 FROM safety_blocks WHERE owner_id=? AND target_id=?',userId,target))fail(429,'BLOCK_LIMIT','拉黑列表已达上限');
      transaction(()=>{
        if(body.blocked){run('INSERT OR IGNORE INTO safety_blocks VALUES(?,?,?)',userId,target,timestamp());
          run("UPDATE friend_requests SET status='rejected' WHERE status='pending' AND ((from_id=? AND to_id=?) OR (from_id=? AND to_id=?))",userId,target,target,userId);
          run("UPDATE same_page_invites SET status='expired' WHERE status IN ('pending','accepted','ignored') AND ((sender_id=? AND recipient_id=?) OR (sender_id=? AND recipient_id=?))",userId,target,target,userId);
        }else run('DELETE FROM safety_blocks WHERE owner_id=? AND target_id=?',userId,target);
        audit('user:'+userId,body.blocked?'block.create':'block.remove',target);
      });
      onChange?.({userId,targetUserId:target});ok(response,{ok:true,blocked:body.blocked});return true;
    }
    if(path==='/api/safety/reports'&&method==='GET'){
      ok(response,{reports:all('SELECT * FROM safety_reports WHERE reporter_id=? AND expires_at>? ORDER BY created_at DESC LIMIT 100',userId,store.now()).map(publicReport)});return true;
    }
    if(path==='/api/safety/reports'&&method==='POST'){
      const body=await readBody(request),target=text(body.targetUserId,'被举报用户',128),description=text(body.description,'问题说明');
      if(target===userId||!REPORT_CATEGORIES.some(item=>item.id===body.category))fail(400,'VALIDATION','举报对象或原因无效');
      if(!query('SELECT 1 FROM users WHERE id=?',target))fail(404,'USER_NOT_FOUND','用户不存在');
      cap('safety_reports','reporter_id',userId,20);
      let conversationId=null,messageId=null,evidence={};
      if(body.conversationId!==undefined){conversationId=text(body.conversationId,'会话标识',128);requireConversation(conversationId,userId);
        if(!ctx.memberIds(conversationId).includes(target))fail(404,'NOT_FOUND','举报对象不属于此会话');
      }
      if(body.messageId!==undefined){
        if(!conversationId||conversationId.startsWith('room-'))fail(400,'EVIDENCE_INVALID','临时房间只接受你主动填写的问题说明，不保存房间或草稿内容');
        if(body.evidenceConsent!==true)fail(400,'EVIDENCE_CONSENT_REQUIRED','提交消息证据前需主动同意向运营者提供该条消息');
        messageId=text(body.messageId,'消息标识',128);
        const message=query('SELECT * FROM messages WHERE id=? AND conversation_id=? AND sender_id=?',messageId,conversationId,target);
        if(!message||!listState.visible(message,userId))fail(404,'NOT_FOUND','这条消息不存在或你无权提供');
        // Only one authorized, visible formal text. No attachment, location, draft or room copy.
        evidence={text:message.text.slice(0,1000),createdAt:message.created_at};
      }
      const id=randomUUID(),time=timestamp();
      transaction(()=>{run('INSERT INTO safety_reports VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)',id,userId,target,body.category,description,conversationId?.startsWith('room-')?null:conversationId,messageId,JSON.stringify(evidence),'pending','',time,time,expires());audit('user:'+userId,'report.create',id);});
      ok(response,{report:publicReport(query('SELECT * FROM safety_reports WHERE id=?',id))},201);return true;
    }
    if(path==='/api/safety/appeals'&&method==='GET'){ok(response,{appeals:all('SELECT * FROM safety_appeals WHERE user_id=? AND expires_at>? ORDER BY created_at DESC LIMIT 100',userId,store.now()).map(publicAppeal)});return true;}
    if(path==='/api/safety/appeals'&&method==='POST'){
      const body=await readBody(request),description=text(body.description,'申诉说明');cap('safety_appeals','user_id',userId,5);
      const id=randomUUID(),time=timestamp();transaction(()=>{run('INSERT INTO safety_appeals VALUES(?,?,?,?,?,?,?,?)',id,userId,description,'pending','',time,time,expires());audit('user:'+userId,'appeal.create',id);});
      ok(response,{appeal:publicAppeal(query('SELECT * FROM safety_appeals WHERE id=?',id))},201);return true;
    }
    fail(404,'NOT_FOUND','安全中心接口不存在');
  }
  function remove(userId){run('DELETE FROM safety_blocks WHERE owner_id=? OR target_id=?',userId,userId);run('DELETE FROM safety_accounts WHERE user_id=?',userId);}
  return {...store,requireActive,requirePair,requireRequest,route,remove,
    setAccount(...args){const result=store.setAccount(...args);onChange?.({userId:args[0]});return result;}};
}
