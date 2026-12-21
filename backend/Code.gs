/**
 * Bolão da Virada — banco de dados em Google Planilhas.
 *
 * Como instalar (uma vez):
 *  1. Na planilha do bolão: Extensões → Apps Script. Apague o que houver e cole este arquivo.
 *  2. Salve. Clique em Implantar → Nova implantação → tipo "App da Web".
 *     Executar como: Eu.   Quem pode acessar: Qualquer pessoa.
 *  3. Autorize e copie a URL que termina em /exec. Ela vai no arquivo assets/config.js do site.
 *
 *  4. ÁREA DO ORGANIZADOR: a senha fica na célula B2 da aba "Organizador" desta planilha
 *     (mínimo 6 caracteres). Ela NÃO fica no site. Para trocar, é só mudar a célula.
 *
 * A aba "Apostas" é criada sozinha. Cada cota = 8 jogos. O organizador marca a coluna "Pago" (Sim/Não).
 * Não edite as colunas ID e PIN.
 */

// Senha da área do organizador (aba escondida do site: endereço do site + #organizador).
// Fica na célula B2 da aba "Organizador" da planilha. Esta linha só vale se a célula estiver vazia.
var SENHA_ORGANIZADOR = 'COLOQUE-SUA-SENHA-AQUI';

var CONFIG = {
  titulo: 'Bolão da Virada 2026',
  valorAposta: 6,              // R$ por jogo de 6 números
  apostasPorParticipante: 8,   // jogos em cada cota (cota = 8 x R$ 6 = R$ 48)
  maxCotas: 10,                // máximo de cotas por pessoa
  prazo: '2026-12-29T23:59:59-03:00' // depois disso ninguém registra nem edita
};

var ABA = 'Apostas';
var MENOR = 1, MAIOR = 60, NUMS = 6;
var COLS = ['ID', 'Nome', 'Registrado em', 'Atualizado em', 'Cotas', 'Valor (R$)', 'Pago', 'PIN'];
var C = { id: 0, nome: 1, criado: 2, atualizado: 3, cotas: 4, valor: 5, pago: 6, pin: 7 };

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
      if (String(dados.acao).indexOf('admin_') === 0) return admin_(dados);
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
  var cotas = apostas.length / CONFIG.apostasPorParticipante;
  garanteColunas_(aba, apostas.length);
  aba.appendRow([id, nome, agora, agora, cotas, cotas * CONFIG.apostasPorParticipante * CONFIG.valorAposta, 'Não', hashPin_(id, d.pin)].concat(apostas.map(formata_)));
  return { ok: true, participante: { id: id, nome: nome, criadoEm: agora.toISOString(), atualizadoEm: agora.toISOString(), cotas: cotas, pago: false, apostas: apostas } };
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
  var cotas = apostas.length / CONFIG.apostasPorParticipante;
  var largura = garanteColunas_(aba, apostas.length);
  var jogos = apostas.map(formata_);
  while (jogos.length < largura - COLS.length) jogos.push('');
  aba.getRange(linha.numero, C.atualizado + 1, 1, 3).setValues([[agora, cotas, cotas * CONFIG.apostasPorParticipante * CONFIG.valorAposta]]);
  aba.getRange(linha.numero, COLS.length + 1, 1, jogos.length).setValues([jogos]);
  var p = linha.participante;
  p.apostas = apostas; p.cotas = cotas; p.atualizadoEm = agora.toISOString();
  return { ok: true, participante: p };
}

// ---------------- Organizador ----------------
function admin_(d) {
  checaSenha_(d.senha);
  var aba = aba_();
  if (d.acao !== 'admin_listar') {
    var linha = null, ls = linhas_(aba);
    for (var i = 0; i < ls.length; i++) if (ls[i].participante.id === String(d.id || '')) linha = ls[i];
    if (!linha) throw erro_('Participante não encontrado. Atualize a lista.');
    if (d.acao === 'admin_pago') aba.getRange(linha.numero, C.pago + 1).setValue(d.pago ? 'Sim' : 'Não');
    else if (d.acao === 'admin_pin') {
      checaPin_(d.pin);
      aba.getRange(linha.numero, C.pin + 1).setValue(hashPin_(linha.participante.id, d.pin));
      CacheService.getScriptCache().remove('tent_' + linha.participante.id);
    }
    else if (d.acao === 'admin_excluir') aba.deleteRow(linha.numero);
    else throw erro_('Ação desconhecida.');
  }
  return { ok: true, config: CONFIG, agora: new Date().toISOString(), participantes: linhas_(aba).map(function (l) { return l.participante; }) };
}

// 10 senhas erradas seguidas = 15 minutos de espera
function senhaOrganizador_() {
  var aba = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('Organizador');
  var s = aba ? String(aba.getRange('B2').getValue()).trim() : '';
  return s || String(SENHA_ORGANIZADOR || '');
}

function checaSenha_(senha) {
  var certa = senhaOrganizador_();
  if (!certa || certa === 'COLOQUE-SUA-SENHA-AQUI' || certa.length < 6)
    throw erro_('A senha do organizador ainda não foi definida (célula B2 da aba "Organizador" da planilha).');
  var cache = CacheService.getScriptCache();
  var tent = Number(cache.get('tent_admin') || 0);
  if (tent >= 10) throw erro_('Muitas tentativas erradas. Aguarde 15 minutos.');
  if (String(senha || '').trim() !== certa) {
    cache.put('tent_admin', String(tent + 1), 900);
    throw erro_('Senha incorreta.');
  }
}

// ---------------- Planilha ----------------
function aba_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var aba = ss.getSheetByName(ABA);
  if (!aba) aba = ss.insertSheet(ABA);
  migraVersaoAntiga_(aba);
  var vazia = aba.getLastRow() <= 1;
  var atual = aba.getLastRow() ? String(aba.getRange(1, C.cotas + 1).getValue()) : '';
  if (vazia && atual !== COLS[C.cotas]) {
    // primeira vez, ou cabeçalho da versão antiga sem dados: (re)cria o cabeçalho
    if (aba.getLastRow()) aba.deleteRow(1);
    var cab = COLS.slice();
    for (var i = 1; i <= CONFIG.apostasPorParticipante; i++) cab.push('Jogo ' + i);
    aba.insertRowBefore(1);
    aba.getRange(1, 1, 1, cab.length).setValues([cab]).setFontWeight('bold');
    aba.setFrozenRows(1);
  }
  return aba;
}

// Versão antiga da planilha (ID, Nome, Registrado, Atualizado, Pago, PIN, Jogos...) com dados:
// insere as colunas Cotas e Valor sem perder nada.
function migraVersaoAntiga_(aba) {
  if (aba.getLastRow() < 2) return;
  var cab = aba.getRange(1, 1, 1, 6).getValues()[0];
  if (String(cab[4]) !== 'Pago' || String(cab[5]) !== 'PIN') return;
  aba.insertColumnsAfter(4, 2);
  aba.getRange(1, 5, 1, 2).setValues([['Cotas', 'Valor (R$)']]).setFontWeight('bold');
  var n = aba.getLastRow() - 1, largura = aba.getLastColumn();
  var dados = aba.getRange(2, COLS.length + 1, n, largura - COLS.length).getValues();
  var novos = dados.map(function (linha) {
    var jogos = linha.filter(function (v) { return String(v).trim() !== ''; }).length;
    var cotas = Math.max(1, Math.ceil(jogos / CONFIG.apostasPorParticipante));
    return [cotas, cotas * CONFIG.apostasPorParticipante * CONFIG.valorAposta];
  });
  aba.getRange(2, 5, n, 2).setValues(novos);
}

// garante colunas "Jogo N" suficientes no cabeçalho; devolve a largura total
function garanteColunas_(aba, nJogos) {
  var largura = Math.max(aba.getLastColumn(), COLS.length + CONFIG.apostasPorParticipante);
  var precisa = COLS.length + nJogos;
  if (precisa > largura) {
    var cab = [];
    for (var j = largura - COLS.length + 1; j <= nJogos; j++) cab.push('Jogo ' + j);
    aba.getRange(1, largura + 1, 1, cab.length).setValues([cab]).setFontWeight('bold');
    largura = precisa;
  }
  return largura;
}

function linhas_(aba) {
  var n = aba.getLastRow() - 1;
  if (n < 1) return [];
  var largura = Math.max(aba.getLastColumn(), COLS.length);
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
      pinHash: String(v[C.pin]),
      participante: {
        id: String(v[C.id]), nome: String(v[C.nome]),
        criadoEm: dataIso_(v[C.criado]), atualizadoEm: dataIso_(v[C.atualizado]),
        cotas: Math.ceil(apostas.length / CONFIG.apostasPorParticipante),
        pago: /^(sim|s|x|ok|pago|true)$/i.test(String(v[C.pago]).trim()),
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
  var q = CONFIG.apostasPorParticipante;
  if (!Array.isArray(apostas) || !apostas.length || apostas.length % q !== 0)
    throw erro_('Cada cota tem ' + q + ' jogos completos.');
  if (apostas.length / q > CONFIG.maxCotas) throw erro_('O máximo é ' + CONFIG.maxCotas + ' cotas por pessoa.');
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
