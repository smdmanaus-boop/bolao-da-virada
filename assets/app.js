/* Bolão da Virada — app estático para GitHub Pages.
   Banco de dados oficial: data/apostas.json no próprio repositório (lido por todos,
   gravado pelo organizador via API do GitHub). Banco local: localStorage do navegador. */
(() => {
  "use strict";

  // ---------- Regras da Mega-Sena ----------
  const MENOR = 1, MAIOR = 60, NUMS_POR_APOSTA = 6;

  // ---------- Config / repositório ----------
  const CFG = Object.assign({ owner: "", repo: "", branch: "main", arquivo: "data/apostas.json", whatsappOrganizador: "" }, window.BOLAO_CONFIG || {});
  if (!CFG.owner && location.hostname.endsWith(".github.io")) {
    CFG.owner = location.hostname.split(".")[0];
    const seg = location.pathname.split("/").filter(Boolean)[0];
    CFG.repo = CFG.repo || seg || `${CFG.owner}.github.io`;
  }
  const temRepo = () => !!(CFG.owner && CFG.repo);
  const API = () => `https://api.github.com/repos/${CFG.owner}/${CFG.repo}`;

  // ---------- Banco local ----------
  const LS = {
    get(k, d) { try { const v = localStorage.getItem("bolao." + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
    set(k, v) { localStorage.setItem("bolao." + k, JSON.stringify(v)); },
    del(k) { localStorage.removeItem("bolao." + k); }
  };

  const DB_VAZIO = () => ({
    versao: 1,
    config: { titulo: "Bolão da Virada 2026", valorAposta: 6, apostasPorParticipante: 8, prazo: "" },
    participantes: [], atualizadoEm: null
  });

  let oficial = LS.get("cacheOficial", DB_VAZIO());
  let fonteOficial = "cache";
  let pendentes = LS.get("pendentes", []); // registrados neste aparelho e ainda não no banco oficial
  let token = LS.get("token", "");

  const qtdApostas = () => Math.max(1, Number(oficial.config.apostasPorParticipante) || 8);
  const valorAposta = () => Number(oficial.config.valorAposta) || 0;

  // ---------- Utilidades ----------
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const pad = n => String(n).padStart(2, "0");
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const brl = v => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
  const dataBR = iso => iso ? new Date(iso).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" }) : "—";
  const normNome = s => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
  const PARTICULAS = new Set(["da", "de", "do", "das", "dos", "e", "di", "du", "van", "von"]);
  const limpaNome = s => s.replace(/\s+/g, " ").trim().split(" ").map((w, i) =>
    i > 0 && PARTICULAS.has(w.toLowerCase()) ? w.toLowerCase()
      : w.toLowerCase().replace(/(^|['-])(\p{L})/gu, (m, a, b) => a + b.toUpperCase())).join(" ");
  const novoId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  const ordena = a => [...a].sort((x, y) => x - y);
  const chaveAposta = a => ordena(a).join("-");
  const bolinhas = (a, acertos = [], mini = false) =>
    `<div class="bolinhas">${a.map(n => `<span class="bolinha${mini ? " mini" : ""}${acertos.includes(n) ? " acerto" : ""}">${pad(n)}</span>`).join("")}</div>`;

  function toast(msg, ms = 2800) {
    const t = $("#toast"); t.textContent = msg; t.hidden = false;
    clearTimeout(toast._t); toast._t = setTimeout(() => (t.hidden = true), ms);
  }

  function b64e(str) { return btoa(unescape(encodeURIComponent(str))); }
  function b64d(b64) { return decodeURIComponent(escape(atob(b64.replace(/\s/g, "")))); }
  const b64url = s => b64e(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  const deb64url = s => b64d(s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4));
  function hash(s) { let h = 2166136261; for (const c of s) { h ^= c.codePointAt(0); h = Math.imul(h, 16777619); } return (h >>> 0).toString(36); }

  function validaAposta(a) {
    return Array.isArray(a) && a.length === NUMS_POR_APOSTA && new Set(a).size === NUMS_POR_APOSTA &&
      a.every(n => Number.isInteger(n) && n >= MENOR && n <= MAIOR);
  }
  function validaParticipante(p) {
    return p && typeof p.id === "string" && typeof p.nome === "string" && p.nome.trim().length >= 5 &&
      Array.isArray(p.apostas) && p.apostas.length >= 1 && p.apostas.every(validaAposta);
  }
  function prazoEncerrado() {
    const p = oficial.config.prazo; return p ? Date.now() > new Date(p).getTime() : false;
  }

  // ---------- Banco oficial (GitHub) ----------
  function headers(auth = true) {
    const h = { Accept: "application/vnd.github+json" };
    if (auth && token) h.Authorization = "Bearer " + token;
    return h;
  }

  async function lerOficialRemoto() {
    if (temRepo()) {
      const r = await fetch(`${API()}/contents/${CFG.arquivo}?ref=${CFG.branch}&t=${Date.now()}`, { headers: headers(), cache: "no-store" });
      if (r.status === 404) return { db: DB_VAZIO(), sha: null };
      if (r.ok) { const j = await r.json(); return { db: JSON.parse(b64d(j.content)), sha: j.sha }; }
      if (!token) { /* limite da API sem token: cai para o arquivo publicado */ }
      else throw new Error(`GitHub respondeu ${r.status}`);
    }
    const r2 = await fetch(`${CFG.arquivo}?t=${Date.now()}`, { cache: "no-store" });
    if (!r2.ok) throw new Error("Não foi possível ler o banco de dados");
    return { db: await r2.json(), sha: null };
  }

  async function carregarOficial() {
    try {
      const { db } = await lerOficialRemoto();
      oficial = Object.assign(DB_VAZIO(), db);
      oficial.config = Object.assign(DB_VAZIO().config, db.config || {});
      fonteOficial = "online";
      LS.set("cacheOficial", oficial);
      // remove dos pendentes o que já entrou no oficial
      const ids = new Set(oficial.participantes.map(p => p.id));
      const antes = pendentes.length;
      pendentes = pendentes.filter(p => !ids.has(p.id));
      if (pendentes.length !== antes) LS.set("pendentes", pendentes);
    } catch (e) {
      fonteOficial = "cache";
      console.warn(e);
    }
    aplicarConfig();
    renderParticipantes();
    if (!$("#admin-painel").hidden) renderAdmin();
  }

  // lê a versão mais nova, aplica a alteração e grava (com nova tentativa em caso de conflito)
  async function mutarOficial(fn, mensagem) {
    if (!token || !temRepo()) throw new Error("Organizador não conectado ao GitHub");
    for (let tentativa = 0; tentativa < 3; tentativa++) {
      const { db, sha } = await lerOficialRemoto();
      const novo = Object.assign(DB_VAZIO(), db);
      novo.config = Object.assign(DB_VAZIO().config, db.config || {});
      const resultado = fn(novo);
      novo.atualizadoEm = new Date().toISOString();
      const corpo = { message: mensagem, content: b64e(JSON.stringify(novo, null, 2) + "\n"), branch: CFG.branch };
      if (sha) corpo.sha = sha;
      const r = await fetch(`${API()}/contents/${CFG.arquivo}`, { method: "PUT", headers: { ...headers(), "Content-Type": "application/json" }, body: JSON.stringify(corpo) });
      if (r.ok) {
        oficial = novo; fonteOficial = "online"; LS.set("cacheOficial", oficial);
        aplicarConfig(); renderParticipantes(); if (!$("#admin-painel").hidden) renderAdmin();
        return resultado;
      }
      if (r.status !== 409 && r.status !== 422) {
        const j = await r.json().catch(() => ({}));
        throw new Error(`GitHub recusou a gravação (${r.status}${j.message ? ": " + j.message : ""})`);
      }
    }
    throw new Error("Conflito ao gravar; tente novamente");
  }

  function nomeJaExiste(nome, ignorarId) {
    const n = normNome(nome);
    return [...oficial.participantes, ...pendentes].some(p => p.id !== ignorarId && normNome(p.nome) === n);
  }

  // ---------- Código de envio ----------
  function gerarCodigo(p) {
    const payload = b64url(JSON.stringify({ i: p.id, n: p.nome, t: p.criadoEm, a: p.apostas }));
    return `BOLAO1:${payload}.${hash(payload)}`;
  }
  function lerCodigos(texto) {
    const achados = texto.match(/BOLAO1:[A-Za-z0-9_-]+\.[a-z0-9]+/g) || [];
    const ok = [], ruins = [];
    for (const c of achados) {
      const [payload, h] = c.slice(7).split(".");
      try {
        if (hash(payload) !== h) throw 0;
        const o = JSON.parse(deb64url(payload));
        const p = { id: o.i, nome: limpaNome(o.n), criadoEm: o.t, apostas: o.a.map(ordena), pago: false };
        if (!validaParticipante(p)) throw 0;
        ok.push(p);
      } catch { ruins.push(c.slice(0, 20) + "…"); }
    }
    return { ok, ruins };
  }

  // ---------- Abas ----------
  function irPara(aba) {
    $$(".aba").forEach(b => b.classList.toggle("ativa", b.dataset.aba === aba));
    $$(".painel").forEach(p => p.classList.toggle("ativo", p.id === "aba-" + aba));
    if (aba === "participantes") carregarOficial();
  }
  $$(".aba").forEach(b => b.addEventListener("click", () => irPara(b.dataset.aba)));

  function aplicarConfig() {
    const t = oficial.config.titulo || "Bolão da Virada";
    $("#titulo").textContent = t; document.title = t;
    $$(".n-apostas").forEach(e => (e.textContent = qtdApostas()));
    if (prazoEncerrado() && !$("#passo-nome").hidden) {
      $("#erro-nome").textContent = `As apostas foram encerradas em ${dataBR(oficial.config.prazo)}.`;
      $("#erro-nome").hidden = false;
    }
  }

  // ======================================================
  // APOSTAR
  // ======================================================
  let rasc = LS.get("rascunho", null); // { nome, apostas: [[...]], atual }

  function mostrarPasso(p) {
    ["nome", "numeros", "comprovante"].forEach(x => ($("#passo-" + x).hidden = x !== p));
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  $("#form-nome").addEventListener("submit", e => {
    e.preventDefault();
    const erro = $("#erro-nome");
    const nome = limpaNome($("#nome").value);
    const palavras = nome.split(" ").filter(w => w.length >= 2);
    erro.hidden = true;
    if (prazoEncerrado()) { erro.textContent = `As apostas foram encerradas em ${dataBR(oficial.config.prazo)}.`; erro.hidden = false; return; }
    if (!/^[\p{L}][\p{L}' .-]+$/u.test(nome) || palavras.length < 2) {
      erro.textContent = "Digite seu nome completo (nome e sobrenome), só com letras."; erro.hidden = false; return;
    }
    if (nomeJaExiste(nome)) {
      erro.textContent = "Já existe um participante com esse nome. Se for outra pessoa, inclua o nome do meio ou o último sobrenome."; erro.hidden = false; return;
    }
    if (!rasc || normNome(rasc.nome) !== normNome(nome)) rasc = { nome, apostas: Array.from({ length: qtdApostas() }, () => []), atual: 0 };
    rasc.nome = nome;
    salvarRasc();
    abrirVolante();
  });

  function salvarRasc() { LS.set("rascunho", rasc); }

  function abrirVolante() {
    // ajusta ao número de apostas configurado
    while (rasc.apostas.length < qtdApostas()) rasc.apostas.push([]);
    rasc.apostas.length = qtdApostas();
    $("#nome-atual").textContent = rasc.nome;
    montarVolante();
    renderApostar();
    mostrarPasso("numeros");
  }

  function montarVolante() {
    const v = $("#volante"); if (v.childElementCount) return;
    for (let n = MENOR; n <= MAIOR; n++) {
      const b = document.createElement("button");
      b.type = "button"; b.className = "num"; b.textContent = pad(n); b.dataset.n = n;
      b.setAttribute("aria-pressed", "false");
      b.addEventListener("click", () => alternar(n));
      v.appendChild(b);
    }
  }

  function alternar(n) {
    const a = rasc.apostas[rasc.atual];
    const i = a.indexOf(n);
    if (i >= 0) a.splice(i, 1);
    else if (a.length < NUMS_POR_APOSTA) a.push(n);
    else { toast("Cada aposta tem exatamente 6 números. Desmarque um para trocar."); return; }
    salvarRasc(); renderApostar();
    if (a.length === NUMS_POR_APOSTA) toast(`Aposta ${rasc.atual + 1} completa!`, 1500);
  }

  function surpresinha() {
    const s = new Set();
    while (s.size < NUMS_POR_APOSTA) s.add(MENOR + Math.floor(Math.random() * (MAIOR - MENOR + 1)));
    return [...s];
  }

  function duplicadas() {
    const vistos = new Map(), dup = [];
    rasc.apostas.forEach((a, i) => {
      if (a.length !== NUMS_POR_APOSTA) return;
      const k = chaveAposta(a);
      if (vistos.has(k)) dup.push([vistos.get(k) + 1, i + 1]); else vistos.set(k, i);
    });
    return dup;
  }

  function renderApostar() {
    const a = rasc.apostas[rasc.atual];
    const cheia = a.length === NUMS_POR_APOSTA;
    $("#aposta-num").textContent = rasc.atual + 1;
    $$("#volante .num").forEach(b => {
      const n = +b.dataset.n, sel = a.includes(n);
      b.classList.toggle("sel", sel);
      b.classList.toggle("bloq", cheia && !sel);
      b.setAttribute("aria-pressed", sel);
    });
    const ord = ordena(a);
    $("#selecionados").innerHTML = `<div class="bolinhas">${Array.from({ length: NUMS_POR_APOSTA }, (_, i) =>
      ord[i] ? `<span class="bolinha">${pad(ord[i])}</span>` : `<span class="bolinha vazia">·</span>`).join("")}</div>`;
    $("#dica-volante").textContent = cheia ? "Aposta completa. Toque num número marcado para trocá-lo."
      : `Escolha mais ${NUMS_POR_APOSTA - a.length} número${NUMS_POR_APOSTA - a.length > 1 ? "s" : ""} (de 01 a 60).`;

    $("#lista-apostas").innerHTML = rasc.apostas.map((ap, i) => `
      <li data-i="${i}" class="${i === rasc.atual ? "atual" : ""}">
        <span class="idx">${i + 1}</span>
        <div class="bolinhas">${Array.from({ length: NUMS_POR_APOSTA }, (_, k) => {
          const o = ordena(ap); return o[k] ? `<span class="bolinha mini">${pad(o[k])}</span>` : `<span class="bolinha mini vazia"></span>`; }).join("")}</div>
        ${ap.length === NUMS_POR_APOSTA ? '<span class="ok">✓</span>' : ""}
      </li>`).join("");
    $$("#lista-apostas li").forEach(li => li.addEventListener("click", () => { rasc.atual = +li.dataset.i; salvarRasc(); renderApostar(); }));

    const completas = rasc.apostas.filter(x => x.length === NUMS_POR_APOSTA).length;
    const total = rasc.apostas.length;
    $("#progresso-txt").textContent = `${completas} de ${total} apostas completas`;
    $("#progresso-barra").style.width = (completas / total * 100) + "%";
    $("#btn-anterior").disabled = rasc.atual === 0;
    $("#btn-proxima").textContent = rasc.atual === total - 1 ? "Revisar" : "Próxima aposta →";

    const dup = duplicadas();
    $("#aviso-duplicada").hidden = !dup.length;
    $("#aviso-duplicada").textContent = dup.map(([x, y]) => `As apostas ${x} e ${y} são iguais.`).join(" ") + (dup.length ? " Troque algum número." : "");
    $("#btn-confirmar").disabled = completas < total || dup.length > 0;
  }

  $("#btn-surpresinha").addEventListener("click", () => { rasc.apostas[rasc.atual] = surpresinha(); salvarRasc(); renderApostar(); });
  $("#btn-limpar").addEventListener("click", () => { rasc.apostas[rasc.atual] = []; salvarRasc(); renderApostar(); });
  $("#btn-anterior").addEventListener("click", () => { if (rasc.atual > 0) { rasc.atual--; salvarRasc(); renderApostar(); } });
  $("#btn-proxima").addEventListener("click", () => {
    if (rasc.atual < rasc.apostas.length - 1) { rasc.atual++; salvarRasc(); renderApostar(); }
    else $("#btn-confirmar").scrollIntoView({ behavior: "smooth", block: "center" });
  });
  $("#btn-surpresinha-todas").addEventListener("click", () => {
    rasc.apostas = rasc.apostas.map(a => a.length === NUMS_POR_APOSTA ? a : surpresinha());
    salvarRasc(); renderApostar();
  });
  $("#trocar-nome").addEventListener("click", () => { $("#nome").value = rasc.nome; mostrarPasso("nome"); });

  $("#btn-confirmar").addEventListener("click", async () => {
    if (nomeJaExiste(rasc.nome)) { toast("Esse nome já foi registrado."); return; }
    const p = { id: novoId(), nome: rasc.nome, criadoEm: new Date().toISOString(), apostas: rasc.apostas.map(ordena), pago: false };
    if (!validaParticipante(p)) { toast("Há apostas incompletas."); return; }
    const btn = $("#btn-confirmar"); btn.disabled = true; btn.textContent = "Registrando…";

    // grava primeiro no banco local (não se perde)
    pendentes.push(p); LS.set("pendentes", pendentes);
    rasc = null; LS.del("rascunho");

    $("#comprovante").innerHTML = `
      <p style="text-align:center"><strong>${esc(p.nome)}</strong><br><span class="status">${dataBR(p.criadoEm)} · protocolo ${p.id.toUpperCase()}</span></p>
      ${p.apostas.map((a, i) => `<div class="comp-aposta"><span class="idx">${i + 1}.</span>${bolinhas(a, [], true)}</div>`).join("")}
      <p class="status" style="text-align:center">Cota: ${brl(p.apostas.length * valorAposta())}</p>`;
    $("#envio-manual").hidden = true;
    $("#envio-status").className = "status"; $("#envio-status").textContent = "";

    let gravado = false;
    if (token && temRepo()) {
      $("#envio-status").textContent = "Gravando no banco de dados oficial…";
      try {
        await mutarOficial(db => {
          if (db.participantes.some(x => normNome(x.nome) === normNome(p.nome))) throw new Error("Nome já registrado no banco oficial");
          db.participantes.push(p);
        }, `Apostas de ${p.nome}`);
        pendentes = pendentes.filter(x => x.id !== p.id); LS.set("pendentes", pendentes);
        gravado = true;
        $("#envio-status").className = "status ok"; $("#envio-status").textContent = "✓ Gravado no banco de dados oficial do bolão.";
      } catch (e) {
        $("#envio-status").className = "status falha"; $("#envio-status").textContent = "Não gravou online (" + e.message + "). Use o código abaixo.";
      }
    }
    if (!gravado) {
      const cod = gerarCodigo(p);
      $("#codigo-envio").value = cod;
      const txt = `*${oficial.config.titulo}*\nParticipante: ${p.nome}\n` +
        p.apostas.map((a, i) => `${i + 1}) ${a.map(pad).join(" ")}`).join("\n") + `\n\nCódigo para o organizador:\n${cod}`;
      $("#btn-whatsapp").href = `https://wa.me/${CFG.whatsappOrganizador || ""}?text=${encodeURIComponent(txt)}`;
      $("#envio-manual").hidden = false;
      if (!$("#envio-status").textContent) $("#envio-status").textContent = "Suas apostas estão salvas neste aparelho. Falta só enviar ao organizador:";
    }
    btn.textContent = "Confirmar e registrar";
    renderParticipantes();
    mostrarPasso("comprovante");
  });

  $("#btn-copiar").addEventListener("click", async () => {
    const t = $("#codigo-envio");
    try { await navigator.clipboard.writeText(t.value); } catch { t.select(); document.execCommand("copy"); }
    toast("Código copiado!");
  });
  $("#btn-novo").addEventListener("click", () => { $("#nome").value = ""; mostrarPasso("nome"); $("#nome").focus(); });

  // ======================================================
  // PARTICIPANTES
  // ======================================================
  function renderParticipantes() {
    const lista = [...oficial.participantes.map(p => ({ ...p, _local: false })), ...pendentes.map(p => ({ ...p, _local: true }))];
    const n = oficial.participantes.length;
    const apostas = oficial.participantes.reduce((s, p) => s + p.apostas.length, 0);
    const pagos = oficial.participantes.filter(p => p.pago);
    const arrec = pagos.reduce((s, p) => s + p.apostas.length * valorAposta(), 0);
    $("#resumo").innerHTML = `
      <div class="kpi"><b>${n}</b><span>participantes (cotas)</span></div>
      <div class="kpi"><b>${apostas}</b><span>apostas de 6 números</span></div>
      <div class="kpi"><b>${brl(apostas * valorAposta())}</b><span>valor total do bolão</span></div>
      <div class="kpi"><b>${brl(arrec)}</b><span>já pago (${pagos.length} de ${n})</span></div>
      <div class="kpi"><b>${n ? (100 / n).toLocaleString("pt-BR", { maximumFractionDigits: 2 }) + "%" : "—"}</b><span>do prêmio por cota</span></div>`;
    $("#fonte-dados").textContent = fonteOficial === "online"
      ? (oficial.atualizadoEm ? `Banco oficial atualizado em ${dataBR(oficial.atualizadoEm)}` : "Banco oficial conectado (nenhuma aposta gravada ainda)")
      : "Mostrando a última cópia salva neste aparelho";

    const q = normNome($("#busca").value || "");
    const filtrada = lista.filter(p => !q || normNome(p.nome).includes(q)).sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
    $("#lista-participantes").innerHTML = filtrada.length ? filtrada.map(p => `
      <details class="part">
        <summary>
          <span class="nm">${esc(p.nome)}</span>
          ${p._local ? '<span class="selo local">aguardando organizador</span>' : p.pago ? '<span class="selo pago">cota paga</span>' : '<span class="selo pend">pagamento pendente</span>'}
          <span class="data">${dataBR(p.criadoEm)}</span>
        </summary>
        <div class="corpo">${p.apostas.map((a, i) => `<div class="comp-aposta"><span class="idx">${i + 1}.</span>${bolinhas(a, [], true)}</div>`).join("")}</div>
      </details>`).join("") : `<p class="vazio">${q ? "Ninguém encontrado com esse nome." : "Nenhum participante registrado ainda."}</p>`;
  }
  $("#busca").addEventListener("input", renderParticipantes);

  // ======================================================
  // ADMIN
  // ======================================================
  async function entrarAdmin(t) {
    const msg = $("#admin-msg");
    if (!temRepo()) { msg.className = "status falha"; msg.textContent = "Repositório não identificado. Abra pelo endereço do GitHub Pages ou preencha assets/config.js."; return false; }
    msg.className = "status"; msg.textContent = "Verificando token…";
    try {
      const r = await fetch(API(), { headers: { Accept: "application/vnd.github+json", Authorization: "Bearer " + t } });
      const j = await r.json();
      if (!r.ok) throw new Error(j.message || r.status);
      if (!(j.permissions && (j.permissions.push || j.permissions.admin))) throw new Error("o token não tem permissão de escrita neste repositório");
      token = t; LS.set("token", t);
      $("#admin-login").hidden = true; $("#admin-painel").hidden = false;
      $("#admin-quem").textContent = `✓ Conectado ao repositório ${CFG.owner}/${CFG.repo}`;
      await carregarOficial(); renderAdmin();
      return true;
    } catch (e) {
      msg.className = "status falha"; msg.textContent = "Não foi possível entrar: " + e.message; return false;
    }
  }
  $("#btn-entrar").addEventListener("click", () => entrarAdmin($("#token").value.trim()));
  $("#btn-sair").addEventListener("click", () => {
    token = ""; LS.del("token"); $("#token").value = "";
    $("#admin-login").hidden = false; $("#admin-painel").hidden = true; $("#admin-msg").textContent = "";
  });

  function renderAdmin() {
    const c = oficial.config;
    $("#cfg-titulo").value = c.titulo || "";
    $("#cfg-valor").value = c.valorAposta;
    $("#cfg-qtd").value = c.apostasPorParticipante;
    $("#cfg-prazo").value = c.prazo ? toLocalInput(c.prazo) : "";

    const ps = [...oficial.participantes].sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
    $("#admin-tabela").innerHTML = ps.length ? `<div class="tabela-scroll"><table>
      <thead><tr><th>Participante</th><th>Registrado</th><th>Apostas</th><th>Valor da cota</th><th>Pago?</th><th></th></tr></thead>
      <tbody>${ps.map(p => `<tr>
        <td><strong>${esc(p.nome)}</strong></td>
        <td>${dataBR(p.criadoEm)}</td>
        <td>${p.apostas.length}</td>
        <td>${brl(p.apostas.length * valorAposta())}</td>
        <td><label style="margin:0;font-weight:400"><input type="checkbox" data-pago="${p.id}" ${p.pago ? "checked" : ""}> ${p.pago ? "Pago" : "Pendente"}</label></td>
        <td><button class="btn pequeno perigo" data-del="${p.id}">Excluir</button></td>
      </tr>`).join("")}</tbody></table></div>` : '<p class="vazio">Nenhum participante no banco oficial.</p>';

    $$("[data-pago]").forEach(cb => cb.addEventListener("change", async () => {
      const id = cb.dataset.pago, val = cb.checked; cb.disabled = true;
      try {
        await mutarOficial(db => { const p = db.participantes.find(x => x.id === id); if (p) { p.pago = val; p.pagoEm = val ? new Date().toISOString() : null; } },
          `Pagamento ${val ? "confirmado" : "desmarcado"}: ${oficial.participantes.find(x => x.id === id)?.nome || id}`);
        toast(val ? "Pagamento registrado." : "Pagamento desmarcado.");
      } catch (e) { toast(e.message); cb.checked = !val; cb.disabled = false; }
    }));
    $$("[data-del]").forEach(b => b.addEventListener("click", async () => {
      const p = oficial.participantes.find(x => x.id === b.dataset.del);
      if (!p || !confirm(`Excluir ${p.nome} e suas ${p.apostas.length} apostas do bolão?`)) return;
      b.disabled = true;
      try { await mutarOficial(db => { db.participantes = db.participantes.filter(x => x.id !== p.id); }, `Exclui ${p.nome}`); toast("Participante excluído."); }
      catch (e) { toast(e.message); b.disabled = false; }
    }));
  }

  function toLocalInput(iso) {
    const d = new Date(iso); d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
    return d.toISOString().slice(0, 16);
  }

  $("#btn-salvar-cfg").addEventListener("click", async () => {
    const nova = {
      titulo: $("#cfg-titulo").value.trim() || "Bolão da Virada",
      valorAposta: Number($("#cfg-valor").value) || 0,
      apostasPorParticipante: Math.min(20, Math.max(1, parseInt($("#cfg-qtd").value) || 8)),
      prazo: $("#cfg-prazo").value ? new Date($("#cfg-prazo").value).toISOString() : ""
    };
    try { await mutarOficial(db => { db.config = Object.assign(db.config, nova); }, "Atualiza configurações"); toast("Configurações salvas."); }
    catch (e) { toast(e.message); }
  });

  $("#btn-importar").addEventListener("click", async () => {
    const msg = $("#import-msg");
    const { ok, ruins } = lerCodigos($("#codigos-import").value);
    if (!ok.length) { msg.className = "status falha"; msg.textContent = ruins.length ? "Código(s) inválido(s) ou incompleto(s)." : "Nenhum código encontrado."; return; }
    msg.className = "status"; msg.textContent = "Gravando…";
    try {
      const rel = await mutarOficial(db => {
        const r = { add: [], dup: [] };
        for (const p of ok) {
          if (db.participantes.some(x => x.id === p.id || normNome(x.nome) === normNome(p.nome))) r.dup.push(p.nome);
          else { db.participantes.push(p); r.add.push(p.nome); }
        }
        if (!r.add.length) throw Object.assign(new Error("Todos já estavam registrados: " + r.dup.join(", ")), { semMudanca: true });
        return r;
      }, `Importa apostas: ${ok.map(p => p.nome).join(", ")}`);
      msg.className = "status ok";
      msg.textContent = `✓ ${rel.add.length} importado(s): ${rel.add.join(", ")}.` + (rel.dup.length ? ` Já existiam: ${rel.dup.join(", ")}.` : "") + (ruins.length ? ` ${ruins.length} código(s) inválido(s).` : "");
      $("#codigos-import").value = "";
    } catch (e) { msg.className = "status falha"; msg.textContent = e.message; }
  });

  // resultado
  $("#resultado-inputs").innerHTML = Array.from({ length: 6 }, (_, i) => `<input type="number" min="1" max="60" aria-label="Dezena ${i + 1}" data-r="${i}">`).join("");
  $("#btn-conferir").addEventListener("click", () => {
    const sorteados = $$("[data-r]").map(i => parseInt(i.value)).filter(n => n >= MENOR && n <= MAIOR);
    const saida = $("#resultado-saida");
    if (sorteados.length !== 6 || new Set(sorteados).size !== 6) { saida.innerHTML = '<p class="erro">Informe 6 dezenas diferentes, de 01 a 60.</p>'; return; }
    const linhas = [];
    for (const p of oficial.participantes) p.apostas.forEach((a, i) => {
      const ac = a.filter(n => sorteados.includes(n));
      linhas.push({ nome: p.nome, i: i + 1, a, ac });
    });
    linhas.sort((x, y) => y.ac.length - x.ac.length || x.nome.localeCompare(y.nome, "pt-BR"));
    const cont = k => linhas.filter(l => l.ac.length === k).length;
    const nomeFaixa = { 6: "SENA", 5: "QUINA", 4: "QUADRA" };
    saida.innerHTML = `
      <div class="resumo" style="margin-top:14px">
        <div class="kpi"><b>${cont(6)}</b><span>sena (6 acertos)</span></div>
        <div class="kpi"><b>${cont(5)}</b><span>quina (5 acertos)</span></div>
        <div class="kpi"><b>${cont(4)}</b><span>quadra (4 acertos)</span></div>
        <div class="kpi"><b>${linhas.length}</b><span>apostas conferidas</span></div>
      </div>
      <p>Sorteadas: ${bolinhas(ordena(sorteados), sorteados, true)}</p>
      <div class="tabela-scroll"><table><thead><tr><th>Participante</th><th>Aposta</th><th>Números</th><th>Acertos</th></tr></thead>
      <tbody>${linhas.slice(0, 200).map(l => `<tr><td>${esc(l.nome)}</td><td>${l.i}</td><td>${bolinhas(l.a, sorteados, true)}</td>
        <td><span class="premio p${l.ac.length}">${l.ac.length}${nomeFaixa[l.ac.length] ? " · " + nomeFaixa[l.ac.length] : ""}</span></td></tr>`).join("")}</tbody></table></div>`;
  });

  // exportar
  function baixar(nome, conteudo, tipo) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([conteudo], { type: tipo })); a.download = nome; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
  $("#btn-csv").addEventListener("click", () => {
    const max = Math.max(qtdApostas(), ...oficial.participantes.map(p => p.apostas.length));
    const cab = ["Nome", "Registrado em", "Pago", "Valor da cota", ...Array.from({ length: max }, (_, i) => `Aposta ${i + 1}`)];
    const linhas = [...oficial.participantes].sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR")).map(p => [
      p.nome, dataBR(p.criadoEm), p.pago ? "Sim" : "Não", (p.apostas.length * valorAposta()).toFixed(2).replace(".", ","),
      ...p.apostas.map(a => a.map(pad).join(" "))]);
    const csv = [cab, ...linhas].map(l => l.map(v => `"${String(v).replace(/"/g, '""')}"`).join(";")).join("\r\n");
    baixar("bolao-da-virada.csv", "\ufeff" + csv, "text/csv;charset=utf-8");
  });
  $("#btn-json").addEventListener("click", () => baixar("bolao-backup.json", JSON.stringify(oficial, null, 2), "application/json"));
  $("#btn-imprimir").addEventListener("click", () => { irPara("participantes"); setTimeout(() => window.print(), 600); });

  // ---------- Início ----------
  aplicarConfig();
  renderParticipantes();
  if (rasc && rasc.nome) { $("#nome").value = rasc.nome; }
  carregarOficial();
  if (token) entrarAdmin(token);
})();
