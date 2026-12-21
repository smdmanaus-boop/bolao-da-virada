/**
 * Bolão da Virada — banco de dados em Google Planilhas.
 *
 * Como instalar (uma vez):
 *  1. Na planilha do bolão: Extensões → Apps Script. Apague o que houver e cole este arquivo.
 *  2. Salve. Clique em Implantar → Nova implantação → tipo "App da Web".
 *     Executar como: Eu.   Quem pode acessar: Qualquer pessoa.
 *  3. Autorize e copie a URL que termina em /exec. Ela vai no arquivo assets/config.js do site.
 *
 * A aba "Apostas" é criada sozinha. O organizador pode marcar a coluna "Pago" (Sim/Não).
 * Não edite as colunas ID e PIN.
 */

var CONFIG = {
  titulo: 'Bolão da Virada 2026',
  valorAposta: 6,              // R$ por jogo de 6 números
  apostasPorParticipante: 8,
  prazo: '2026-12-29T23:59:59-03:00' // depois disso ninguém registra nem edita
};

var ABA = 'Apostas';
var MENOR = 1, MAIOR = 60, NUMS = 6;
var COLS = ['ID', 'Nome', 'Registrado em', 'Atualizado em', 'Pago', 'PIN'];

// ---------------- HTTP ----------------
function doGet(e) {
  return responder_(function () {
    return { ok: true, config: CONFIG, agora: new Date().toISOString(), participantes: listar_() };
  });
}

function doPost(e) {
  return responder_(function () {
    var dados = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    var lock = LockService.getScriptLock();
    lock.waitLock(20000);
    try {
      if (dados.acao === 'registrar') return registrar_(dados);
      if (dados.acao === 'entrar') return entrar_(dados);
      if (dados.acao === 'editar') return editar_(dados);
      throw erro_('Ação desconhecida.');
    } finally {
      lock.releaseLock();
    }
  });
}

function responder_(fn) {
  var saida;
  try { saida = fn(); }
  catch (err) { saida = { ok: false, erro: err && err.publico ? err.message : 'Erro no servidor. Tente de novo.' }; if (!(err && err.publico)) console.error(err); }
  return ContentService.createTextOutput(JSON.stringify(saida)).setMimeType(ContentService.MimeType.JSON);
}

function erro_(msg) { var e = new Error(msg); e.publico = true; return e; }

// ---------------- Ações ----------------
function registrar_(d) {
  checaPrazo_();
  var nome = limpaNome_(d.nome);
  checaNome_(nome);
  checaPin_(d.pin);
  var apostas = checaApostas_(d.apostas);
  var aba = aba_();
  if (acharLinha_(aba, nome)) throw erro_('Já existe um participante com esse nome. Se for você, use seu PIN para editar.');
  var id = Utilities.getUuid().slice(0, 8);
  var agora = new Date();
  aba.appendRow([id, nome, agora, agora, 'Não', hashPin_(id, d.pin)].concat(apostas.map(formata_)));
  return { ok: true, participante: { id: id, nome: nome, criadoEm: agora.toISOString(), atualizadoEm: agora.toISOString(), pago: false, apostas: apostas } };
}

function entrar_(d) {
  var aba = aba_();
  var nome = limpaNome_(d.nome);
  var linha = acharLinha_(aba, nome);
  if (!linha) throw erro_('Nome não encontrado.');
  autentica_(linha, d.pin);
  return { ok: true, participante: linha.participante };
}

function editar_(d) {
  checaPrazo_();
  var aba = aba_();
  var linha = acharLinha_(aba, limpaNome_(d.nome));
  if (!linha) throw erro_('Nome não encontrado.');
  autentica_(linha, d.pin);
  var apostas = checaApostas_(d.apostas);
  var agora = new Date();
  aba.getRange(linha.numero, 4).setValue(agora);
  aba.getRange(linha.numero, COLS.length + 1, 1, apostas.length).setValues([apostas.map(formata_)]);
  var p = linha.participante;
  p.apostas = apostas; p.atualizadoEm = agora.toISOString();
  return { ok: true, participante: p };
}

// ---------------- Planilha ----------------
function aba_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var aba = ss.getSheetByName(ABA);
  if (!aba) aba = ss.insertSheet(ABA);
  if (aba.getLastRow() === 0) {
    var cab = COLS.slice();
    for (var i = 1; i <= CONFIG.apostasPorParticipante; i++) cab.push('Jogo ' + i);
    aba.appendRow(cab);
    aba.setFrozenRows(1);
    aba.getRange(1, 1, 1, cab.length).setFontWeight('bold');
  }
  return aba;
}

function linhas_(aba) {
  var n = aba.getLastRow() - 1;
  if (n < 1) return [];
  var largura = COLS.length + CONFIG.apostasPorParticipante;
  var valores = aba.getRange(2, 1, n, largura).getValues();
  var out = [];
  for (var i = 0; i < valores.length; i++) {
    var v = valores[i];
    if (!v[0] || !v[1]) continue;
    var apostas = [];
    for (var k = COLS.length; k < largura; k++) {
      var nums = String(v[k]).split(/[^0-9]+/).filter(String).map(Number);
      if (nums.length) apostas.push(nums);
    }
    out.push({
      numero: i + 2,
      pinHash: String(v[5]),
      participante: {
        id: String(v[0]), nome: String(v[1]),
        criadoEm: dataIso_(v[2]), atualizadoEm: dataIso_(v[3]),
        pago: /^(sim|s|x|ok|pago|true)$/i.test(String(v[4]).trim()),
        apostas: apostas
      }
    });
  }
  return out;
}

function listar_() { return linhas_(aba_()).map(function (l) { return l.participante; }); }

function acharLinha_(aba, nome) {
  var alvo = normaliza_(nome);
  var ls = linhas_(aba);
  for (var i = 0; i < ls.length; i++) if (normaliza_(ls[i].participante.nome) === alvo) return ls[i];
  return null;
}

// ---------------- Validações ----------------
function checaPrazo_() {
  if (new Date() > new Date(CONFIG.prazo)) throw erro_('O prazo para registrar e editar apostas terminou.');
}

function checaNome_(nome) {
  var palavras = nome.split(' ').filter(function (w) { return w.length >= 2; });
  if (!/^[A-Za-zÀ-ÖØ-öø-ÿ][A-Za-zÀ-ÖØ-öø-ÿ' .-]+$/.test(nome) || palavras.length < 2 || nome.length > 120)
    throw erro_('Digite o nome completo (nome e sobrenome), só com letras.');
}

function checaPin_(pin) {
  if (!/^[0-9]{4}$/.test(String(pin || ''))) throw erro_('O PIN deve ter 4 números.');
}

function checaApostas_(apostas) {
  if (!Array.isArray(apostas) || apostas.length !== CONFIG.apostasPorParticipante)
    throw erro_('Cada participante faz ' + CONFIG.apostasPorParticipante + ' jogos.');
  var vistos = {};
  return apostas.map(function (a, i) {
    if (!Array.isArray(a) || a.length !== NUMS) throw erro_('O jogo ' + (i + 1) + ' precisa ter 6 números.');
    var nums = a.map(Number).sort(function (x, y) { return x - y; });
    for (var k = 0; k < nums.length; k++) {
      if (nums[k] % 1 !== 0 || nums[k] < MENOR || nums[k] > MAIOR) throw erro_('Os números vão de 01 a 60.');
      if (k && nums[k] === nums[k - 1]) throw erro_('O jogo ' + (i + 1) + ' tem número repetido.');
    }
    var chave = nums.join('-');
    if (vistos[chave]) throw erro_('Os jogos ' + vistos[chave] + ' e ' + (i + 1) + ' são iguais.');
    vistos[chave] = i + 1;
    return nums;
  });
}

// Bloqueia tentativas seguidas de PIN errado (5 erros = 15 minutos de espera)
function autentica_(linha, pin) {
  checaPin_(pin);
  var cache = CacheService.getScriptCache();
  var chave = 'tent_' + linha.participante.id;
  var tent = Number(cache.get(chave) || 0);
  if (tent >= 5) throw erro_('Muitas tentativas erradas. Aguarde 15 minutos.');
  if (hashPin_(linha.participante.id, pin) !== linha.pinHash) {
    cache.put(chave, String(tent + 1), 900);
    throw erro_('PIN incorreto.');
  }
  cache.remove(chave);
}

// ---------------- Utilidades ----------------
function hashPin_(id, pin) {
  var bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, 'bolao:' + id + ':' + pin, Utilities.Charset.UTF_8);
  return bytes.map(function (b) { return ('0' + (b & 255).toString(16)).slice(-2); }).join('');
}

var PARTICULAS = { da: 1, de: 1, 'do': 1, das: 1, dos: 1, e: 1, di: 1, du: 1, van: 1, von: 1 };
function limpaNome_(s) {
  return String(s || '').replace(/\s+/g, ' ').trim().split(' ').map(function (w, i) {
    var l = w.toLowerCase();
    if (i > 0 && PARTICULAS[l]) return l;
    return l.replace(/(^|['-])([a-zà-öø-ÿ])/g, function (m, a, b) { return a + b.toUpperCase(); });
  }).join(' ');
}

function normaliza_(s) {
  return String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
}

function formata_(a) { return a.map(function (n) { return (n < 10 ? '0' : '') + n; }).join(' '); }

function dataIso_(v) { return v instanceof Date ? v.toISOString() : (v ? String(v) : null); }
