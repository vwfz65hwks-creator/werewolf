/* 狼人殺（標準版）遊戲規則核心 — 伺服器與瀏覽器共用 */
(function(root){
'use strict';
const VERSION='w4';
const RN={wolf:'狼人',villager:'平民',seer:'預言家',witch:'女巫',hunter:'獵人',guard:'守衛'};
const RDESC={
  wolf:'狼人陣營。每晚和同伴（用語音）討論，一起選一個人殺掉，也可以選擇不殺。白天可以按「自爆」：你立刻出局、沒有遺言，白天直接結束、進入夜晚。目標：讓平民全部出局，或讓神職（預言家、女巫、獵人、守衛）全部出局。',
  villager:'好人陣營。沒有特殊能力，靠聽發言、投票放逐可疑的人。目標：把所有狼人投出局。',
  seer:'好人陣營（神職）。每晚可以查驗一名玩家，你會得知他是「好人」或「狼人」（只告訴你陣營，不告訴你職業）。查驗結果只有你看得到，會記錄在畫面上。',
  witch:'好人陣營（神職）。你有一瓶解藥和一瓶毒藥，各只能用一次，同一晚只能用一瓶。輪到你時會被告知昨晚狼人選的目標（不會告訴你他有沒有被守衛守護）：解藥可以救他（只有第一晚能救自己）；毒藥可以毒死任何一個還活著的人（不能毒自己）。',
  hunter:'好人陣營（神職）。你出局時（被狼人殺死，或被投票放逐）可以開槍帶走一個人。如果你是被女巫毒死，就不能開槍。',
  guard:'好人陣營（神職）。每晚守護一個人，那個人當晚不會被狼人殺死（可以守自己）。不能連續兩晚守護同一個人（某晚選擇不守護，隔天就可以守護任何人），也擋不住毒藥。注意：如果你守護的人同一晚也被女巫用解藥救，他反而會死（同守同救）。'
};
const D={guard:20000,wolf:40000,witch:25000,seer:20000,idle:5000,signup:15000,cand:45000,svote:20000,speak:60000,vote:25000,pk:30000,last:45000,hunter:20000,badge:15000,bot:1200};
const STEPS=['guard','wolf','witch','seer'];
const STEPROLE={guard:'guard',wolf:'wolf',witch:'witch',seer:'seer'};
const shuf=a=>{for(let i=a.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[a[i],a[j]]=[a[j],a[i]]}return a};
const P=(st,id)=>st.players.find(p=>p.id===id);
const alive=st=>st.players.filter(p=>p.alive);
const nm=(st,id)=>{const i=st.players.findIndex(p=>p.id===id);return i<0?'?':(i+1)+'號 '+st.players[i].name};
const L=(st,t)=>{st.log.push({r:st.round,t});if(st.log.length>100)st.log.shift()};

function composition(n){
  const W={6:2,7:2,8:3,9:3,10:3,11:4,12:4}[n];
  const gods=['seer','witch'];if(n>=7)gods.push('hunter');if(n>=12)gods.push('guard');
  return [...Array(W).fill('wolf'),...gods,...Array(n-W-gods.length).fill('villager')];
}
function start(st,now){
  const rs=shuf(composition(st.players.length));
  st.players.forEach((p,i)=>{p.role=rs[i];p.alive=true;p.ran=false});
  Object.assign(st,{status:'play',round:0,sheriff:null,potions:{heal:true,poison:true},lastGuard:null,seerLog:[],log:[],queue:[],
    winner:'',election:st.players.length>=9,electionDone:false,after:null,dawnDead:[],pkDone:false,cur:null,botAt:{}});
  L(st,'遊戲開始！'+(st.election?'':'（人數少於 9 人，不選警長）'));
  startNight(st,now);
}
function startNight(st,now){
  st.round++;st.phase='night';st.cur=null;st.speakers=[];st.queue=[];st.pool=null;
  st.night={guard:null,votes:{},kill:null,save:false,poison:null};
  L(st,'第 '+st.round+' 夜，天黑請閉眼');
  beginStep(st,'guard',now);
}
function hasRole(st,r){return st.players.some(p=>p.role===r)}
function beginStep(st,step,now){
  if(!hasRole(st,STEPROLE[step]))return nextStep(st,step,now);
  st.step=step;
  st.pending=st.players.filter(p=>p.alive&&p.role===STEPROLE[step]).map(p=>p.id);
  st.deadline=now+(st.pending.length?D[step]:D.idle);
}
function nextStep(st,step,now){const i=STEPS.indexOf(step);if(i+1<STEPS.length)beginStep(st,STEPS[i+1],now);else dawn(st,now)}
function finishStep(st,now){
  const s=st.step,n=st.night;
  if(s==='wolf'){
    const c={};Object.values(n.votes).forEach(t=>{if(t)c[t]=(c[t]||0)+1});
    const m=Math.max(0,...Object.values(c)),top=Object.keys(c).filter(k=>c[k]===m);
    n.kill=m>0?top[Math.floor(Math.random()*top.length)]:null;
  }
  nextStep(st,s,now);
}
function stepDone(st,id,now){st.pending=st.pending.filter(x=>x!==id);if(!st.pending.length)finishStep(st,now)}

function die(st,id){const p=P(st,id);if(!p||!p.alive)return false;p.alive=false;return true}
function checkWin(st){
  if(st.winner)return true;
  const al=alive(st),w=al.filter(p=>p.role==='wolf').length,v=al.filter(p=>p.role==='villager').length,g=al.length-w-v;
  let win='';
  if(w===0)win='好人陣營';else if(v===0||g===0)win='狼人陣營';
  if(win){st.winner=win;st.status='over';st.phase='over';st.deadline=0;st.cur=null;L(st,'遊戲結束：'+win+'獲勝！（'+(win==='好人陣營'?'狼人全部出局':v===0?'平民全部出局':'神職全部出局')+'）')}
  return !!win;
}
function dawn(st,now){
  const n=st.night,deaths=[];
  const t=n.kill?P(st,n.kill):null;
  if(t&&t.alive){const prot=n.guard===t.id,sav=n.save;if((prot&&sav)||(!prot&&!sav))deaths.push({id:t.id,cause:'wolf'})}
  if(n.poison){const q=P(st,n.poison);if(q&&q.alive){const e=deaths.find(d=>d.id===q.id);if(e)e.cause='poison';else deaths.push({id:q.id,cause:'poison'})}}
  st.lastGuard=n.guard;
  deaths.sort((a,b)=>st.players.findIndex(p=>p.id===a.id)-st.players.findIndex(p=>p.id===b.id));
  st.dawnDead=deaths.map(d=>d.id);
  L(st,deaths.length?'天亮了，昨夜死亡的是：'+deaths.map(d=>nm(st,d.id)).join('、'):'天亮了，昨夜是平安夜');
  deaths.forEach(d=>die(st,d.id));
  const q=[];
  if(st.round===1)deaths.forEach(d=>q.push({k:'last',id:d.id}));
  deaths.forEach(d=>{if(P(st,d.id).role==='hunter'&&d.cause!=='poison')q.push({k:'hunter',id:d.id})});
  deaths.forEach(d=>{if(st.sheriff===d.id)q.push({k:'badge',id:d.id})});
  st.queue=q;st.after='day';
  if(checkWin(st))return;
  runQueue(st,now);
}
function runQueue(st,now){
  while(st.queue.length){
    const t=st.queue.shift();
    if(t.k==='last'){st.phase='last';st.cur=t.id;st.deadline=now+D.last;return}
    if(t.k==='hunter'&&alive(st).length){st.phase='hunter';st.cur=t.id;st.deadline=now+D.hunter;return}
    if(t.k==='badge'&&alive(st).length){st.phase='badge';st.cur=t.id;st.deadline=now+D.badge;return}
  }
  st.cur=null;
  if(st.winner)return;
  if(st.after==='night')startNight(st,now);else dayStart(st,now);
}
function dayStart(st,now){
  st.pkDone=false;st.vh=[];
  if(st.election&&!st.electionDone&&st.round===1)startSignup(st,now);else startSpeak(st,now);
}
function startSignup(st,now){
  st.phase='signup';st.signed={};alive(st).forEach(p=>{p.ran=false});st.cands=[];st.deadline=now+D.signup;
  L(st,'警長競選開始：想當警長的玩家請按「上警」');
}
function finishSignup(st,now){
  const c=alive(st).filter(p=>p.ran);st.electionDone=true;st.cands=c.map(p=>p.id);
  if(c.length===0){L(st,'沒有人上警，本局沒有警長');return startSpeak(st,now)}
  if(c.length===1){setSheriff(st,c[0].id);return startSpeak(st,now)}
  if(c.length===alive(st).length){L(st,'所有人都上警，警長競選取消');return startSpeak(st,now)}
  L(st,'上警的玩家：'+c.map(p=>nm(st,p.id)).join('、'));
  st.phase='candSpeech';st.speakers=st.cands.slice();st.si=-1;nextSpeaker(st,now);
}
function setSheriff(st,id){st.sheriff=id;L(st,nm(st,id)+' 當選警長（投票權重 1.5 票）')}
function startSpeak(st,now){
  st.phase='speak';st.pkDone=false;st.pool=null;
  const n=st.players.length;
  const rot=s=>{const o=[];for(let k=0;k<n;k++){const p=st.players[((s%n)+n+k)%n];if(p.alive)o.push(p.id)}return o};
  const sh=st.sheriff&&P(st,st.sheriff);
  let order;
  if(sh&&sh.alive)order=rot(st.players.indexOf(sh)+1);
  else{const d=st.dawnDead&&st.dawnDead.length?st.players.findIndex(p=>p.id===st.dawnDead[0]):-1;order=rot(d+1)}
  st.speakers=order;st.si=-1;L(st,'白天發言開始'+(sh&&sh.alive?'（警長最後發言）':''));
  nextSpeaker(st,now);
}
function nextSpeaker(st,now){
  for(;;){
    st.si++;
    if(st.si>=st.speakers.length)return endSpeeches(st,now);
    const p=P(st,st.speakers[st.si]);
    if(p&&p.alive){st.cur=p.id;st.deadline=now+(st.phase==='candSpeech'?D.cand:st.phase==='pk'?D.pk:D.speak);return}
  }
}
function endSpeeches(st,now){
  st.cur=null;
  if(st.phase==='candSpeech')return startSheriffVote(st,now,st.cands,false);
  if(st.phase==='speak')return startVote(st,now,null);
  if(st.phase==='pk')return startVote(st,now,st.tied);
}
function voters(st){
  if(st.phase==='svote')return alive(st).filter(p=>!st.cands.includes(p.id));
  if(st.phase==='vote')return alive(st).filter(p=>!(st.pool&&st.pool.includes(p.id)));
  return [];
}
function startSheriffVote(st,now,pool,second){
  st.phase='svote';st.pool=pool;st.votes={};st.second=!!second;st.cur=null;st.deadline=now+D.svote;
  if(!voters(st).length){L(st,'沒有人可以投票，本局沒有警長');return startSpeak(st,now)}
  L(st,'警長投票開始（候選人：'+pool.map(i=>nm(st,i)).join('、')+'）');
}
function tally(st,weighted){
  const c={};
  for(const [v,t] of Object.entries(st.votes)){if(!t)continue;const w=(weighted&&st.sheriff===v)?1.5:1;c[t]=(c[t]||0)+w}
  const max=Math.max(0,...Object.values(c));
  return {c,max,top:Object.keys(c).filter(k=>c[k]===max)};
}
function recVote(st,kind,T,outcome){
  const list=voters(st).map(p=>p.id);
  const votes=Object.entries(st.votes).map(([from,to])=>({from,to:to||null,w:(kind==='exile'&&st.sheriff===from)?1.5:1}));
  const idle=list.filter(id=>st.votes[id]===undefined);
  const tally=Object.entries(T.c).map(([id,n])=>({id,n})).sort((a,b)=>b.n-a.n);
  (st.vh=st.vh||[]).push({round:st.round,kind,pk:kind==='exile'&&!!st.pool,second:kind==='sheriff'&&!!st.second,votes,idle,tally,outcome});
  if(st.vh.length>4)st.vh.shift();
}
function logVotes(st){
  const e=Object.entries(st.votes);
  L(st,'投票結果：'+(e.length?e.map(([v,t])=>nm(st,v)+(t?' → '+nm(st,t):' 棄票')).join('；'):'沒有人投票'));
}
function finishSheriffVote(st,now){
  logVotes(st);const T=tally(st,false),{top,max}=T;
  if(max===0){recVote(st,'sheriff',T,{type:'none'});L(st,'沒有人投票，本局沒有警長');return startSpeak(st,now)}
  if(top.length===1){recVote(st,'sheriff',T,{type:'sheriff',ids:[top[0]]});setSheriff(st,top[0]);return startSpeak(st,now)}
  if(!st.second){recVote(st,'sheriff',T,{type:'tie',ids:top});L(st,'平票，進行第二輪警長投票');return startSheriffVote(st,now,top,true)}
  recVote(st,'sheriff',T,{type:'tie2',ids:top});L(st,'再次平票，本局沒有警長');startSpeak(st,now);
}
function startVote(st,now,pool){
  st.phase='vote';st.pool=pool;st.votes={};st.cur=null;st.deadline=now+D.vote;
  if(!voters(st).length){L(st,'沒有人可以投票，今天是平安日');return startNight(st,now)}
  L(st,pool?'平票加賽投票（只有未平票的玩家可以投）':'放逐投票開始');
}
function finishVote(st,now){
  logVotes(st);const T=tally(st,true),{top,max}=T;
  if(max===0){recVote(st,'exile',T,{type:'none'});L(st,'沒有人投票，今天是平安日');return startNight(st,now)}
  if(top.length===1){recVote(st,'exile',T,{type:'out',ids:[top[0]]});return eliminate(st,top[0],now)}
  if(!st.pkDone){
    recVote(st,'exile',T,{type:'tie',ids:top});
    st.pkDone=true;st.tied=top;L(st,'平票：'+top.map(i=>nm(st,i)).join('、')+'，進行加賽發言');
    st.phase='pk';st.speakers=top.slice();st.si=-1;return nextSpeaker(st,now);
  }
  recVote(st,'exile',T,{type:'tie2',ids:top});L(st,'再次平票，今天是平安日');startNight(st,now);
}
function eliminate(st,id,now){
  die(st,id);L(st,nm(st,id)+' 被放逐出局');
  const q=[{k:'last',id}];
  if(P(st,id).role==='hunter')q.push({k:'hunter',id});
  if(st.sheriff===id)q.push({k:'badge',id});
  st.queue=q;st.after='night';
  if(checkWin(st))return;
  runQueue(st,now);
}
function explode(st,id,now){
  die(st,id);L(st,nm(st,id)+' 自爆了（狼人），白天結束');
  st.electionDone=true;st.queue=st.sheriff===id?[{k:'badge',id}]:[];st.after='night';st.cur=null;
  if(checkWin(st))return;
  runQueue(st,now);
}
function shoot(st,id,t,now){
  if(t){
    die(st,t);L(st,nm(st,id)+'（獵人）開槍帶走了 '+nm(st,t));
    if(st.sheriff===t)st.queue.unshift({k:'badge',id:t});
  }else L(st,nm(st,id)+'（獵人）沒有開槍');
  st.cur=null;
  if(checkWin(st))return;
  runQueue(st,now);
}

/* ---------- 玩家動作 ---------- */
const DAYPH=['signup','candSpeech','speak','pk'];
function act(st,id,m,now){
  const p=P(st,id);if(!p||st.status!=='play'||!m)return false;
  const a=m.a,t=m.target||null;
  const okT=x=>{const T=P(st,x);return !!T&&T.alive};
  if(a==='explode'){
    if(p.role!=='wolf'||!p.alive||!DAYPH.includes(st.phase))return false;
    explode(st,id,now);return true;
  }
  if(st.phase==='night'){
    if(!st.pending||!st.pending.includes(id)||!p.alive)return false;
    if(a==='guard'&&st.step==='guard'){
      if(t&&(!okT(t)||t===st.lastGuard))return false;
      st.night.guard=t;stepDone(st,id,now);return true;
    }
    if(a==='wolf'&&st.step==='wolf'){
      if(t&&!okT(t))return false;
      st.night.votes[id]=t;
      const ws=st.pending,v=ws.map(w=>st.night.votes[w]);
      if(v.every(x=>x!==undefined)&&v.every(x=>x===v[0]))finishStep(st,now);
      return true;
    }
    if(a==='witch'&&st.step==='witch'){
      const n=st.night,u=m.use;
      if(u==='save'){
        if(!st.potions.heal||!n.kill||(n.kill===id&&st.round>1))return false;
        st.potions.heal=false;n.save=true;
      }else if(u==='poison'){
        if(!st.potions.poison||!t||!okT(t)||t===id)return false;
        st.potions.poison=false;n.poison=t;
      }else if(u!=='skip')return false;
      stepDone(st,id,now);return true;
    }
    if(a==='seer'&&st.step==='seer'){
      if(!t||!okT(t)||t===id)return false;
      st.seerLog.push({r:st.round,id:t,wolf:P(st,t).role==='wolf'});
      stepDone(st,id,now);return true;
    }
    return false;
  }
  if(st.phase==='signup'&&a==='run'){
    if(!p.alive||st.signed[id])return false;
    p.ran=!!m.on;st.signed[id]=true;
    if(alive(st).every(x=>st.signed[x.id]))finishSignup(st,now);
    return true;
  }
  if(['candSpeech','speak','pk','last'].includes(st.phase)&&a==='endspeech'){
    if(st.cur!==id)return false;
    if(st.phase==='last'){st.cur=null;runQueue(st,now)}else nextSpeaker(st,now);
    return true;
  }
  if((st.phase==='vote'||st.phase==='svote')&&a==='vote'){
    if(!voters(st).some(x=>x.id===id)||st.votes[id]!==undefined)return false;
    if(t){if(!okT(t)||t===id)return false;if(st.pool&&!st.pool.includes(t))return false;if(st.phase==='svote'&&!st.cands.includes(t))return false}
    st.votes[id]=t;
    if(voters(st).every(x=>st.votes[x.id]!==undefined))st.phase==='vote'?finishVote(st,now):finishSheriffVote(st,now);
    return true;
  }
  if(st.phase==='hunter'&&a==='hunter'){
    if(st.cur!==id)return false;if(t&&!okT(t))return false;shoot(st,id,t,now);return true;
  }
  if(st.phase==='badge'&&a==='badge'){
    if(st.cur!==id)return false;if(t&&!okT(t))return false;
    if(t)setSheriff(st,t);else{st.sheriff=null;L(st,'警徽被撕毀，沒有警長')}
    st.cur=null;runQueue(st,now);return true;
  }
  return false;
}
function tick(st,now){
  if(st.status!=='play'||!st.deadline||now<st.deadline)return false;
  const ph=st.phase;
  if(ph==='night')finishStep(st,now);
  else if(ph==='signup')finishSignup(st,now);
  else if(ph==='candSpeech'||ph==='speak'||ph==='pk')nextSpeaker(st,now);
  else if(ph==='svote')finishSheriffVote(st,now);
  else if(ph==='vote')finishVote(st,now);
  else if(ph==='last'||ph==='hunter'||ph==='badge'){
    if(ph==='hunter')L(st,nm(st,st.cur)+'（獵人）沒有開槍');
    if(ph==='badge'){st.sheriff=null;L(st,'警徽被撕毀，沒有警長')}
    st.cur=null;runQueue(st,now);
  }else return false;
  return true;
}

/* ---------- 提示、視角、語音 ---------- */
function prompt(st,id){
  const p=P(st,id);if(!p||st.status!=='play')return null;
  const ph=st.phase,A=alive(st).map(x=>x.id);
  if(ph==='night'){
    if(!st.pending||!st.pending.includes(id)||!p.alive)return null;
    if(st.step==='guard')return {k:'guard',text:'守衛請睜眼：今晚要守護誰？',targets:A.filter(x=>x!==st.lastGuard),skip:'不守護'};
    if(st.step==='wolf')return {k:'wolf',text:'狼人請睜眼：和同伴討論，選擇今晚要殺的人',targets:A,skip:'今晚不殺',votes:st.night.votes};
    if(st.step==='witch'){
      const v=st.night.kill;
      return {k:'witch',text:v?'女巫請睜眼：昨晚被殺的是 '+nm(st,v):'女巫請睜眼：昨晚沒有人被殺',victim:v,
        canSave:!!(st.potions.heal&&v&&(v!==id||st.round===1)),canPoison:!!st.potions.poison,targets:A.filter(x=>x!==id)};
    }
    if(st.step==='seer')return {k:'seer',text:'預言家請睜眼：選擇要查驗的人',targets:A.filter(x=>x!==id)};
    return null;
  }
  if(ph==='signup'&&p.alive&&!st.signed[id])return {k:'signup',text:'要上警競選警長嗎？'};
  if(['candSpeech','speak','pk','last'].includes(ph)&&st.cur===id)return {k:'speech',text:ph==='last'?'請發表遺言':'輪到你發言了',until:st.deadline};
  if((ph==='vote'||ph==='svote')&&voters(st).some(x=>x.id===id)&&st.votes[id]===undefined){
    const targets=ph==='svote'?st.pool.slice():(st.pool?st.pool.slice():A.filter(x=>x!==id));
    return {k:'vote',text:ph==='svote'?'投票選出警長':'投票放逐一名玩家',targets:targets.filter(x=>x!==id),skip:'棄票'};
  }
  if(ph==='hunter'&&st.cur===id)return {k:'hunter',text:'你是獵人，要帶走誰？',targets:A,skip:'不開槍'};
  if(ph==='badge'&&st.cur===id)return {k:'badge',text:'你是警長，請把警徽交給一位玩家',targets:A,skip:'撕毀警徽'};
  return null;
}
function voicePlan(st){
  const all=st.players.filter(p=>!p.left).map(p=>p.id);
  if(st.status!=='play')return {talk:all,hear:all};
  const ph=st.phase;
  if(ph==='night'){
    if(st.step==='wolf'){const w=alive(st).filter(p=>p.role==='wolf').map(p=>p.id);return {talk:w,hear:w}}
    return {talk:[],hear:[]};
  }
  if(['candSpeech','speak','pk','last'].includes(ph))return {talk:st.cur?[st.cur]:[],hear:all};
  return {talk:[],hear:all};
}
function view(st,id,now){
  const me=P(st,id),over=st.status==='over',playing=st.status==='play';
  const isWolf=!!(me&&me.role==='wolf');
  const players=st.players.map((p,i)=>({id:p.id,name:p.name,seat:i+1,bot:!!p.bot,online:p.online!==false&&!p.left,left:!!p.left,
    alive:playing||over?p.alive!==false:true,sheriff:st.sheriff===p.id,ran:!!p.ran&&st.phase==='signup',
    role:(over||p.id===id||(isWolf&&p.role==='wolf'))?p.role:undefined}));
  const v={code:st.code,host:st.host,status:st.status,phase:st.phase,round:st.round,step:playing&&st.phase==='night'?st.step:undefined,
    deadline:st.deadline||0,now,cur:st.cur||null,players,sheriff:st.sheriff||null,log:st.log.slice(-40),winner:st.winner||'',
    voiceOn:st.voiceOn||[],election:!!st.election,cands:st.phase==='candSpeech'||st.phase==='svote'?st.cands:undefined,
    speakers:['candSpeech','speak','pk'].includes(st.phase)?st.speakers:undefined,si:st.si,pool:st.pool||undefined,
    vh:(st.vh||[]).slice(),vp:(playing&&(st.phase==='vote'||st.phase==='svote'))?{done:Object.keys(st.votes||{}).length,total:voters(st).length,waiting:voters(st).filter(x=>st.votes[x.id]===undefined).map(x=>x.id)}:undefined,potionsLeft:undefined,comp:st.players.length>=6&&st.players.length<=12?compCount(st.players.length):undefined};
  if(playing&&me){
    const plan=voicePlan(st);
    const mine={role:me.role,alive:me.alive,prompt:prompt(st,id),
      canExplode:me.role==='wolf'&&me.alive&&DAYPH.includes(st.phase),
      voice:{mic:plan.talk.includes(id)&&me.alive!==undefined,hearFrom:plan.hear.includes(id)?plan.talk.filter(x=>x!==id):[]}};
    if(me.role==='wolf'){mine.wolves=st.players.filter(p=>p.role==='wolf').map(p=>p.id)}
    if(me.role==='witch')mine.potions={heal:st.potions.heal,poison:st.potions.poison};
    if(me.role==='seer')mine.seerLog=st.seerLog.slice();
    if(me.role==='guard')mine.lastGuard=st.lastGuard;
    v.me=mine;
  }else if(me){
    const plan=voicePlan(st);
    v.me={role:over?me.role:undefined,voice:{mic:plan.talk.includes(id),hearFrom:plan.hear.includes(id)?plan.talk.filter(x=>x!==id):[]}};
  }
  return v;
}
function compCount(n){const c={};composition(n).forEach(r=>c[r]=(c[r]||0)+1);return c}

/* ---------- 電腦玩家／離線代打 ---------- */
function botMove(st,id,now){
  const pr=prompt(st,id),p=P(st,id);if(!pr)return false;
  const T=pr.targets||[],pick=()=>T.length?T[Math.floor(Math.random()*T.length)]:null;
  switch(pr.k){
    case 'guard':return act(st,id,{a:'guard',target:Math.random()<.2?null:pick()},now);
    case 'wolf':{const nw=T.filter(x=>P(st,x).role!=='wolf');return act(st,id,{a:'wolf',target:nw.length?nw[Math.floor(Math.random()*nw.length)]:pick()},now)}
    case 'witch':{
      const r=Math.random();
      if(pr.canSave&&r<.5)return act(st,id,{a:'witch',use:'save'},now);
      if(pr.canPoison&&r<.25&&T.length)return act(st,id,{a:'witch',use:'poison',target:pick()},now);
      return act(st,id,{a:'witch',use:'skip'},now);
    }
    case 'seer':return act(st,id,{a:'seer',target:pick()},now);
    case 'signup':return act(st,id,{a:'run',on:Math.random()<.4},now);
    case 'speech':
      if(p.role==='wolf'&&p.alive&&st.phase==='speak'&&Math.random()<.04)return act(st,id,{a:'explode'},now);
      return act(st,id,{a:'endspeech'},now);
    case 'vote':return act(st,id,{a:'vote',target:Math.random()<.1?null:pick()},now);
    case 'hunter':case 'badge':return act(st,id,{a:pr.k,target:Math.random()<.2?null:pick()},now);
  }
  return false;
}
function autoTick(st,now){
  if(st.status!=='play')return false;
  st.botAt=st.botAt||{};let ch=false;
  for(const p of st.players){
    if(!(p.bot||p.auto)||p.left&&!p.auto)continue;
    if(!prompt(st,p.id)){delete st.botAt[p.id];continue}
    if(!st.botAt[p.id]){st.botAt[p.id]=now+D.bot*(0.6+Math.random()*0.8);continue}
    if(now>=st.botAt[p.id]){delete st.botAt[p.id];if(botMove(st,p.id,now))ch=true;if(st.status!=='play')break}
  }
  return ch;
}
const API={VERSION,RN,RDESC,D,composition,compCount,start,act,tick,view,prompt,voicePlan,botMove,autoTick,checkWin,L,nm};
if(typeof module!=='undefined'&&module.exports)module.exports=API;else root.WW=API;
})(this);
