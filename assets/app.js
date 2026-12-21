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
    if (aba === "organizador") admAbrir();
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
        rasc = { modo: "editar", nome: j.participante.nome, pin, salvo: j.participante, apostas: j.participante.apostas.map(a => [...a]), atual: 0 };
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
    $("#btn-ver-nota").hidden = !rasc.salvo;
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
      mostrarNota(p, editou ? "Alterações salvas!" : "Jogos registrados!",
        `Esta é a sua nota de pagamento. Para alterar os jogos, volte aqui até ${prazoBR()} e entre com seu nome e PIN.`, true);
      $("#nome").value = ""; $("#pin").value = ""; $("#pin2").value = "";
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

  $("#btn-novo").addEventListener("click", () => { rasc = null; atualizaPin(); mostrarPasso("nome"); $("#nome").focus(); });

  // ======================================================
  // NOTA DE PAGAMENTO
  // ======================================================
  const PIX = Object.assign({ chave: "", nome: "", cidade: "" }, (window.BOLAO_CONFIG || {}).pix || {});
  const temPix = () => !!PIX.chave.trim();
  const ascii = s => String(s).normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^\x20-\x7E]/g, "");
  let notaAtual = null;

  // BR Code (PIX "copia e cola") estático com valor, padrão do Banco Central
  function pixPayload(valorTotal, txid) {
    const f = (id, v) => id + String(v.length).padStart(2, "0") + v;
    const conta = f("00", "br.gov.bcb.pix") + f("01", PIX.chave.trim());
    let s = f("00", "01") + f("26", conta) + f("52", "0000") + f("53", "986") +
      f("54", valorTotal.toFixed(2)) + f("58", "BR") +
      f("59", ascii(PIX.nome || "BOLAO").toUpperCase().slice(0, 25)) +
      f("60", ascii(PIX.cidade || "BRASIL").toUpperCase().slice(0, 15)) +
      f("62", f("05", ascii(txid).replace(/[^A-Za-z0-9]/g, "").slice(0, 25) || "***")) + "6304";
    let crc = 0xFFFF;
    for (let i = 0; i < s.length; i++) {
      crc ^= s.charCodeAt(i) << 8;
      for (let k = 0; k < 8; k++) crc = (crc & 0x8000 ? (crc << 1) ^ 0x1021 : crc << 1) & 0xFFFF;
    }
    return s + crc.toString(16).toUpperCase().padStart(4, "0");
  }

  function qrSvg(texto) {
    if (typeof qrcode !== "function") return "";
    const q = qrcode(0, "M"); q.addData(texto); q.make();
    return q.createSvgTag({ cellSize: 4, margin: 2, scalable: true });
  }

  function mostrarNota(p, titulo, dica, ok) {
    notaAtual = p;
    const n = cotasDe(p), total = n * precoCota();
    const numero = String(p.id || "").toUpperCase();
    const codigo = temPix() && !p.pago ? pixPayload(total, "BOLAO" + numero) : "";
    $("#comp-icone").hidden = !ok;
    $("#comp-titulo").textContent = titulo;
    $("#comp-dica").textContent = dica;
    $("#nota").innerHTML = `
      <div class="nota-topo">
        <div><span class="rotulo">Nota de pagamento</span><strong>${esc(cfg().titulo)}</strong></div>
        <div class="nota-num">Nº<b>${esc(numero)}</b>${dataBR(p.atualizadoEm || p.criadoEm)}</div>
      </div>
      <dl class="nota-dados">
        <dt>Participante</dt><dd>${esc(p.nome)}</dd>
        <dt>Situação</dt><dd>${p.pago ? "Pago" : "Aguardando pagamento"}</dd>
        <dt>Prazo</dt><dd>${prazoBR()}</dd>
      </dl>
      <table class="nota-itens">
        <thead><tr><th>Descrição</th><th>Qtd.</th><th>Valor</th></tr></thead>
        <tbody>
          <tr><td>Cota do bolão (${qtd()} jogos de 6 números)</td><td>${n} × ${brl(precoCota())}</td><td>${brl(total)}</td></tr>
          <tr class="total"><td colspan="2">${p.pago ? "Total pago" : "Total a pagar"}</td><td>${brl(total)}</td></tr>
        </tbody>
      </table>
      ${p.pago ? `<div class="nota-pago">PAGAMENTO CONFIRMADO</div>`
        : codigo ? `<div class="nota-pix">
            ${qrSvg(codigo)}
            <div>
              <p><strong>Pague com PIX</strong>: abra o app do banco e leia o QR Code, ou use o "copia e cola":</p>
              <textarea id="pix-codigo" readonly rows="3">${esc(codigo)}</textarea>
              <p>Chave: <strong>${esc(PIX.chave)}</strong>${PIX.nome ? ` · ${esc(PIX.nome)}` : ""}</p>
            </div>
          </div>`
        : `<div class="nota-pendente">Faça o pagamento de <strong>${brl(total)}</strong> ao organizador do bolão. Ele marca como pago na planilha.</div>`}
      <details class="nota-jogos"><summary>Ver os ${p.apostas.length} jogos</summary>${listaJogos(p)}</details>
      <p class="nota-rodape">Guarde esta nota. A situação do pagamento é atualizada pelo organizador e aparece na aba Participantes.</p>`;
    $("#btn-copiar-pix").hidden = !codigo;
    const txt = `*${cfg().titulo}*\nNota de pagamento nº ${numero}\nParticipante: ${p.nome}\n${n} cota${n > 1 ? "s" : ""} (${p.apostas.length} jogos): *${brl(total)}*` +
      (p.pago ? "\nSituação: PAGO" : "\nSituação: aguardando pagamento") + (codigo ? `\n\nPIX copia e cola:\n${codigo}` : "");
    $("#btn-wa-nota").href = "https://wa.me/?text=" + encodeURIComponent(txt);
    $("#btn-voltar-jogos").hidden = !rasc;
    $("#btn-novo").hidden = !!rasc;
    mostrarPasso("comprovante");
  }

  $("#btn-ver-nota").addEventListener("click", () => {
    if (rasc && rasc.salvo) mostrarNota(rasc.salvo, "Sua nota de pagamento", "Esta nota mostra os jogos que estão gravados. Se alterar algo, salve para gerar a nota atualizada.", false);
  });
  $("#btn-voltar-jogos").addEventListener("click", () => mostrarPasso("numeros"));
  $("#btn-pdf").addEventListener("click", () => {
    $$(".nota-jogos").forEach(d => (d.open = true));
    document.body.classList.add("imprimir-nota");
    window.print();
  });
  window.addEventListener("afterprint", () => document.body.classList.remove("imprimir-nota"));
  $("#btn-copiar-pix").addEventListener("click", async () => {
    const t = $("#pix-codigo"); if (!t) return;
    try { await navigator.clipboard.writeText(t.value); } catch { t.select(); document.execCommand("copy"); }
    toast("Código PIX copiado!");
  });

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

  // ======================================================
  // ORGANIZADOR (aba escondida: endereço do site + #organizador)
  // ======================================================
  const ADM = {
    get: () => sessionStorage.getItem("bolao2.adm") || LS.get("adm", null),
    set(s, lembrar) { sessionStorage.setItem("bolao2.adm", s); if (lembrar) LS.set("adm", s); },
    del() { sessionStorage.removeItem("bolao2.adm"); LS.del("adm"); }
  };
  let admLista = null, admLidoEm = null;
  const codigo = p => "BOLAO" + String(p.id || "").toUpperCase();

  function mostraAbaOrg() {
    const ver = location.hash === "#organizador" || !!ADM.get();
    $("#aba-btn-org").hidden = !ver;
    if (location.hash === "#organizador") irPara("organizador");
  }
  window.addEventListener("hashchange", mostraAbaOrg);

  async function admChamar(dados) {
    const senha = ADM.get();
    if (!senha) throw new Error("Entre com a senha.");
    let j;
    try { j = await enviar(Object.assign({ senha }, dados)); }
    catch (err) {
      if (/senha incorreta/i.test(err.message)) { ADM.del(); admTela(); }
      if (/ação desconhecida/i.test(err.message)) throw new Error("O script da planilha ainda é a versão antiga: cole o Code.gs novo e crie uma nova versão da implantação.");
      throw err;
    }
    admLista = j.participantes; admLidoEm = new Date();
    db = { config: j.config, participantes: j.participantes, lidoEm: admLidoEm.toISOString() };
    LS.set("cache", db); carregado = true;
    render();
    return j;
  }

  function admTela() {
    const logado = !!ADM.get();
    $("#adm-login").hidden = logado;
    $("#adm-painel").hidden = !logado;
    if (logado) admRender();
  }

  async function admAbrir() {
    admTela();
    if (!ADM.get()) { setTimeout(() => $("#adm-senha").focus(), 50); return; }
    $("#adm-fonte").textContent = "Atualizando…";
    try { await admChamar({ acao: "admin_listar" }); }
    catch (err) { toast(err.message, 5000); }
    admRender();
  }

  $("#form-adm").addEventListener("submit", async e => {
    e.preventDefault();
    const err = $("#adm-erro"); err.hidden = true;
    const senha = $("#adm-senha").value;
    const btn = $("#btn-adm-entrar"); btn.disabled = true; btn.textContent = "Entrando…";
    try {
      const j = await enviar({ acao: "admin_listar", senha });
      ADM.set(senha, $("#adm-lembrar").checked);
      $("#adm-senha").value = "";
      admLista = j.participantes; admLidoEm = new Date();
      db = { config: j.config, participantes: j.participantes, lidoEm: admLidoEm.toISOString() };
      LS.set("cache", db); carregado = true; render();
      $("#aba-btn-org").hidden = false;
      admTela();
    } catch (ex) {
      err.textContent = /ação desconhecida/i.test(ex.message)
        ? "O script da planilha ainda é a versão antiga: cole o Code.gs novo e crie uma nova versão da implantação." : ex.message;
      err.hidden = false;
    } finally { btn.disabled = false; btn.textContent = "Entrar"; }
  });

  $("#adm-sair").addEventListener("click", () => {
    ADM.del(); admLista = null;
    if (location.hash === "#organizador") history.replaceState(null, "", location.pathname + location.search);
    $("#aba-btn-org").hidden = true;
    irPara("apostar");
  });
  $("#adm-atualizar").addEventListener("click", admAbrir);
  $("#adm-busca").addEventListener("input", admRender);
  $("#adm-filtro").addEventListener("change", admRender);

  function admRender() {
    const ps = admLista || [];
    const totalDe = p => cotasDe(p) * precoCota();
    const pagos = ps.filter(p => p.pago);
    const cotas = ps.reduce((s, p) => s + cotasDe(p), 0);
    const recebido = pagos.reduce((s, p) => s + totalDe(p), 0);
    const total = cotas * precoCota();
    $("#adm-resumo").innerHTML = `
      <div class="kpi"><b>${ps.length}</b><span>participantes</span></div>
      <div class="kpi"><b>${cotas}</b><span>cotas (${cotas * qtd()} jogos)</span></div>
      <div class="kpi"><b>${brl(total)}</b><span>valor total</span></div>
      <div class="kpi"><b>${brl(recebido)}</b><span>recebido (${pagos.length} pessoa${pagos.length === 1 ? "" : "s"})</span></div>
      <div class="kpi"><b>${brl(total - recebido)}</b><span>a receber (${ps.length - pagos.length} pessoa${ps.length - pagos.length === 1 ? "" : "s"})</span></div>`;
    $("#adm-fonte").textContent = admLidoEm ? `Atualizado às ${admLidoEm.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}` : "";

    const q = normNome($("#adm-busca").value || "").replace(/\s/g, "");
    const f = $("#adm-filtro").value;
    const abertos = new Set($$("#adm-lista details[open]").map(d => d.dataset.id));
    const lista = ps.filter(p => (!q || normNome(p.nome).replace(/\s/g, "").includes(q) || codigo(p).toLowerCase().includes(q))
      && (!f || (f === "pago") === !!p.pago))
      .sort((a, b) => (a.pago - b.pago) || a.nome.localeCompare(b.nome, "pt-BR"));
    $("#adm-lista").innerHTML = lista.length ? lista.map(p => `
      <details class="part" data-id="${esc(p.id)}"${abertos.has(p.id) ? " open" : ""}>
        <summary>
          <span class="nm">${esc(p.nome)}</span>
          <span class="cod">${esc(codigo(p))}</span>
          <span class="selo cotas">${cotasDe(p)} cota${cotasDe(p) > 1 ? "s" : ""}</span>
          <span class="val">${brl(totalDe(p))}</span>
          ${p.pago ? '<span class="selo pago">pago</span>' : '<span class="selo pend">pendente</span>'}
          <button class="btn pequeno ${p.pago ? "" : "marcar-pago"}" data-acao="pago" data-id="${esc(p.id)}">${p.pago ? "Desmarcar pago" : "✓ Marcar pago"}</button>
        </summary>
        <div class="corpo">
          <p class="adm-info">Registrado em ${dataBR(p.criadoEm)} · última alteração ${dataBR(p.atualizadoEm)}</p>
          <div class="adm-acoes">
            <button class="btn pequeno" data-acao="pin" data-id="${esc(p.id)}">Criar novo PIN</button>
            <button class="btn pequeno perigo" data-acao="excluir" data-id="${esc(p.id)}">Excluir participante</button>
          </div>
          ${listaJogos(p)}
        </div>
      </details>`).join("")
      : `<p class="vazio">${ps.length ? "Ninguém encontrado com esse filtro." : "Nenhum participante registrado ainda."}</p>`;
  }

  $("#adm-lista").addEventListener("click", async e => {
    const b = e.target.closest("button[data-acao]"); if (!b) return;
    e.preventDefault(); e.stopPropagation();
    const p = (admLista || []).find(x => x.id === b.dataset.id); if (!p) return;
    let dados, msg;
    if (b.dataset.acao === "pago") {
      if (p.pago && !confirm(`Desmarcar o pagamento de ${p.nome}?`)) return;
      dados = { acao: "admin_pago", id: p.id, pago: !p.pago };
      msg = p.pago ? `${p.nome}: pagamento desmarcado.` : `${p.nome} marcado(a) como pago.`;
    } else if (b.dataset.acao === "pin") {
      const pin = prompt(`Novo PIN de 4 números para ${p.nome}:`);
      if (pin == null) return;
      if (!/^\d{4}$/.test(pin.trim())) return toast("O PIN deve ter exatamente 4 números.");
      dados = { acao: "admin_pin", id: p.id, pin: pin.trim() };
      msg = `Novo PIN de ${p.nome}: ${pin.trim()}. Avise a pessoa.`;
    } else if (b.dataset.acao === "excluir") {
      if (!confirm(`Excluir ${p.nome} e os ${p.apostas.length} jogos? Isso não pode ser desfeito.`)) return;
      dados = { acao: "admin_excluir", id: p.id };
      msg = `${p.nome} foi excluído(a).`;
    } else return;
    const texto = b.textContent; b.disabled = true; b.textContent = "Gravando…";
    try { await admChamar(dados); admRender(); toast(msg, 5000); }
    catch (err) { b.disabled = false; b.textContent = texto; toast(err.message, 5000); }
  });

  $("#adm-csv").addEventListener("click", () => {
    const ps = [...(admLista || [])].sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
    const maxJ = ps.reduce((m, p) => Math.max(m, p.apostas.length), 0);
    const cel = v => /[;"\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v);
    const linhas = [["Nome", "Código", "Cotas", "Valor (R$)", "Pago", "Registrado em", ...Array.from({ length: maxJ }, (_, i) => "Jogo " + (i + 1))]]
      .concat(ps.map(p => [p.nome, codigo(p), cotasDe(p), (cotasDe(p) * precoCota()).toFixed(2).replace(".", ","), p.pago ? "Sim" : "Não", dataBR(p.criadoEm),
        ...p.apostas.map(a => ordena(a).map(pad).join(" "))]));
    const blob = new Blob(["\uFEFF" + linhas.map(l => l.map(cel).join(";")).join("\r\n")], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob); a.download = "bolao-da-virada-participantes.csv";
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  });

  // ---------- Início ----------
  render();
  carregar();
  mostraAbaOrg();
  setInterval(() => { if (!$("#passo-nome").hidden) render(); }, 60000);
})();
