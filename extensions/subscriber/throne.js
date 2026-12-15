// Inspect only visible status headings; do not read forms, receipts or payment fields.
(()=>{
 const success=/^(?:payment successful|purchase successful|gift sent successfully|your gift has been sent|thank you for your purchase|order confirmed)[!.]?$/i;
 let latched=false, timer;
 const scan=async()=>{
  const {tributeEnabled}=await chrome.storage.local.get('tributeEnabled');if(!tributeEnabled)return;
  const confirmed=[...document.querySelectorAll('h1,h2,h3,[role="status"],[role="alert"]')].some(el=>el.getClientRects().length&&success.test((el.textContent||'').trim()));
  if(!confirmed){latched=false;return;}
  if(latched)return;latched=true;
  // Avoid repeated alerts from reloads or repeated DOM updates in the same tab.
  const key='royal-mail-last-celebration';const now=Date.now();
  try{if(now-Number(sessionStorage.getItem(key)||0)<120000)return;sessionStorage.setItem(key,String(now));}catch{}
  chrome.runtime.sendMessage({type:'throne-confirmed'}).catch(()=>{});
 };
 const schedule=()=>{clearTimeout(timer);timer=setTimeout(()=>scan().catch(()=>{}),250);};
 new MutationObserver(schedule).observe(document.documentElement,{childList:true,subtree:true,characterData:true});schedule();
})();
