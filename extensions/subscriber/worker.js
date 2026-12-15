let busy=false; async function refresh(){if(busy)return;busy=true;try{const s=await chrome.storage.local.get(['site','enabled','muted','sound','custom','cursor','mail']);if(!s.enabled||!s.site)return;const r=await fetch(s.site+'/api/royal-mail?after='+(s.cursor||0),{credentials:'omit',cache:'no-store'});if(!r.ok)throw Error('Feed unavailable');const j=await r.json();if(s.cursor===undefined){await chrome.storage.local.set({cursor:j.latest,mail:[]});return;}const fresh=(j.messages||[]).map(m=>({id:m.id,text:(m.account?'@'+m.account+': ':'')+m.text,url:m.url}));if(!fresh.length)return;await chrome.storage.local.set({cursor:fresh.at(-1).id,mail:[...fresh.reverse(),...(s.mail||[])].slice(0,100)});const latest=await chrome.storage.local.get(['enabled','muted','sound','custom','site']);if(!latest.enabled||latest.site!==s.site)return;await chrome.notifications.create({type:'basic',iconUrl:'icon.png',title:'Royal Mail from Dolly',message:fresh.length===1?fresh[0].text:fresh.length+' new invitations — open Royal Mail',silent:true});if(latest.muted!==false)return;let src;const built=['pearl','ribbon','bell'];const pick=a=>a[Math.floor(Math.random()*a.length)];if(latest.sound==='shared-random'&&j.sounds?.length){const sound=pick(j.sounds);const rr=await fetch(s.site+'/api/royal-mail/sound/'+encodeURIComponent(sound.id),{credentials:'omit'});if(rr.ok)src=(await rr.json()).data;}const id=latest.sound==='random'||latest.sound==='shared-random'?pick([...built,...Object.keys(latest.custom||{})]):latest.sound||'pearl';src ||= latest.custom?.[id]?.data||chrome.runtime.getURL((built.includes(id)?id:'pearl')+'.wav');const check=await chrome.storage.local.get(['enabled','muted']);if(!check.enabled||check.muted!==false)return;const contexts=await chrome.runtime.getContexts({contextTypes:['OFFSCREEN_DOCUMENT']});if(!contexts.length)await chrome.offscreen.createDocument({url:'audio.html',reasons:['AUDIO_PLAYBACK'],justification:'Play optional announcement chime'});await chrome.runtime.sendMessage({type:'audio',src});}catch(e){console.warn('Royal Mail refresh',e)}finally{busy=false}}chrome.runtime.onInstalled.addListener(()=>chrome.alarms.create('mail',{periodInMinutes:1}));chrome.runtime.onStartup.addListener(()=>chrome.alarms.create('mail',{periodInMinutes:1}));chrome.alarms.onAlarm.addListener(a=>{if(a.name==='mail')refresh()});chrome.runtime.onMessage.addListener((m,s,reply)=>{if(m.type==='refresh'){refresh().then(()=>reply({ok:true}));return true}});chrome.storage.onChanged.addListener(c=>{if(c.muted?.newValue||c.enabled?.newValue===false)chrome.runtime.sendMessage({type:'stop-audio'}).catch(()=>{})});

// Optional local-only post-purchase celebration. Never interacts with checkout.
const throneMatches=['https://throne.com/*','https://www.throne.com/*'];
async function configureTribute(){
 const {tributeEnabled}=await chrome.storage.local.get('tributeEnabled');
 const existing=await chrome.scripting.getRegisteredContentScripts({ids:['throne-confirmation']});
 if(existing.length)await chrome.scripting.unregisterContentScripts({ids:['throne-confirmation']});
 if(tributeEnabled&&await chrome.permissions.contains({origins:throneMatches}))await chrome.scripting.registerContentScripts([{id:'throne-confirmation',matches:throneMatches,js:['throne.js'],runAt:'document_idle',allFrames:false}]);
}
chrome.runtime.onInstalled.addListener(()=>configureTribute().catch(console.warn));
chrome.runtime.onMessage.addListener((m,s,reply)=>{
 if(m.type==='tribute-settings'&&!s.tab){configureTribute().then(()=>reply({ok:true}),()=>reply({ok:false}));return true;}
 if(m.type!=='throne-confirmed'||s.frameId!==0||!s.tab)return;
 let origin;try{origin=new URL(s.url).origin}catch{return;}
 if(!['https://throne.com','https://www.throne.com'].includes(origin))return;
 (async()=>{
 const settings=await chrome.storage.local.get(['tributeEnabled','muted','sound','custom']);
 if(!settings.tributeEnabled)return;
 await chrome.notifications.create({type:'basic',iconUrl:'dolly-face.webp',title:'A thank-you from Dolly ♡',message:'Thank you for your gift!',silent:true});
 if(settings.muted!==false)return;
 const built=['pearl','ribbon','bell'];const ids=[...built,...Object.keys(settings.custom||{})];
 const id=ids.includes(settings.sound)?settings.sound:ids[Math.floor(Math.random()*ids.length)];
 const src=settings.custom?.[id]?.data||chrome.runtime.getURL(id+'.wav');
 if(!(await chrome.runtime.getContexts({contextTypes:['OFFSCREEN_DOCUMENT']})).length){try{await chrome.offscreen.createDocument({url:'audio.html',reasons:['AUDIO_PLAYBACK'],justification:'Play optional local thank-you sound'});}catch(e){if(!(await chrome.runtime.getContexts({contextTypes:['OFFSCREEN_DOCUMENT']})).length)throw e;}}
 const latest=await chrome.storage.local.get(['tributeEnabled','muted']);if(latest.tributeEnabled&&latest.muted===false)await chrome.runtime.sendMessage({type:'audio',src});
 })().then(()=>reply({ok:true}),()=>reply({ok:false}));return true;
});
