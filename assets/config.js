// Endereço do banco de dados (Google Apps Script implantado como App da Web).
// Veja backend/Code.gs para instalar. Termina em /exec.
window.BOLAO_CONFIG = {
  // Dados do PIX do organizador, para a nota de pagamento (QR Code e "copia e cola").
  // Deixe a chave vazia para não mostrar o PIX.
  pix: {
    chave: "",   // CPF, celular (+5592...), e-mail ou chave aleatória
    nome: "SILVANA MARINHO DINIZ",  // nome de quem recebe (até 25 letras)
    cidade: "MANAUS"   // cidade de quem recebe (até 15 letras)
  },
  apiUrl: "https://script.google.com/macros/s/AKfycbxXEb_6o5x3f_cc8kqjsHY50gGRjqO8fHKPkPE-WwcM3wQthPxv5O3S_OygxMyxkJVliQ/exec"
};
