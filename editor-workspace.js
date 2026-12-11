/* Shared editor workspace for the local organizer and authenticated editor portal. */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.EditorWorkspace=api;})(typeof window!=='undefined'?window:globalThis,function(){
  'use strict';
  const STATUS={scripting:'Roteiro',filming:'Narração',media:'Materiais',editing:'Em edição',review:'Em revisão',adjustments:'Ajustes solicitados',approved:'Aprovado',ready:'Agendado',published:'Publicado',idea:'Ideia'};
  const PREFIX='[YT_EDITOR_HANDOFF_V1]';
  const escape=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  function safeUrl(value){try{const u=new URL(String(value||'').trim());return ['https:','http:'].includes(u.protocol)&&!u.username&&!u.password?u.href:'';}catch{return '';}}
  function unpack(value){
    if(typeof value!=='string')return {text:''};
    if(value.startsWith(PREFIX)){try{const parsed=JSON.parse(value.slice(PREFIX.length));if(parsed&&typeof parsed==='object'&&!Array.isArray(parsed))return parsed;}catch{}}
    return {text:value};
  }
  function packBrief(project){return PREFIX+JSON.stringify({text:project.description||'',deliveryFolderUrl:project.deliveryFolderUrl||'',voiceNotes:project.voiceNotes||''});}
  function packDelivery(project){return PREFIX+JSON.stringify({text:project.editorComment||'',deliveryUrl:project.deliveryUrl||''});}
  function normalize(row,channel){
    const brief=unpack(row.notes),delivery=unpack(row.editor_comment);
    return {...row,channelName:channel?.name||row.channelName||row.channel_name||'Canal',language:row.language||row.channel_language||channel?.language||'',
      audioUrl:row.audioUrl??row.audio_url??'',materialsUrl:row.materialsUrl??row.materials_url??'',
      description:row.description??brief.text??'',deliveryFolderUrl:row.deliveryFolderUrl??brief.deliveryFolderUrl??'',
      voiceNotes:row.voiceNotes??brief.voiceNotes??'',editorComment:row.editorComment??delivery.text??'',deliveryUrl:row.deliveryUrl??delivery.deliveryUrl??''};
  }
  function validate(patch,{review=false}={}){
    for(const key of ['audioUrl','materialsUrl','deliveryFolderUrl','deliveryUrl']){
      if(patch[key]&&!safeUrl(patch[key]))throw new Error('Informe um link HTTP ou HTTPS válido, sem usuário ou senha na URL.');
      if(patch[key]&&patch[key].length>2048)throw new Error('O link é muito longo. Use o link compartilhável do arquivo ou da pasta.');
    }
    if(review&&!safeUrl(patch.deliveryUrl))throw new Error('Cole o link do vídeo final antes de enviar para revisão.');
    if((patch.editorComment||'').length>5000||(patch.voiceNotes||'').length>5000)throw new Error('Limite de 5.000 caracteres por observação.');
    return patch;
  }
  const date=value=>value?new Date(value.length===10?value+'T12:00:00-03:00':value).toLocaleDateString('pt-BR',{timeZone:'America/Sao_Paulo'}):'Sem prazo';
  const statusBadge=project=>`<span class="ew-badge ew-${escape(project.status||'editing')}">${escape(STATUS[project.status]||project.status||'Em edição')}</span>`;
  function resource(title,text,url,icon){const href=safeUrl(url);return `<div class="ew-resource"><span class="ew-resource-icon" aria-hidden="true">${icon}</span><div><strong>${escape(title)}</strong><small>${escape(text)}</small></div>${href?`<a class="ew-resource-link" href="${escape(href)}" target="_blank" rel="noopener noreferrer">Abrir ↗</a>`:'<span class="ew-missing">Pendente</span>'}</div>`;}
  function summaryMarkup(items){return [['Na sua fila',items.filter(p=>!['review','approved','ready','published'].includes(p.status)).length,'blue'],['Em edição',items.filter(p=>p.status==='editing').length,'purple'],['Em revisão',items.filter(p=>p.status==='review').length,'amber'],['Aprovados',items.filter(p=>['approved','ready','published'].includes(p.status)).length,'green']].map(([label,count,color])=>`<div class="ew-stat"><span class="ew-stat-dot ${color}"></span><span>${label}</span><strong>${count}</strong></div>`).join('');}
  function detailMarkup(project,{admin=false,draft={}}={}){
    const p={...normalize(project),...draft};const words=(p.script||'').trim().split(/\s+/).filter(Boolean).length;
    const input=(key,label,placeholder)=>`<label class="ew-field">${label}<input name="${key}" type="url" maxlength="2048" value="${escape(p[key]||'')}" placeholder="${placeholder}"></label>`;
    return `<div class="ew-project-header"><div><span class="ew-eyebrow">${escape(p.channelName)}${p.language?' · '+escape(p.language):''}</span><h2>${escape(p.title)}</h2><div class="ew-project-meta">${statusBadge(p)}<span>Prazo: ${escape(date(p.deadline))}</span>${p.expectedDuration?`<span>Duração prevista: ${escape(p.expectedDuration)}</span>`:''}</div></div><button type="button" class="btn btn-secondary" data-ew-action="copy-title">Copiar título</button></div>
    ${p.description?`<div class="ew-brief"><strong>Orientações do projeto</strong><p>${escape(p.description)}</p></div>`:''}
    <div class="ew-resources">${resource('Voz / narração',p.voiceNotes||'Áudio enviado para a edição',p.audioUrl,'♫')}${resource('Materiais de apoio','Imagens, vídeos e referências',p.materialsUrl,'▧')}${resource('Pasta de entrega no Drive','Envie o vídeo final nesta pasta',p.deliveryFolderUrl,'↥')}</div>
    ${safeUrl(p.audioUrl)&&/\.(mp3|wav|ogg|m4a|aac)(?:[?#]|$)/i.test(p.audioUrl)?`<div class="ew-audio"><label>Ouvir narração</label><audio controls preload="none" src="${escape(safeUrl(p.audioUrl))}"></audio></div>`:''}
    <div class="ew-section-heading"><div><span class="ew-eyebrow">01 · CONTEÚDO</span><h3>Roteiro do vídeo</h3><small>${words.toLocaleString('pt-BR')} palavras${words?' · leitura estimada de '+Math.max(1,Math.round(words/160))+' min':''}</small></div><div class="ew-actions"><button type="button" class="btn btn-secondary" data-ew-action="copy-script">Copiar roteiro</button><button type="button" class="btn btn-secondary" data-ew-action="download">Baixar .txt</button></div></div>
    <div class="ew-script" tabindex="0" aria-label="Roteiro completo">${escape(p.script||'O roteiro ainda não foi enviado.')}</div>
    <form class="ew-delivery-form" novalidate><div class="ew-section-heading"><div><span class="ew-eyebrow">02 · ENTREGA</span><h3>Seu vídeo pronto para revisão</h3></div><span class="ew-draft-label" role="status"></span></div>
    ${admin?`<details class="ew-brief-settings"><summary>Configurar materiais, voz e pasta do editor</summary><div class="ew-form-grid">${input('audioUrl','Link da voz / narração','Cole o link do áudio ou do Drive')}${input('materialsUrl','Drive dos materiais de apoio','https://drive.google.com/…')}${input('deliveryFolderUrl','Pasta do Drive para receber o vídeo','https://drive.google.com/drive/folders/…')}<label class="ew-field">Orientação sobre a voz<input name="voiceNotes" maxlength="5000" value="${escape(p.voiceNotes||'')}" placeholder="Ex.: voz enviada, pausas e pronúncias"></label></div><p class="ew-hint">Compartilhe a pasta com o editor no Drive para permitir o envio. Salvar o link não altera as permissões.</p></details>`:''}
    ${input('deliveryUrl','Link do vídeo final no Drive','Cole aqui o link do vídeo que você enviou')}<label class="ew-field">Observações da entrega<textarea name="editorComment" rows="3" maxlength="5000" placeholder="Conte o que foi feito ou sinalize alguma dúvida…">${escape(p.editorComment||'')}</textarea></label>
    <div class="ew-error" role="alert"></div><div class="ew-delivery-actions"><button type="button" class="btn btn-secondary" data-ew-action="editing">Iniciar edição</button><span class="ew-action-spacer"></span><button type="submit" class="btn btn-secondary" data-ew-action="save">Salvar entrega</button><button type="submit" class="btn btn-primary" data-ew-action="review">Enviar para revisão ↗</button></div><p class="ew-hint">O arquivo fica no seu Drive. Envie o vídeo por lá e cole o link acima.</p></form>`;
  }
  function create({queue,detail,summary,save,notify=()=>{},admin=false}){
    let items=[],selectedId=null,channel='',mode='queue',saving=false;const drafts=new Map();
    function filtered(){return items.filter(p=>(!channel||p.channelId===channel||p.channelName===channel)&&
      (mode==='all'||mode==='queue'&&!['review','approved','ready','published'].includes(p.status)||mode==='review'&&p.status==='review'||mode===p.status));}
    function render(){
      const scoped=items.filter(p=>!channel||p.channelId===channel||p.channelName===channel);if(summary)summary.innerHTML=summaryMarkup(scoped);
      const list=filtered();if(!list.some(p=>p.id===selectedId))selectedId=list[0]?.id||null;
      queue.innerHTML=`<div class="ew-queue-heading"><strong>Seus projetos</strong><span>${list.length}</span></div>`+(list.length?list.map(p=>`<button type="button" class="ew-queue-item ${p.id===selectedId?'active':''}" data-ew-id="${escape(p.id)}" aria-pressed="${p.id===selectedId}"><div class="ew-queue-top"><span class="ew-channel-avatar" aria-hidden="true">${escape((p.channelName||'C').slice(0,1))}</span><span>${escape(p.channelName)}</span></div><strong>${escape(p.title)}</strong><div class="ew-queue-bottom">${statusBadge(p)}<small>${escape(date(p.deadline))}</small></div></button>`).join(''):'<div class="ew-empty"><strong>Sua fila está em dia</strong><p>Nenhum projeto neste filtro. Escolha outra etapa para consultar suas entregas.</p></div>');
      queue.querySelectorAll('[data-ew-id]').forEach(b=>b.onclick=()=>{if(saving)return;selectedId=b.dataset.ewId;render();});
      const p=list.find(p=>p.id===selectedId);if(!p){detail.innerHTML='<div class="ew-empty ew-empty-large"><span aria-hidden="true">▤</span><h3>Seu próximo vídeo começa aqui</h3><p>Quando um projeto for enviado, o título, o roteiro, a voz e os arquivos ficarão organizados neste espaço.</p></div>';return;}
      detail.innerHTML=detailMarkup(p,{admin,draft:drafts.get(p.id)});
      const form=detail.querySelector('form');const error=detail.querySelector('.ew-error');
      form.addEventListener('input',()=>{const draft=Object.fromEntries(new FormData(form));drafts.set(p.id,draft);detail.querySelector('.ew-draft-label').textContent='Alterações não salvas';});
      async function persist(action){
        if(saving)return;error.textContent='';const patch=Object.fromEntries(new FormData(form));
        try{validate(patch,{review:action==='review'});}catch(e){error.textContent=e.message;return;}
        if(action==='review')patch.status='review';if(action==='editing')patch.status='editing';
        saving=true;[...detail.querySelectorAll('button,input,textarea')].forEach(el=>el.disabled=true);
        try{const updated=await save(p.id,patch,p);if(updated===false)throw new Error('A gravação não foi confirmada. Suas alterações continuam no formulário.');Object.assign(p,patch,updated&&typeof updated==='object'?updated:{});drafts.delete(p.id);notify(action==='review'?'Entrega enviada para revisão.':'Alterações salvas.');render();}
        catch(e){error.textContent=e.message||'Não foi possível salvar. Tente novamente.';}
        finally{saving=false;[...detail.querySelectorAll('button,input,textarea')].forEach(el=>el.disabled=false);}
      }
      form.onsubmit=e=>{e.preventDefault();persist(e.submitter?.dataset.ewAction||'save');};
      detail.querySelectorAll('[data-ew-action]').forEach(button=>{
        const action=button.dataset.ewAction;
        if(action==='editing')button.onclick=()=>persist('editing');
        if(['copy-title','copy-script'].includes(action))button.onclick=async()=>{try{await navigator.clipboard.writeText(action==='copy-title'?p.title:p.script||'');notify(action==='copy-title'?'Título copiado.':'Roteiro copiado.');}catch{notify('Não foi possível copiar. Selecione o texto do roteiro.');}};
        if(action==='download')button.onclick=()=>{const url=URL.createObjectURL(new Blob([p.title+'\n\n'+(p.script||'')],{type:'text/plain;charset=utf-8'}));const a=document.createElement('a');a.href=url;a.download=(p.title||'roteiro').replace(/[^\p{L}\p{N} _-]/gu,'').slice(0,80)+'.txt';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);};
      });
    }
    return {update(next,{channel:nextChannel='',mode:nextMode='queue',selectedId:preferred}={}){if(saving)return;items=next.map(p=>normalize(p));channel=nextChannel;mode=nextMode;if(preferred)selectedId=preferred;render();},get selectedId(){return selectedId;}};
  }
  return {create,normalize,safeUrl,validate,packBrief,packDelivery,unpack,detailMarkup,summaryMarkup,STATUS};
});
