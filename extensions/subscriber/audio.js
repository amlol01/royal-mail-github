let audio;chrome.runtime.onMessage.addListener(m=>{if(m.type==='stop-audio')audio?.pause();if(m.type==='audio'){audio?.pause();audio=new Audio(m.src);audio.volume=.35;audio.play().catch(()=>{})}});
