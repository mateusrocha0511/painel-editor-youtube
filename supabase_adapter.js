(() => {
  const cfg = window.SUPABASE_CONFIG || {};
  const ADMIN_EMAIL = "mateusmdk925@gmail.com";
  const STATUS_MAP = {
    scripting: "✏️ Roteiro",
    filming: "🎙️ Narração",
    media: "🎞️ Mídias",
    editing: "✂️ Em Edição",
    review: "✅ Em Revisão",
    adjustments: "🔄 Ajustes",
    approved: "🚀 Aprovado"
  };

  let session = null;
  try {
    const saved = JSON.parse(localStorage.getItem("yt_editor_session") || "null");
    if (saved?.access_token) session = saved;
  } catch {}

  let authResolve = null;
  const authPromise = new Promise(r => { authResolve = r; });

  const nativeFetch = window.fetch.bind(window);
  const $ = id => document.getElementById(id);
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  function jsonResp(data, status = 200) {
    return new Response(JSON.stringify(data), {
      status,
      headers: { "Content-Type": "application/json" }
    });
  }

  async function sbFetch(path, opts = {}) {
    const headers = {
      apikey: cfg.anonKey,
      "Content-Type": "application/json",
      ...(session?.access_token ? { Authorization: `Bearer ${session.access_token}` } : {}),
      ...(opts.headers || {})
    };
    const res = await nativeFetch(`${cfg.url.replace(/\/+$/, "")}${path}`, { ...opts, headers });
    const text = await res.text();
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch { data = text; }
    if (!res.ok) {
      if (res.status === 401) {
        localStorage.removeItem("yt_editor_session");
        session = null;
      }
      throw new Error((data && (data.error_description || data.msg || data.message || data.error)) || `Erro HTTP ${res.status}`);
    }
    return data;
  }

  async function syncScriptsToEditorVideos(stateObj) {
    const channels = stateObj.channels || [];
    const scripts = stateObj.scripts || [];
    const existing = await sbFetch("/rest/v1/editor_videos?select=id");
    const existingIds = new Set((existing || []).map(r => r.id));
    const currentIds = new Set(scripts.map(s => s.id));

    // Delete removed scripts from editor_videos
    for (const oldId of existingIds) {
      if (!currentIds.has(oldId)) {
        await sbFetch(`/rest/v1/editor_videos?id=eq.${encodeURIComponent(oldId)}`, { method: "DELETE" });
      }
    }

    if (scripts.length) {
      const rows = scripts.map(s => {
        const ch = channels.find(c => c.id === s.channelId);
        return {
          id: s.id,
          channel_name: ch ? ch.name : "Canal",
          channel_language: (ch && ch.language) || s.language || "",
          title: s.title || "",
          script: s.script || "",
          status: s.status || "editing",
          priority: s.priority || "normal",
          deadline: s.deadline || "",
          notes: s.description || "",
          audio_url: s.audioUrl || "",
          materials_url: s.materialsUrl || "",
          created_at: s.createdAt || new Date().toISOString(),
          updated_at: s.updatedAt || new Date().toISOString()
        };
      });
      await sbFetch("/rest/v1/editor_videos", {
        method: "POST",
        headers: { Prefer: "resolution=merge-duplicates" },
        body: JSON.stringify(rows)
      });
    }
  }

  async function getFullState() {
    const rows = await sbFetch("/rest/v1/organizer_state?id=eq.main&select=data,revision");
    const row = rows && rows[0];
    const st = (row && row.data) ? row.data : {
      channels: [], scripts: [], assets: [], team: [], settings: {}, rpmSettings: {}, alerts: [],
      snapshots: [], syncRuns: [], audit: [], youtubeVideos: []
    };
    st.revision = row ? row.revision : 1;

    // Merge any status or comment updates made by the editor in editor_videos
    try {
      const edRows = await sbFetch("/rest/v1/editor_videos?select=id,status,editor_comment,updated_at");
      const edMap = new Map((edRows || []).map(r => [r.id, r]));
      for (const s of (st.scripts || [])) {
        const ed = edMap.get(s.id);
        if (ed) {
          if (ed.status && ed.status !== s.status) s.status = ed.status;
          if (ed.editor_comment && ed.editor_comment !== (s.editorComment || "")) {
            s.editorComment = ed.editor_comment;
            if (!s.description) s.description = `Obs. Editor: ${ed.editor_comment}`;
          }
        }
      }
    } catch {}
    return st;
  }

  async function saveFullState(payload, expectedRev) {
    const rows = await sbFetch("/rest/v1/organizer_state?id=eq.main&select=revision");
    const currentRev = rows && rows[0] ? rows[0].revision : 0;
    const nextRev = currentRev + 1;
    await sbFetch("/rest/v1/organizer_state", {
      method: "POST",
      headers: { Prefer: "resolution=merge-duplicates" },
      body: JSON.stringify({
        id: "main",
        data: payload,
        revision: nextRev,
        updated_at: new Date().toISOString()
      })
    });
    await syncScriptsToEditorVideos(payload);
    return nextRev;
  }

  // Intercept /api/* calls from app.js
  window.fetch = async (input, options = {}) => {
    const url = typeof input === "string" ? input : input.url;
    if (!url || !url.startsWith("/api/")) {
      return nativeFetch(input, options);
    }
    const method = (options.method || "GET").toUpperCase();
    try {
      if (url === "/api/session") {
        await authPromise;
        return jsonResp({ setupRequired: false, authenticated: true, csrf: "supabase-cloud" });
      }
      if (url === "/api/status") {
        return jsonResp({
          qaMode: false, youtubeConfigured: false, youtubeKeySource: null,
          autoSync: false, requestLimit: 500, storage: "Supabase Nuvem 24h",
          role: "admin",
          automation: { preparation: false, tts: false, alignment: false, multimodal: false, render: false }
        });
      }
      if (url === "/api/state" && method === "GET") {
        return jsonResp(await getFullState());
      }
      if (url === "/api/state" && method === "PUT") {
        const body = JSON.parse(options.body || "{}");
        const rev = await saveFullState(body.state, body.revision);
        return jsonResp({ revision: rev });
      }
      if (url === "/api/export") {
        return jsonResp(await getFullState());
      }
      if (url === "/api/automation") {
        return jsonResp({ jobs: [] });
      }
      if (url === "/api/logout") {
        localStorage.removeItem("yt_editor_session");
        session = null;
        return jsonResp({ ok: true });
      }
      if (url === "/api/backup") {
        return jsonResp({ file: "supabase-cloud-backup.json" });
      }
      return jsonResp({ error: "Função disponível apenas no servidor local do seu PC." }, 400);
    } catch (err) {
      return jsonResp({ error: err.message || "Erro na nuvem" }, 500);
    }
  };

  // Isolated Editor-Only Portal (for non-admin accounts)
  async function bootEditorOnly() {
    document.querySelector(".app-container")?.classList.add("hidden");
    $("cloudLoginGate")?.classList.add("hidden");
    $("editorOnlyView")?.classList.remove("hidden");
    $("edOnlyEmail").textContent = session?.user?.email || "Editor";

    let edVideos = [];
    let edSelId = null;

    function edToast(msg) {
      const el = $("edOnlyToast");
      el.textContent = msg;
      el.classList.remove("hidden");
      setTimeout(() => el.classList.add("hidden"), 2500);
    }

    async function edLoad() {
      edVideos = await sbFetch("/rest/v1/editor_videos?select=*&order=updated_at.desc");
      edRender();
    }

    async function edUpdate(id, patch) {
      await sbFetch(`/rest/v1/editor_videos?id=eq.${encodeURIComponent(id)}`, {
        method: "PATCH",
        headers: { Prefer: "return=representation" },
        body: JSON.stringify({ ...patch, updated_at: new Date().toISOString() })
      });
      await edLoad();
    }

    function edRender() {
      const chSel = $("edOnlyChannel");
      const stSel = $("edOnlyStatus");
      const curCh = chSel.value;
      const chs = [...new Set(edVideos.map(v => v.channel_name).filter(Boolean))].sort();
      chSel.innerHTML = `<option value="">Todos os Canais</option>` + chs.map(c => `<option value="${esc(c)}">${esc(c)}</option>`).join("");
      if (curCh && chs.includes(curCh)) chSel.value = curCh;

      const mode = stSel.value || "queue";
      let list = edVideos.filter(v => !chSel.value || v.channel_name === chSel.value);
      if (mode === "queue") list = list.filter(v => ["scripting", "filming", "media", "editing", "adjustments"].includes(v.status));
      else if (mode === "editing") list = list.filter(v => v.status === "editing");
      else if (mode === "review") list = list.filter(v => ["review", "adjustments"].includes(v.status));

      const qEl = $("edOnlyQueue");
      const dEl = $("edOnlyDoc");
      if (!list.length) {
        qEl.innerHTML = `<p class="empty-msg">Nenhum vídeo nesta fila.</p>`;
        dEl.innerHTML = `<p class="empty-msg">Nenhum roteiro encontrado.</p>`;
        return;
      }
      if (!edSelId || !list.some(v => v.id === edSelId)) edSelId = list[0].id;

      qEl.innerHTML = list.map(v => {
        const w = (v.script || "").trim() ? v.script.trim().split(/\s+/).length : 0;
        return `<button type="button" class="editor-queue-item ${v.id === edSelId ? "active" : ""}" data-id="${esc(v.id)}">
          <div class="editor-queue-meta"><span>${esc(v.channel_name)}</span><span>${esc(STATUS_MAP[v.status] || v.status)}</span></div>
          <span class="editor-queue-title">${esc(v.title)}</span>
          <div class="editor-queue-meta"><span>${w} palavras</span><span>${v.deadline ? "Prazo: " + esc(v.deadline) : ""}</span></div>
        </button>`;
      }).join("");
      qEl.querySelectorAll("[data-id]").forEach(b => { b.onclick = () => { edSelId = b.dataset.id; edRender(); }; });

      const sel = list.find(v => v.id === edSelId) || list[0];
      const w = (sel.script || "").trim() ? sel.script.trim().split(/\s+/).length : 0;
      const est = w ? `~${Math.max(1, Math.round(w / 135))} min` : "—";
      dEl.innerHTML = `
        <div class="editor-doc-header">
          <div>
            <span class="eyebrow">${esc(sel.channel_name)} · ${esc(STATUS_MAP[sel.status] || sel.status)} · ${w} palavras (${est})</span>
            <h2 class="editor-doc-title">${esc(sel.title)}</h2>
            ${sel.notes ? `<p class="muted">Obs: ${esc(sel.notes)}</p>` : ""}
          </div>
          <div class="header-actions">
            <button id="eoCopyTitle" class="btn btn-secondary" type="button">Copiar Título</button>
            <button id="eoCopyScript" class="btn btn-primary" type="button">Copiar Roteiro</button>
            <button id="eoDownloadTxt" class="btn btn-secondary" type="button">Baixar .TXT</button>
          </div>
        </div>
        <div class="editor-doc-actions">
          <button id="eoEditing" class="btn btn-secondary" type="button">✂️ Em Edição</button>
          <button id="eoReview" class="btn btn-primary" type="button">✅ Enviar p/ Revisão</button>
          ${sel.audio_url ? `<a class="btn btn-secondary" href="${esc(sel.audio_url)}" target="_blank" rel="noopener">Abrir Áudio</a>` : ""}
          ${sel.materials_url ? `<a class="btn btn-secondary" href="${esc(sel.materials_url)}" target="_blank" rel="noopener">Materiais / Drive</a>` : ""}
        </div>
        <div class="editor-doc-body">${esc(sel.script || "(Sem roteiro)")}</div>
        <div class="comment-box" style="margin-top:14px;display:flex;gap:10px;align-items:flex-end">
          <textarea id="eoComment" rows="2" style="flex:1" placeholder="Observação ou dúvida do editor...">${esc(sel.editor_comment || "")}</textarea>
          <button id="eoSaveComment" class="btn btn-secondary" type="button">Salvar Observação</button>
        </div>
      `;
      $("eoCopyTitle").onclick = async () => { await navigator.clipboard.writeText(sel.title || ""); edToast("Título copiado!"); };
      $("eoCopyScript").onclick = async () => { await navigator.clipboard.writeText(sel.script || ""); edToast("Roteiro copiado!"); };
      $("eoDownloadTxt").onclick = () => {
        const blob = new Blob([`${sel.title}\n\n${sel.script || ""}`], { type: "text/plain;charset=utf-8" });
        const a = document.createElement("a");
        a.href = URL.createObjectURL(blob);
        a.download = `${(sel.title || "roteiro").replace(/[^a-zA-Z0-9À-ÿ _-]+/g, "").slice(0, 60)}.txt`;
        a.click();
      };
      $("eoEditing").onclick = async () => { await edUpdate(sel.id, { status: "editing" }); edToast("Marcado como Em Edição"); };
      $("eoReview").onclick = async () => { await edUpdate(sel.id, { status: "review" }); edToast("Enviado para Revisão!"); };
      $("eoSaveComment").onclick = async () => { await edUpdate(sel.id, { editor_comment: $("eoComment").value.trim() }); edToast("Observação salva!"); };
    }

    $("edOnlyChannel").onchange = edRender;
    $("edOnlyStatus").onchange = edRender;
    $("edOnlyRefresh").onclick = () => edLoad().then(() => edToast("Atualizado!"));
    $("edOnlyLogout").onclick = () => { localStorage.removeItem("yt_editor_session"); location.reload(); };
    try {
      await edLoad();
    } catch {
      localStorage.removeItem("yt_editor_session");
      location.reload();
    }
  }

  function startSession() {
    const email = (session?.user?.email || "").toLowerCase();
    if (email === ADMIN_EMAIL) {
      $("cloudLoginGate")?.classList.add("hidden");
      $("editorOnlyView")?.classList.add("hidden");
      document.querySelector(".app-container")?.classList.remove("hidden");
      authResolve();
    } else {
      bootEditorOnly();
    }
  }

  document.addEventListener("DOMContentLoaded", () => {
    const form = $("cloudLoginForm");
    if (form) {
      form.onsubmit = async e => {
        e.preventDefault();
        $("cloudLoginError").textContent = "";
        $("cloudLoginBtn").disabled = true;
        try {
          const data = await sbFetch("/auth/v1/token?grant_type=password", {
            method: "POST",
            body: JSON.stringify({
              email: $("cloudLoginEmail").value.trim(),
              password: $("cloudLoginPassword").value
            })
          });
          session = data;
          localStorage.setItem("yt_editor_session", JSON.stringify(session));
          startSession();
        } catch (err) {
          $("cloudLoginError").textContent = err.message;
        } finally {
          $("cloudLoginBtn").disabled = false;
        }
      };
    }
    if (session?.access_token) {
      startSession();
    }
  });
})();
