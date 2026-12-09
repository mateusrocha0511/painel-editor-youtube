(() => {
  const cfg = window.SUPABASE_CONFIG || {};
  const $ = id => document.getElementById(id);
  const STATUS_MAP = {
    scripting: "Roteiro",
    filming: "Narração",
    media: "Mídias",
    editing: "✂️ Em Edição",
    review: "✅ Em Revisão",
    adjustments: "🔄 Ajustes",
    approved: "🚀 Aprovado"
  };

  let session = null;
  let videos = [];
  let selectedId = null;

  function toast(msg) {
    const el = $("toast");
    el.textContent = msg;
    el.classList.remove("hidden");
    setTimeout(() => el.classList.add("hidden"), 2600);
  }

  function esc(s) {
    return String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  }

  async function sbFetch(path, opts = {}) {
    const headers = {
      apikey: cfg.anonKey,
      "Content-Type": "application/json",
      ...(session?.access_token ? { Authorization: `Bearer ${session.access_token}` } : {}),
      ...(opts.headers || {})
    };
    const res = await fetch(`${cfg.url.replace(/\/+$/, "")}${path}`, { ...opts, headers });
    const text = await res.text();
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch { data = text; }
    if (!res.ok) {
      throw new Error((data && (data.error_description || data.msg || data.message || data.error)) || `Erro HTTP ${res.status}`);
    }
    return data;
  }

  async function login(email, password) {
    const data = await sbFetch("/auth/v1/token?grant_type=password", {
      method: "POST",
      body: JSON.stringify({ email, password })
    });
    session = data;
    localStorage.setItem("yt_editor_session", JSON.stringify(session));
    showApp();
  }

  async function loadVideos() {
    videos = await sbFetch("/rest/v1/editor_videos?select=*&order=updated_at.desc");
    render();
  }

  async function updateVideo(id, patch) {
    await sbFetch(`/rest/v1/editor_videos?id=eq.${encodeURIComponent(id)}`, {
      method: "PATCH",
      headers: { Prefer: "return=representation" },
      body: JSON.stringify({ ...patch, updated_at: new Date().toISOString() })
    });
    await loadVideos();
  }

  function render() {
    const chSel = $("filterChannel");
    const stSel = $("filterStatus");
    const curCh = chSel.value;
    const channels = [...new Set(videos.map(v => v.channel_name).filter(Boolean))].sort();
    chSel.innerHTML = `<option value="">Todos os Canais</option>` + channels.map(c => `<option value="${esc(c)}">${esc(c)}</option>`).join("");
    if (curCh && channels.includes(curCh)) chSel.value = curCh;

    const mode = stSel.value || "queue";
    let list = videos.filter(v => !chSel.value || v.channel_name === chSel.value);
    if (mode === "queue") list = list.filter(v => ["scripting", "filming", "media", "editing", "adjustments"].includes(v.status));
    else if (mode === "editing") list = list.filter(v => v.status === "editing");
    else if (mode === "review") list = list.filter(v => ["review", "adjustments"].includes(v.status));

    const queueEl = $("queueList");
    const docEl = $("docPane");
    if (!list.length) {
      queueEl.innerHTML = `<p class="empty-msg">Nenhum vídeo nesta fila.</p>`;
      docEl.innerHTML = `<p class="empty-msg">Nenhum roteiro encontrado com os filtros atuais.</p>`;
      return;
    }

    if (!selectedId || !list.some(v => v.id === selectedId)) selectedId = list[0].id;
    queueEl.innerHTML = list.map(v => {
      const words = (v.script || "").trim() ? v.script.trim().split(/\s+/).length : 0;
      const active = v.id === selectedId ? "active" : "";
      return `<button type="button" class="queue-item ${active}" data-id="${esc(v.id)}">
        <div class="queue-meta"><span>${esc(v.channel_name)}</span><span>${esc(STATUS_MAP[v.status] || v.status)}</span></div>
        <span class="queue-title">${esc(v.title)}</span>
        <div class="queue-meta"><span>${words} palavras</span><span>${v.deadline ? "Prazo: " + esc(v.deadline) : ""}</span></div>
      </button>`;
    }).join("");

    queueEl.querySelectorAll("[data-id]").forEach(b => {
      b.onclick = () => { selectedId = b.dataset.id; render(); };
    });

    const sel = list.find(v => v.id === selectedId) || list[0];
    const words = (sel.script || "").trim() ? sel.script.trim().split(/\s+/).length : 0;
    const estMin = words ? `~${Math.max(1, Math.round(words / 135))} min` : "—";
    const links = [
      sel.audio_url ? `<a class="btn" href="${esc(sel.audio_url)}" target="_blank" rel="noopener">Abrir Áudio</a>` : "",
      sel.materials_url ? `<a class="btn" href="${esc(sel.materials_url)}" target="_blank" rel="noopener">Materiais / Drive</a>` : ""
    ].filter(Boolean).join("");

    docEl.innerHTML = `
      <div class="doc-header">
        <div>
          <span class="eyebrow">${esc(sel.channel_name)} ${sel.channel_language ? "· " + esc(sel.channel_language.toUpperCase()) : ""} · ${words} palavras (${estMin})</span>
          <h2 class="doc-title">${esc(sel.title)}</h2>
          ${sel.notes ? `<p class="muted">Obs: ${esc(sel.notes)}</p>` : ""}
        </div>
        <div class="doc-actions">
          <button id="copyTitleBtn" class="btn" type="button">Copiar Título</button>
          <button id="copyScriptBtn" class="btn btn-primary" type="button">Copiar Roteiro</button>
          <button id="downloadTxtBtn" class="btn" type="button">Baixar .TXT</button>
        </div>
      </div>
      <div class="doc-actions">
        <button id="stEditingBtn" class="btn" type="button">✂️ Em Edição</button>
        <button id="stReviewBtn" class="btn btn-ok" type="button">✅ Enviar p/ Revisão</button>
        ${links}
      </div>
      <div class="doc-body">${esc(sel.script || "(Sem roteiro)")}</div>
      <div class="comment-box">
        <textarea id="editorCommentInput" rows="2" placeholder="Observação ou dúvida do editor...">${esc(sel.editor_comment || "")}</textarea>
        <button id="saveCommentBtn" class="btn" type="button">Salvar Observação</button>
      </div>
    `;

    $("copyTitleBtn").onclick = async () => { await navigator.clipboard.writeText(sel.title || ""); toast("Título copiado!"); };
    $("copyScriptBtn").onclick = async () => { await navigator.clipboard.writeText(sel.script || ""); toast("Roteiro copiado!"); };
    $("downloadTxtBtn").onclick = () => {
      const blob = new Blob([`${sel.title}\n\n${sel.script || ""}`], { type: "text/plain;charset=utf-8" });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `${(sel.title || "roteiro").replace(/[^a-zA-Z0-9À-ÿ _-]+/g, "").slice(0, 60)}.txt`;
      a.click();
      URL.revokeObjectURL(a.href);
    };
    $("stEditingBtn").onclick = async () => { await updateVideo(sel.id, { status: "editing" }); toast("Marcado como Em Edição"); };
    $("stReviewBtn").onclick = async () => { await updateVideo(sel.id, { status: "review" }); toast("Enviado para Revisão!"); };
    $("saveCommentBtn").onclick = async () => {
      await updateVideo(sel.id, { editor_comment: $("editorCommentInput").value.trim() });
      toast("Observação salva!");
    };
  }

  async function showApp() {
    $("loginView").classList.add("hidden");
    $("appView").classList.remove("hidden");
    $("userEmailLabel").textContent = session?.user?.email || "Editor conectado";
    try {
      await loadVideos();
    } catch (e) {
      if (String(e.message).toLowerCase().includes("jwt") || String(e.message).includes("401")) {
        logout();
      } else {
        toast(e.message);
      }
    }
  }

  function logout() {
    session = null;
    localStorage.removeItem("yt_editor_session");
    $("appView").classList.add("hidden");
    $("loginView").classList.remove("hidden");
  }

  function init() {
    if (!cfg.url || !cfg.anonKey) {
      $("setupNotice").classList.remove("hidden");
      $("loginBtn").disabled = true;
    }
    $("loginForm").onsubmit = async e => {
      e.preventDefault();
      $("loginError").textContent = "";
      $("loginBtn").disabled = true;
      try {
        await login($("loginEmail").value.trim(), $("loginPassword").value);
      } catch (err) {
        $("loginError").textContent = err.message;
      } finally {
        $("loginBtn").disabled = false;
      }
    };
    $("logoutBtn").onclick = logout;
    $("refreshBtn").onclick = () => loadVideos().then(() => toast("Atualizado!"));
    $("filterChannel").onchange = render;
    $("filterStatus").onchange = render;

    try {
      const saved = JSON.parse(localStorage.getItem("yt_editor_session") || "null");
      if (saved?.access_token) {
        session = saved;
        showApp();
      }
    } catch {}
  }

  init();
})();
