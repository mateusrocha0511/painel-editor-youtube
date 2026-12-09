/* Voice on this PC -> Codex with existing ChatGPT login -> Windows voice. */
(() => {
  'use strict';
  const $=id=>document.getElementById(id);
  const escape=text=>String(text??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  let channels=[],requests=[],csrf='',timer,voiceTimer,busy=false,submitting=false,initialized=false;
  let ready=false,voiceReady=false,voiceJob=null,activeVoiceRequest=null,autoRead=null;
  let wakeEnabled=false,wakeRequest=null,heartbeatAt=0;
  const activeAudio=['starting','recording','transcribing','preparing'];
  async function request(path,body){
    if(body&&!csrf)csrf=(await request('/api/session')).csrf;
    const response=await fetch(path,{credentials:'same-origin',method:body?'POST':'GET',headers:{'Content-Type':'application/json','X-CSRF-Token':csrf},...(body?{body:JSON.stringify(body)}:{})});
    const data=await response.json();if(!response.ok)throw new Error(data.error||'Falha ao acessar o JARVIS.');return data;
  }
  async function speak(id){try{await request('/api/jarvis/voice/speak',{requestId:id});}catch(error){$('jarvisError').textContent=error.message;}}
  function renderHistory(){
    const history=requests.filter(r=>r.channel_id===$('jarvisChannel').value);
    $('jarvisHistory').innerHTML=history.length?history.map(r=>`<article class="jarvis-turn"><div class="jarvis-message jarvis-user"><strong>Você</strong><p>${escape(r.question)}</p></div><div class="jarvis-message jarvis-answer"><strong>JARVIS <span class="muted">· ${escape(r.model)}</span></strong><p>${escape(r.status==='running'?'O Codex está preparando a resposta…':r.status==='completed'?r.answer:r.error||'Geração interrompida.')}</p><small class="muted">${escape(new Date((r.finished_at||r.created_at)*1000).toLocaleString('pt-BR',{timeZone:'America/Sao_Paulo'}))}${r.status==='completed'?' · Sugestão gerada por IA':''}</small>${r.status==='completed'?`<button type="button" class="text-button jarvis-listen" data-speak="${escape(r.id)}">Ouvir resposta</button>`:''}</div></article>`).join(''):'<div class="jarvis-empty"><span class="jarvis-orb" aria-hidden="true">J</span><h3>Olá. Sou o JARVIS.</h3><p>Fale comigo sobre seus canais, seus próximos vídeos e as prioridades da operação.</p><p class="muted">Escolha um canal ou converse sobre toda a operação.</p></div>';
    $('jarvisHistory').querySelectorAll('[data-speak]').forEach(b=>b.onclick=()=>speak(b.dataset.speak));
    const audioBusy=voiceJob&&activeAudio.includes(voiceJob.status);
    $('jarvisSend').disabled=!ready||busy||submitting||audioBusy;
    $('jarvisSend').textContent=busy||submitting?'Codex respondendo…':'Enviar ao JARVIS';
    $('jarvisChannel').disabled=busy||submitting||!!audioBusy||wakeEnabled;
    $('jarvisMic').disabled=!ready||busy||submitting||!voiceReady||wakeEnabled||voiceJob?.status==='transcribing'||voiceJob?.status==='preparing';
    $('jarvisMic').textContent=['starting','recording'].includes(voiceJob?.status)?'■ Parar e enviar':'🎙 Falar com JARVIS';
    $('jarvisWakeToggle').disabled=!wakeEnabled&&(!ready||!voiceReady||busy||!!audioBusy);
    $('jarvisWakeToggle').textContent=wakeEnabled?'Desligar escuta':'Ligar escuta: “JARVIS”';
  }
  function renderStatus(status){
    ready=status.ready;busy=status.busy;$('jarvisModel').value=status.model||'Codex padrão';
    $('jarvisConnection').textContent=ready?'Conectado ao Codex · login do ChatGPT':status.error||'Entre no Codex com sua conta do ChatGPT.';
    $('jarvisConnection').classList.toggle('jarvis-connected',ready);$('jarvisConnection').classList.toggle('jarvis-disconnected',!ready);
  }
  async function send(){
    if(submitting||busy)return;const message=$('jarvisInput').value.trim();if(!message)return;
    submitting=true;renderHistory();$('jarvisError').textContent='';
    try{
      const response=await request('/api/jarvis/chat',{message,channelId:$('jarvisChannel').value});
      autoRead=$('jarvisAutoSpeak').checked?response.requestId:null;
      $('jarvisInput').value='';requests=(await request('/api/jarvis/history')).requests;busy=requests.some(r=>r.status==='running');schedulePoll();
    }catch(error){$('jarvisError').textContent=error.message;}finally{submitting=false;renderHistory();}
  }
  function schedulePoll(){
    clearTimeout(timer);
    const finished=autoRead&&requests.find(r=>r.id===autoRead&&r.status!=='running');
    if(finished){autoRead=null;if(finished.status==='completed'&&$('jarvisAutoSpeak').checked)speak(finished.id);}
    if(requests.some(r=>r.status==='running'))timer=setTimeout(async()=>{
      try{requests=(await request('/api/jarvis/history')).requests;busy=requests.some(r=>r.status==='running');renderHistory();schedulePoll();}
      catch(error){$('jarvisError').textContent=error.message;timer=setTimeout(()=>window.JarvisPanel.open(channels),5000);}
    },1500);
  }
  async function refreshVoice(){
    const health=await request('/api/jarvis/voice/status');voiceJob=health.job;voiceReady=!!(health.microphone&&health.modelReady);
    const listener=health.listener||{enabled:false,status:'off'};wakeEnabled=listener.enabled;
    if(health.speech?.selected&&document.activeElement!==$('jarvisNeuralVoice'))$('jarvisNeuralVoice').value=health.speech.selected;
    $('jarvisListeningBanner').classList.toggle('hidden',!wakeEnabled);
    const wakePhases={starting:'Preparando a escuta…',listening:'Escuta ligada. Diga “JARVIS” e faça seu pedido.',awake:'Estou aqui. Pode falar.',thinking:'Pedido recebido. O Codex está respondendo…',speaking:'JARVIS está falando…',off:'Escuta por nome desligada.',failed:'A escuta foi interrompida. Ligue novamente para tentar.'};
    $('jarvisWakeStatus').textContent=listener.error||wakePhases[listener.status]||wakePhases.off;
    $('jarvisListeningLabel').textContent=listener.status==='thinking'?'JARVIS · Codex respondendo':listener.status==='speaking'?'JARVIS está falando':'Microfone ligado · diga JARVIS';
    if(listener.requestId&&listener.requestId!==wakeRequest){wakeRequest=listener.requestId;requests=(await request('/api/jarvis/history')).requests;busy=requests.some(r=>r.status==='running');renderHistory();schedulePoll();}
    if(wakeEnabled&&Date.now()-heartbeatAt>12000){heartbeatAt=Date.now();await request('/api/jarvis/voice/listen/heartbeat',{});}
    $('jarvisPrepareVoice').classList.toggle('hidden',health.modelReady);$('jarvisPrepareVoice').disabled=activeAudio.includes(voiceJob.status);
    const phases={preparing:'Preparando o reconhecimento local…',starting:'Abrindo o microfone…',recording:'Ouvindo. Clique em Parar e enviar quando terminar.',transcribing:'Transformando sua fala em texto…',prepared:'Reconhecimento de voz preparado.'};
    $('jarvisVoiceStatus').textContent=phases[voiceJob.status]||voiceJob.error||health.error||(voiceReady?`${health.device} · português · pronto para conversar`:'Prepare o reconhecimento de voz para começar.');
    if(voiceJob.status==='completed'&&voiceJob.id===activeVoiceRequest){activeVoiceRequest=null;$('jarvisInput').value=voiceJob.text;await send();}
    renderHistory();clearTimeout(voiceTimer);
    if(activeAudio.includes(voiceJob.status)||wakeEnabled)voiceTimer=setTimeout(()=>refreshVoice().catch(e=>{$('jarvisError').textContent=e.message;}),wakeEnabled?1000:800);
  }
  function init(){
    initialized=true;$('jarvisChannel').onchange=()=>{renderHistory();$('jarvisError').textContent='';};
    document.querySelectorAll('[data-jarvis-prompt]').forEach(b=>b.onclick=()=>{$('jarvisInput').value=b.dataset.jarvisPrompt;$('jarvisInput').focus();});
    $('jarvisTest').onclick=async()=>{
      $('jarvisTest').disabled=true;
      try{renderStatus(await request('/api/jarvis/test',{}));await refreshVoice();renderHistory();}
      catch(error){$('jarvisError').textContent=error.message;}finally{$('jarvisTest').disabled=false;}
    };
    $('jarvisMic').onclick=async()=>{
      $('jarvisMic').disabled=true;$('jarvisError').textContent='';
      try{if(['starting','recording'].includes(voiceJob?.status))await request('/api/jarvis/voice/stop',{});
        else{await request('/api/jarvis/voice/silence',{});activeVoiceRequest=(await request('/api/jarvis/voice/start',{})).id;}await refreshVoice();
      }catch(error){$('jarvisError').textContent=error.message;renderHistory();}
    };
    $('jarvisPrepareVoice').onclick=async()=>{try{await request('/api/jarvis/voice/prepare',{});await refreshVoice();}catch(error){$('jarvisError').textContent=error.message;}};
    $('jarvisWakeToggle').onclick=async()=>{
      $('jarvisWakeToggle').disabled=true;
      try{await request('/api/jarvis/voice/listen/'+(wakeEnabled?'stop':'start'),{channelId:$('jarvisChannel').value,autoSpeak:$('jarvisAutoSpeak').checked});await refreshVoice();}
      catch(error){$('jarvisError').textContent=error.message;renderHistory();}
    };
    $('jarvisGlobalStop').onclick=async()=>{try{await request('/api/jarvis/voice/listen/stop',{});await refreshVoice();}catch(e){$('jarvisError').textContent=e.message;}};
    $('jarvisNeuralVoice').onchange=async()=>{try{await request('/api/jarvis/voice/config',{voice:$('jarvisNeuralVoice').value});}catch(e){$('jarvisError').textContent=e.message;}};
    window.addEventListener('pagehide',()=>{if(wakeEnabled)fetch('/api/jarvis/voice/listen/stop',{method:'POST',credentials:'same-origin',keepalive:true,headers:{'Content-Type':'application/json','X-CSRF-Token':csrf},body:'{}'}).catch(()=>{});});
    $('jarvisStopVoice').onclick=async()=>{try{autoRead=null;await request('/api/jarvis/voice/silence',{});}catch(error){$('jarvisError').textContent=error.message;}};
    $('jarvisForm').onsubmit=event=>{event.preventDefault();send();};
    new MutationObserver(()=>{if(!$('jarvis').classList.contains('active')&&activeVoiceRequest){activeVoiceRequest=null;if(['starting','recording'].includes(voiceJob?.status))request('/api/jarvis/voice/stop',{}).catch(()=>{});}}).observe($('jarvis'),{attributes:true,attributeFilter:['class']});
  }
  window.JarvisPanel={async open(items){
    channels=items;if(!initialized)init();const selected=$('jarvisChannel').value;
    $('jarvisChannel').innerHTML='<option value="">Todos os canais</option>'+channels.map(c=>`<option value="${escape(c.id)}">${escape(c.name)}</option>`).join('');
    if(channels.some(c=>c.id===selected))$('jarvisChannel').value=selected;
    try{$('jarvisConnection').textContent='Verificando o Codex…';const [status,history]=await Promise.all([request('/api/jarvis/status'),request('/api/jarvis/history')]);requests=history.requests;renderStatus(status);renderHistory();schedulePoll();await refreshVoice();}
    catch(error){$('jarvisError').textContent=error.message;}
  }};
})();
