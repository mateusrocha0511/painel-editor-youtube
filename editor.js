(() => {
  const cfg = window.SUPABASE_CONFIG || {};
  const ADMIN_EMAIL = "mateusmdk925@gmail.com";
  const KNOWN_CHANNELS = [
    { name: "Dicas do Japão", language: "pt-br" },
    { name: "Japoński Sposób", language: "pl" },
    { name: "La Fórmula Japonesa", language: "es" },
    { name: "Sabedoria Japonesa", language: "pt-br" }
  ];
  const STATUS_MAP = {
    scripting: "✏️ Roteiro",
    filming: "🎙️ Narração",
    media: "🎞️ Mídias",
    editing: "✂️ Em Edição",
    review: "✅ Em Revisão",
    adjustments: "🔄 Ajustes",
    approved: "🚀 Aprovado"
  };

  const $ = id => document.getElementById(id);
  let session = null;
  let videos = [];
  let selectedId = null;
  let isAdmin = false;
  let activeTab = "editor-view";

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
    renderAll();
  }

  async function updateVideo(id, patch) {
    await sbFetch(`/rest/v1/editor_videos?id=eq.${encodeURIComponent(id)}`, {
      method: "PATCH",
      headers: { Prefer: "return=representation" },
      body: JSON.stringify({ ...patch, updated_at: new Date().toISOString() })
    });
    await loadVideos();
  }

  async function createVideo(payload) {
    await sbFetch("/rest/v1/editor_videos", {
      method: "POST",
      headers: { Prefer: "return=representation" },
      body: JSON.stringify(payload)
    });
    await loadVideos();
  }

  async function deleteVideo(id) {
    await sbFetch(`/rest/v1/editor_videos?id=eq.${encodeURIComponent(id)}`, {
      method: "DELETE"
    });
    await loadVideos();
  }

  function switchTab(tab) {
    activeTab = tab;
    document.querySelectorAll(".nav-tab").forEach(b => b.classList.toggle("active", b.dataset.tab === tab));
    $("adminDashboardSection").classList.toggle("hidden", tab !== "admin-dashboard");
    $("adminVideosSection").classList.toggle("hidden", tab !== "admin-videos");
    $("adminSendSection").classList.toggle("hidden", tab !== "admin-send");
    $("editorWorkspace").classList.toggle("hidden", tab !== "editor-view");
    const showFilters = tab === "editor-view" || tab === "admin-videos";
    $("filterChannel").classList.toggle("hidden", !showFilters);
    $("filterStatus").classList.toggle("hidden", !showFilters);
    renderAll();
  }

  function renderAdminDashboard() {
    const inEdit = videos.filter(v => v.status === "editing").length;
    const inReview = videos.filter(v => ["review", "adjustments"].includes(v.status)).length;
    const approved = videos.filter(v => v.status === "approved").length;
    const chNames = [...new Set([...KNOWN_CHANNELS.map(c => c.name), ...videos.map(v => v.channel_name).filter(Boolean)])];

    $("adminKpis").innerHTML = `
      <div class="kpi-card"><small>CANAIS ATIVOS</small><strong>${chNames.length}</strong></div>
      <div class="kpi-card"><small>EM EDIÇÃO</small><strong>${inEdit}</strong></div>
      <div class="kpi-card"><small>AGUARDANDO REVISÃO</small><strong>${inReview}</strong></div>
      <div class="kpi-card"><small>APROVADOS</small><strong>${approved}</strong></div>
    `;

    $("adminChannelsGrid").innerHTML = chNames.map(name => {
      const list = videos.filter(v => v.channel_name === name);
      const ed = list.filter(v => v.status === "editing").length;
      const rev = list.filter(v => ["review", "adjustments"].includes(v.status)).length;
      const meta = KNOWN_CHANNELS.find(c => c.name === name);
      return `<div class="channel-card" data-ch="${esc(name)}">
        <span class="eyebrow">${esc(meta?.language ? meta.language.toUpperCase() : "CANAL")}</span>
        <strong>${esc(name)}</strong>
        <span class="muted">${list.length} vídeo(s) • ${ed} em edição • ${rev} em revisão</span>
      </div>`;
    }).join("");

    $("adminChannelsGrid").querySelectorAll("[data-ch]").forEach(card => {
      card.onclick = () => {
        $("filterChannel").value = card.dataset.ch;
        $("filterStatus").value = "all";
        switchTab("admin-videos");
      };
    });
  }

  function renderAdminVideosTable() {
    const ch = $("filterChannel").value;
    const mode = $("filterStatus").value || "all";
    let list = videos.filter(v => !ch || v.channel_name === ch);
    if (mode === "queue") list = list.filter(v => ["scripting", "filming", "media", "editing", "adjustments"].includes(v.status));
    else if (mode === "editing") list = list.filter(v => v.status === "editing");
    else if (mode === "review") list = list.filter(v => ["review", "adjustments"].includes(v.status));
    else if (mode === "approved") list = list.filter(v => v.status === "approved");

    if (!list.length) {
      $("adminVideosTable").innerHTML = `<p class="empty-msg">Nenhum vídeo cadastrado neste filtro.</p>`;
      return;
    }

    $("adminVideosTable").innerHTML = `<table class="admin-table">
      <thead><tr><th>Canal</th><th>Título</th><th>Palavras</th><th>Etapa</th><th>Obs. Editor</th><th>Ações</th></tr></thead>
      <tbody>${list.map(v => {
        const words = (v.script || "").trim() ? v.script.trim().split(/\s+/).length : 0;
        return `<tr>
          <td><strong>${esc(v.channel_name)}</strong></td>
          <td>${esc(v.title)}</td>
          <td>${words}</td>
          <td>
            <select class="row-status" data-id="${esc(v.id)}">
              ${Object.entries(STATUS_MAP).map(([k, lbl]) => `<option value="${k}" ${v.status === k ? "selected" : ""}>${esc(lbl)}</option>`).join("")}
            </select>
          </td>
          <td class="muted">${esc(v.editor_comment || "—")}</td>
          <td>
            <div class="doc-actions">
              <button class="btn row-open" data-id="${esc(v.id)}" type="button">Abrir</button>
              <button class="btn btn-danger row-del" data-id="${esc(v.id)}" type="button">Excluir</button>
            </div>
          </td>
        </tr>`;
      }).join("")}</tbody>
    </table>`;

    $("adminVideosTable").querySelectorAll(".row-status").forEach(sel => {
      sel.onchange = async () => { await updateVideo(sel.dataset.id, { status: sel.value }); toast("Etapa atualizada!"); };
    });
    $("adminVideosTable").querySelectorAll(".row-open").forEach(btn => {
      btn.onclick = () => { selectedId = btn.dataset.id; switchTab("editor-view"); };
    });
    $("adminVideosTable").querySelectorAll(".row-del").forEach(btn => {
      btn.onclick = async () => {
        if (!confirm("Excluir este vídeo do painel online?")) return;
        await deleteVideo(btn.dataset.id);
        toast("Vídeo excluído!");
      };
    });
  }

  function renderEditorWorkspace() {
    const chSel = $("filterChannel");
    const stSel = $("filterStatus");
    const mode = stSel.value || "queue";
    let list = videos.filter(v => !chSel.value || v.channel_name === chSel.value);
    if (mode === "queue") list = list.filter(v => ["scripting", "filming", "media", "editing", "adjustments"].includes(v.status));
    else if (mode === "editing") list = list.filter(v => v.status === "editing");
    else if (mode === "review") list = list.filter(v => ["review", "adjustments"].includes(v.status));
    else if (mode === "approved") list = list.filter(v => v.status === "approved");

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
      b.onclick = () => { selectedId = b.dataset.id; renderEditorWorkspace(); };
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
        ${isAdmin ? `<button id="stApprovedBtn" class="btn" type="button">🚀 Aprovar</button><button id="edDeleteBtn" class="btn btn-danger" type="button">Excluir</button>` : ""}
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
    if (isAdmin) {
      $("stApprovedBtn").onclick = async () => { await updateVideo(sel.id, { status: "approved" }); toast("Vídeo Aprovado!"); };
      $("edDeleteBtn").onclick = async () => {
        if (!confirm("Excluir este vídeo?")) return;
        await deleteVideo(sel.id);
        toast("Vídeo excluído!");
      };
    }
    $("saveCommentBtn").onclick = async () => {
      await updateVideo(sel.id, { editor_comment: $("editorCommentInput").value.trim() });
      toast("Observação salva!");
    };
  }

  function renderAll() {
    const chSel = $("filterChannel");
    const curCh = chSel.value;
    const channels = [...new Set([...KNOWN_CHANNELS.map(c => c.name), ...videos.map(v => v.channel_name).filter(Boolean)])].sort();
    chSel.innerHTML = `<option value="">Todos os Canais</option>` + channels.map(c => `<option value="${esc(c)}">${esc(c)}</option>`).join("");
    if (curCh && channels.includes(curCh)) chSel.value = curCh;

    if (isAdmin) {
      if (activeTab === "admin-dashboard") renderAdminDashboard();
      else if (activeTab === "admin-videos") renderAdminVideosTable();
      else if (activeTab === "editor-view") renderEditorWorkspace();
    } else {
      renderEditorWorkspace();
    }
  }

  async function showApp() {
    const email = (session?.user?.email || "").toLowerCase();
    isAdmin = email === ADMIN_EMAIL;

    $("loginView").classList.add("hidden");
    $("appView").classList.remove("hidden");
    $("portalTitle").textContent = isAdmin ? "YT Organizer · Painel Geral (Admin)" : "Painel do Editor";
    $("userEmailLabel").textContent = `${email} (${isAdmin ? "Administrador" : "Editor"})`;
    $("adminNav").classList.toggle("hidden", !isAdmin);

    if (isAdmin) {
      $("filterStatus").value = "all";
      switchTab("admin-dashboard");
    } else {
      $("filterStatus").value = "queue";
      $("adminDashboardSection").classList.add("hidden");
      $("adminVideosSection").classList.add("hidden");
      $("adminSendSection").classList.add("hidden");
      $("editorWorkspace").classList.remove("hidden");
    }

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
    isAdmin = false;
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
    $("filterChannel").onchange = renderAll;
    $("filterStatus").onchange = renderAll;
    document.querySelectorAll(".nav-tab").forEach(btn => {
      btn.onclick = () => switchTab(btn.dataset.tab);
    });
    $("goSendBtn").onclick = () => switchTab("admin-send");

    $("sendFile").onchange = async e => {
      const file = e.target.files[0];
      if (!file) return;
      const lines = (await file.text()).replace(/\r/g, "").split("\n").map(l => l.trim()).filter(Boolean);
      if (lines.length) {
        $("sendTitle").value = lines[0];
        $("sendScript").value = lines.slice(1).join("\n\n");
      }
    };

    $("adminSendForm").onsubmit = async e => {
      e.preventDefault();
      $("sendSubmitBtn").disabled = true;
      try {
        const chName = $("sendChannel").value;
        const meta = KNOWN_CHANNELS.find(c => c.name === chName);
        const now = new Date().toISOString();
        const id = `ed_${Date.now()}_${Math.random().toString(16).slice(2, 8)}`;
        await createVideo({
          id,
          channel_name: chName,
          channel_language: meta?.language || "",
          title: $("sendTitle").value.trim(),
          script: $("sendScript").value.trim(),
          status: $("sendStatus").value,
          priority: $("sendPriority").value,
          notes: $("sendNotes").value.trim(),
          created_at: now,
          updated_at: now
        });
        $("adminSendForm").reset();
        toast("Vídeo enviado para o Painel do Editor!");
        switchTab("admin-videos");
      } catch (err) {
        toast("Erro: " + err.message);
      } finally {
        $("sendSubmitBtn").disabled = false;
      }
    };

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
