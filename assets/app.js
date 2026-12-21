/* Bolão da Virada — site estático (GitHub Pages).
   Banco de dados: planilha Google, acessada pelo Apps Script em backend/Code.gs.
   Cada participante registra os próprios jogos e pode editá-los com um PIN até o prazo. */
(() => {
  "use strict";

  // ---------- Regras da Mega-Sena ----------
  const MENOR = 1, MAIOR = 60, NUMS = 6;

  const API = ((window.BOLAO_CONFIG || {}).apiUrl || "").trim();

  // ---------- Armazenamento local (só conveniência) ----------
  const LS = {
    get(k, d) { try { const v = localStorage.getItem("bolao2." + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
    set(k, v) { try { localStorage.setItem("bolao2." + k, JSON.stringify(v)); } catch {} },
    del(k) { try { localStorage.removeItem("bolao2." + k); } catch {} }
  };

  const CONFIG_PADRAO = { titulo: "Bolão da Virada 2026", valorAposta: 6, apostasPorParticipante: 8, maxCotas: 10, prazo: "2026-12-29T23:59:59-03:00" };
  let db = LS.get("cache", { config: CONFIG_PADRAO, participantes: [] });
  let carregado = false;
  let rasc = null; // { modo: "novo"|"editar", nome, pin, apostas, atual }

  const cfg = () => Object.assign({}, CONFIG_PADRAO, db.config || {});
  const qtd = () => Number(cfg().apostasPorParticipante) || 8;
  const valor = () => Number(cfg().valorAposta) || 0;
  // o script antigo da planilha não informa maxCotas e só aceita 1 cota
  const maxCotas = () => Number((db.config || {}).maxCotas) || 1;
  const cotasDe = p => Math.max(1, Math.ceil(p.apostas.length / qtd()));
  const precoCota = () => qtd() * valor();
  const prazoEncerrado = () => Date.now() > new Date(cfg().prazo).getTime();

  // ---------- Utilidades ----------
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const pad = n => String(n).padStart(2, "0");
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const brl = v => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
  const dataBR = iso => iso ? new Date(iso).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short", timeZone: "America/Sao_Paulo" }) : "—";
  const prazoBR = () => new Date(cfg().prazo).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" }).replace(",", " às") + " (horário de Brasília)";
  const normNome = s => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
  const PARTICULAS = new Set(["da", "de", "do", "das", "dos", "e", "di", "du", "van", "von"]);
  const limpaNome = s => s.replace(/\s+/g, " ").trim().split(" ").map((w, i) =>
    i > 0 && PARTICULAS.has(w.toLowerCase()) ? w.toLowerCase()
      : w.toLowerCase().replace(/(^|['-])(\p{L})/gu, (m, a, b) => a + b.toUpperCase())).join(" ");
  const nomeValido = n => /^[\p{L}][\p{L}' .-]+$/u.test(n) && n.split(" ").filter(w => w.length >= 2).length >= 2;
  const ordena = a => [...a].sort((x, y) => x - y);
  const bolinhas = (a, acertos = [], mini = false) =>
    `<div class="bolinhas">${a.map(n => `<span class="bolinha${mini ? " mini" : ""}${acertos.includes(n) ? " acerto" : ""}">${pad(n)}</span>`).join("")}</div>`;

  function toast(msg, ms = 2800) {
    const t = $("#toast"); t.textContent = msg; t.hidden = false;
    clearTimeout(toast._t); toast._t = setTimeout(() => (t.hidden = true), ms);
  }

  // ---------- Servidor ----------
  async function carregar() {
    if (!API) { carregado = false; render(); return; }
    try {
      const r = await fetch(API + (API.includes("?") ? "&" : "?") + "t=" + Date.now(), { cache: "no-store" });
      const j = await r.json();
      if (!j.ok) throw new Error(j.erro || "Falha ao ler");
      db = { config: j.config, participantes: j.participantes, lidoEm: new Date().toISOString() };
      LS.set("cache", db);
      carregado = true;
    } catch (e) {
      console.warn(e);
      carregado = false;
    }
    render();
  }

  async function enviar(dados) {
    if (!API) throw new Error("O banco de dados ainda não foi configurado.");
    let r;
    try {
      r = await fetch(API, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, body: JSON.stringify(dados) });
    } catch { throw new Error("Sem conexão com o banco de dados. Verifique a internet e tente de novo."); }
    const j = await r.json().catch(() => ({ ok: false, erro: "Resposta inválida do servidor." }));
    if (!j.ok) throw new Error(j.erro || "Não foi possível gravar.");
    return j;
  }

  const existe = nome => (db.participantes || []).some(p => normNome(p.nome) === normNome(nome));

  // ---------- Abas ----------
  function irPara(aba) {
    $$(".aba").forEach(b => b.classList.toggle("ativa", b.dataset.aba === aba));
    $$(".painel").forEach(p => p.classList.toggle("ativo", p.id === "aba-" + aba));
    if (aba === "participantes") { $("#fonte-dados").textContent = "Atualizando…"; carregar(); }
  }
  $$(".aba").forEach(b => b.addEventListener("click", () => irPara(b.dataset.aba)));

  function render() {
    const c = cfg();
    $("#titulo").textContent = c.titulo; document.title = c.titulo;
    $$(".n-apostas").forEach(e => (e.textContent = qtd()));
    $$(".v-cota").forEach(e => (e.textContent = brl(precoCota())));
    $$(".multi-cota").forEach(e => (e.hidden = maxCotas() <= 1));
    const aviso = $("#aviso-prazo");
    if (!API) {
      aviso.className = "aviso falha"; aviso.textContent = "O banco de dados ainda não foi configurado. Avise o organizador.";
    } else if (prazoEncerrado()) {
      aviso.className = "aviso falha"; aviso.textContent = `O prazo terminou em ${prazoBR()}. Não é mais possível registrar nem editar jogos.`;
    } else {
      aviso.className = "aviso"; aviso.textContent = `Você pode registrar e editar seus jogos até ${prazoBR()}.`;
    }
    $("#form-nome").hidden = !API || prazoEncerrado();
    atualizaPin();
    renderParticipantes();
  }

  // ======================================================
  // PASSO 1: nome e PIN
  // ======================================================
  function mostrarPasso(p) {
    ["nome", "numeros", "comprovante"].forEach(x => ($("#passo-" + x).hidden = x !== p));
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function atualizaPin() {
    const nome = limpaNome($("#nome").value);
    const bloco = $("#bloco-pin");
    if (!nomeValido(nome)) { bloco.hidden = true; $("#btn-continuar").textContent = "Continuar →"; return; }
    bloco.hidden = false;
    if (existe(nome)) {
      $("#rotulo-pin").textContent = "Seu PIN";
      $("#bloco-pin2").hidden = true;
      $("#pin-explica").textContent = "Você já registrou seus jogos. Digite o PIN que você criou para ver ou alterar.";
      $("#btn-continuar").textContent = "Entrar e editar meus jogos →";
    } else {
      $("#rotulo-pin").textContent = "Crie um PIN de 4 números";
      $("#bloco-pin2").hidden = false;
      $("#pin-explica").textContent = `Guarde este PIN: com ele você pode alterar seus jogos até ${prazoBR()}.`;
      $("#btn-continuar").textContent = "Escolher meus números →";
    }
  }
  $("#nome").addEventListener("input", atualizaPin);

  function erroNome(msg) { const e = $("#erro-nome"); e.textContent = msg; e.hidden = !msg; }

  $("#form-nome").addEventListener("submit", async e => {
    e.preventDefault();
    erroNome("");
    const nome = limpaNome($("#nome").value);
    const pin = $("#pin").value.trim();
    if (prazoEncerrado()) return erroNome(`O prazo terminou em ${prazoBR()}.`);
    if (!nomeValido(nome)) return erroNome("Digite seu nome completo (nome e sobrenome), só com letras.");
    if (!/^\d{4}$/.test(pin)) return erroNome("O PIN deve ter exatamente 4 números.");
    const btn = $("#btn-continuar"); btn.disabled = true;
    try {
      const velha = !carregado || !db.lidoEm || Date.now() - new Date(db.lidoEm).getTime() > 60000;
      if (!existe(nome) && velha) { btn.textContent = "Verificando…"; await carregar(); }
      if (existe(nome)) {
        btn.textContent = "Verificando…";
        const j = await enviar({ acao: "entrar", nome, pin });
        rasc = { modo: "editar", nome: j.participante.nome, pin, apostas: j.participante.apostas.map(a => [...a]), atual: 0 };
      } else {
        if ($("#pin2").value.trim() !== pin) return erroNome("Os dois PINs não são iguais.");
        if (prazoEncerrado()) return erroNome(`O prazo terminou em ${prazoBR()}.`);
        const salvo = LS.get("rascunho", null);
        rasc = { modo: "novo", nome, pin, apostas: salvo && normNome(salvo.nome) === normNome(nome) ? salvo.apostas : [], atual: 0 };
      }
      abrirVolante();
    } catch (err) {
      erroNome(err.message);
    } finally {
      btn.disabled = false; atualizaPin();
    }
  });

  // ======================================================
  // PASSO 2: volante
  // ======================================================
  function salvarRasc() { if (rasc.modo === "novo") LS.set("rascunho", { nome: rasc.nome, apostas: rasc.apostas }); }

  function abrirVolante() {
    const cotas = Math.min(maxCotas(), Math.max(1, Math.ceil(rasc.apostas.length / qtd())));
    while (rasc.apostas.length < cotas * qtd()) rasc.apostas.push([]);
    rasc.apostas.length = cotas * qtd();
    if (rasc.atual >= rasc.apostas.length) rasc.atual = 0;
    $("#nome-atual").textContent = rasc.nome;
    $("#btn-confirmar").textContent = rasc.modo === "editar" ? "Salvar alterações" : "Registrar meus jogos";
    montarVolante();
    renderVolante();
    mostrarPasso("numeros");
  }

  function montarVolante() {
    const v = $("#volante"); if (v.childElementCount) return;
    for (let n = MENOR; n <= MAIOR; n++) {
      const b = document.createElement("button");
      b.type = "button"; b.className = "num"; b.textContent = pad(n); b.dataset.n = n;
      b.addEventListener("click", () => alternar(n));
      v.appendChild(b);
    }
  }

  function alternar(n) {
    const a = rasc.apostas[rasc.atual];
    const i = a.indexOf(n);
    if (i >= 0) a.splice(i, 1);
    else if (a.length < NUMS) a.push(n);
    else { toast("Cada jogo tem exatamente 6 números. Desmarque um para trocar."); return; }
    salvarRasc(); renderVolante();
    if (a.length === NUMS) toast(`Jogo ${rasc.atual + 1} completo!`, 1500);
  }

  function surpresinha() {
    const s = new Set();
    while (s.size < NUMS) s.add(MENOR + Math.floor(Math.random() * (MAIOR - MENOR + 1)));
    return [...s];
  }

  function duplicados() {
    const vistos = new Map(), dup = [];
    rasc.apostas.forEach((a, i) => {
      if (a.length !== NUMS) return;
      const k = ordena(a).join("-");
      if (vistos.has(k)) dup.push([vistos.get(k) + 1, i + 1]); else vistos.set(k, i);
    });
    return dup;
  }

  function renderVolante() {
    const a = rasc.apostas[rasc.atual];
    const cheia = a.length === NUMS;
    $("#aposta-num").textContent = rasc.atual + 1;
    $$("#volante .num").forEach(b => {
      const n = +b.dataset.n, sel = a.includes(n);
      b.classList.toggle("sel", sel);
      b.classList.toggle("bloq", cheia && !sel);
      b.setAttribute("aria-pressed", sel);
    });
    const ord = ordena(a);
    $("#selecionados").innerHTML = `<div class="bolinhas">${Array.from({ length: NUMS }, (_, i) =>
      ord[i] ? `<span class="bolinha">${pad(ord[i])}</span>` : `<span class="bolinha vazia">·</span>`).join("")}</div>`;
    $("#dica-volante").textContent = cheia ? "Jogo completo. Toque num número marcado para trocá-lo."
      : `Escolha mais ${NUMS - a.length} número${NUMS - a.length > 1 ? "s" : ""} (de 01 a 60).`;

    const nCotas = rasc.apostas.length / qtd();
    $("#cotas-n").textContent = nCotas;
    $("#cotas-valor").textContent = `${rasc.apostas.length} jogos · ${brl(nCotas * precoCota())}`;
    $("#cota-menos").disabled = nCotas <= 1;
    $("#cota-mais").disabled = nCotas >= maxCotas();
    $(".cotas-ctrl").hidden = maxCotas() <= 1 && nCotas <= 1;
    $("#lista-apostas").innerHTML = rasc.apostas.map((ap, i) => {
      const o = ordena(ap);
      const cab = nCotas > 1 && i % qtd() === 0 ? `<li class="cab-cota">Cota ${i / qtd() + 1}</li>` : "";
      return cab + `<li data-i="${i}" class="${i === rasc.atual ? "atual" : ""}">
        <span class="idx">${i + 1}</span>
        <div class="bolinhas">${Array.from({ length: NUMS }, (_, k) => o[k] ? `<span class="bolinha mini">${pad(o[k])}</span>` : `<span class="bolinha mini vazia"></span>`).join("")}</div>
        ${ap.length === NUMS ? '<span class="ok">✓</span>' : ""}
      </li>`;
    }).join("");
    const ol = $("#lista-apostas"), atualLi = ol.querySelector("li.atual");
    if (atualLi && ol.scrollHeight > ol.clientHeight) {
      const topo = atualLi.offsetTop - ol.offsetTop;
      if (topo < ol.scrollTop || topo + atualLi.offsetHeight > ol.scrollTop + ol.clientHeight) ol.scrollTop = Math.max(0, topo - 36);
    }
    $$("#lista-apostas li[data-i]").forEach(li => li.addEventListener("click", () => { rasc.atual = +li.dataset.i; renderVolante(); }));

    const completas = rasc.apostas.filter(x => x.length === NUMS).length, total = rasc.apostas.length;
    $("#progresso-txt").textContent = `${completas} de ${total} jogos completos`;
    $("#progresso-barra").style.width = (completas / total * 100) + "%";
    $("#btn-anterior").disabled = rasc.atual === 0;
    $("#btn-proxima").textContent = rasc.atual === total - 1 ? "Revisar" : "Próximo jogo →";

    const dup = duplicados();
    $("#aviso-duplicada").hidden = !dup.length;
    $("#aviso-duplicada").textContent = dup.map(([x, y]) => `Os jogos ${x} e ${y} são iguais.`).join(" ") + (dup.length ? " Troque algum número." : "");
    $("#btn-confirmar").disabled = completas < total || dup.length > 0;
  }

  $("#cota-mais").addEventListener("click", () => {
    if (rasc.apostas.length / qtd() >= maxCotas()) return;
    for (let i = 0; i < qtd(); i++) rasc.apostas.push([]);
    rasc.atual = rasc.apostas.length - qtd();
    salvarRasc(); renderVolante();
    toast(`Cota ${rasc.apostas.length / qtd()} adicionada: escolha mais ${qtd()} jogos.`);
  });
  $("#cota-menos").addEventListener("click", () => {
    const n = rasc.apostas.length / qtd();
    if (n <= 1) return;
    const ultimos = rasc.apostas.slice(-qtd());
    if (ultimos.some(a => a.length) && !confirm(`Remover a cota ${n} e os jogos ${(n - 1) * qtd() + 1} a ${n * qtd()}?`)) return;
    rasc.apostas.length = (n - 1) * qtd();
    rasc.atual = Math.min(rasc.atual, rasc.apostas.length - 1);
    salvarRasc(); renderVolante();
  });
  $("#btn-surpresinha").addEventListener("click", () => { rasc.apostas[rasc.atual] = surpresinha(); salvarRasc(); renderVolante(); });
  $("#btn-limpar").addEventListener("click", () => { rasc.apostas[rasc.atual] = []; salvarRasc(); renderVolante(); });
  $("#btn-anterior").addEventListener("click", () => { if (rasc.atual > 0) { rasc.atual--; renderVolante(); } });
  $("#btn-proxima").addEventListener("click", () => {
    if (rasc.atual < rasc.apostas.length - 1) { rasc.atual++; renderVolante(); }
    else $("#btn-confirmar").scrollIntoView({ behavior: "smooth", block: "center" });
  });
  $("#btn-surpresinha-todas").addEventListener("click", () => {
    rasc.apostas = rasc.apostas.map(a => a.length === NUMS ? a : surpresinha());
    salvarRasc(); renderVolante();
  });
  $("#trocar-nome").addEventListener("click", () => { $("#nome").value = rasc.nome; $("#pin").value = ""; $("#pin2").value = ""; atualizaPin(); mostrarPasso("nome"); });

  $("#btn-confirmar").addEventListener("click", async () => {
    const btn = $("#btn-confirmar"); const texto = btn.textContent;
    btn.disabled = true; btn.textContent = "Gravando… (leva alguns segundos)";
    try {
      const j = await enviar({ acao: rasc.modo === "editar" ? "editar" : "registrar", nome: rasc.nome, pin: rasc.pin, apostas: rasc.apostas.map(ordena) });
      const p = j.participante;
      const editou = rasc.modo === "editar";
      // atualiza a lista local na hora, sem esperar a próxima leitura
      db.participantes = (db.participantes || []).filter(x => normNome(x.nome) !== normNome(p.nome)).concat([p]);
      LS.del("rascunho"); rasc = null;
      $("#comp-titulo").textContent = editou ? "Alterações salvas!" : "Jogos registrados!";
      $("#comprovante").innerHTML = `
        <p class="centro"><strong>${esc(p.nome)}</strong><br><span class="status">${editou ? "Atualizado" : "Registrado"} em ${dataBR(p.atualizadoEm)}</span></p>
        ${listaJogos(p)}
        <p class="status centro">${cotasDe(p)} cota${cotasDe(p) > 1 ? "s" : ""} · ${p.apostas.length} jogos · total ${brl(cotasDe(p) * precoCota())}</p>`;
      $("#comp-dica").textContent = `Para alterar, volte aqui até ${prazoBR()} e entre com seu nome e PIN.`;
      $("#nome").value = ""; $("#pin").value = ""; $("#pin2").value = "";
      mostrarPasso("comprovante");
      carregar();
    } catch (err) {
      btn.disabled = false; btn.textContent = texto;
      if (/já existe/i.test(err.message) && rasc) {
        const nome = rasc.nome;
        await carregar();
        $("#nome").value = nome; $("#pin").value = ""; $("#pin2").value = "";
        atualizaPin(); mostrarPasso("nome");
        erroNome("Esse nome já foi registrado. Se for você, digite seu PIN para editar.");
      } else toast(err.message, 5000);
    }
  });

  $("#btn-novo").addEventListener("click", () => { atualizaPin(); mostrarPasso("nome"); $("#nome").focus(); });

  // ======================================================
  // PARTICIPANTES
  // ======================================================
  function listaJogos(p) {
    const n = cotasDe(p);
    return p.apostas.map((a, i) => (n > 1 && i % qtd() === 0 ? `<div class="cab-cota">Cota ${i / qtd() + 1}</div>` : "") +
      `<div class="comp-aposta"><span class="idx">${i + 1}.</span>${bolinhas(a, [], true)}</div>`).join("");
  }

  function renderParticipantes() {
    const ps = db.participantes || [];
    const jogos = ps.reduce((s, p) => s + p.apostas.length, 0);
    const cotas = ps.reduce((s, p) => s + cotasDe(p), 0);
    const cotasPagas = ps.filter(p => p.pago).reduce((s, p) => s + cotasDe(p), 0);
    $("#resumo").innerHTML = `
      <div class="kpi"><b>${ps.length}</b><span>participantes</span></div>
      <div class="kpi"><b>${cotas}</b><span>cotas de ${qtd()} jogos</span></div>
      <div class="kpi"><b>${jogos}</b><span>jogos de 6 números</span></div>
      <div class="kpi"><b>${brl(cotas * precoCota())}</b><span>valor total do bolão</span></div>
      <div class="kpi"><b>${cotasPagas} de ${cotas}</b><span>cotas pagas</span></div>
      <div class="kpi"><b>${cotas ? (100 / cotas).toLocaleString("pt-BR", { maximumFractionDigits: 2 }) + "%" : "—"}</b><span>do prêmio por cota</span></div>`;
    $("#fonte-dados").textContent = !API ? "Banco de dados não configurado"
      : carregado ? `Atualizado às ${new Date(db.lidoEm).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}`
      : "Sem conexão: mostrando a última cópia salva neste aparelho";

    const q = normNome($("#busca").value || "");
    const lista = ps.filter(p => !q || normNome(p.nome).includes(q)).sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
    $("#lista-participantes").innerHTML = lista.length ? lista.map(p => `
      <details class="part">
        <summary>
          <span class="nm">${esc(p.nome)}</span>
          <span class="selo cotas">${cotasDe(p)} cota${cotasDe(p) > 1 ? "s" : ""}</span>
          ${p.pago ? '<span class="selo pago">cota paga</span>' : '<span class="selo pend">pagamento pendente</span>'}
          <span class="data">${dataBR(p.atualizadoEm || p.criadoEm)}</span>
        </summary>
        <div class="corpo">${listaJogos(p)}<p class="status">Total: ${brl(cotasDe(p) * precoCota())}</p></div>
      </details>`).join("") : `<p class="vazio">${q ? "Ninguém encontrado com esse nome." : "Nenhum participante registrado ainda."}</p>`;
  }
  $("#busca").addEventListener("input", renderParticipantes);

  // ---------- Conferir resultado ----------
  $("#resultado-inputs").innerHTML = Array.from({ length: 6 }, (_, i) => `<input type="number" inputmode="numeric" min="1" max="60" aria-label="Dezena ${i + 1}" data-r="${i}">`).join("");
  $("#btn-conferir").addEventListener("click", () => {
    const sorteados = $$("[data-r]").map(i => parseInt(i.value)).filter(n => n >= MENOR && n <= MAIOR);
    const saida = $("#resultado-saida");
    if (sorteados.length !== 6 || new Set(sorteados).size !== 6) { saida.innerHTML = '<p class="erro">Informe 6 dezenas diferentes, de 01 a 60.</p>'; return; }
    const linhas = [];
    for (const p of db.participantes || []) p.apostas.forEach((a, i) => linhas.push({ nome: p.nome, i: i + 1, a, ac: a.filter(n => sorteados.includes(n)).length }));
    linhas.sort((x, y) => y.ac - x.ac || x.nome.localeCompare(y.nome, "pt-BR"));
    const cont = k => linhas.filter(l => l.ac === k).length;
    const faixa = { 6: "SENA", 5: "QUINA", 4: "QUADRA" };
    saida.innerHTML = `
      <div class="resumo" style="margin-top:14px">
        <div class="kpi"><b>${cont(6)}</b><span>sena (6 acertos)</span></div>
        <div class="kpi"><b>${cont(5)}</b><span>quina (5 acertos)</span></div>
        <div class="kpi"><b>${cont(4)}</b><span>quadra (4 acertos)</span></div>
        <div class="kpi"><b>${linhas.length}</b><span>jogos conferidos</span></div>
      </div>
      <div class="tabela-scroll"><table><thead><tr><th>Participante</th><th>Jogo</th><th>Números</th><th>Acertos</th></tr></thead>
      <tbody>${linhas.slice(0, 300).map(l => `<tr><td>${esc(l.nome)}</td><td>${l.i}</td><td>${bolinhas(l.a, sorteados, true)}</td>
        <td><span class="premio p${l.ac}">${l.ac}${faixa[l.ac] ? " · " + faixa[l.ac] : ""}</span></td></tr>`).join("")}</tbody></table></div>`;
  });

  // ---------- Início ----------
  render();
  carregar();
  setInterval(() => { if (!$("#passo-nome").hidden) render(); }, 60000);
})();
