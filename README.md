# Bolão da Virada

Site para o bolão da Mega da Virada da empresa: https://smdmanaus-boop.github.io/bolao-da-virada/

- Cada participante digita o **nome completo**, cria um **PIN de 4 números** e compra uma ou mais **cotas** (até 10). Cada cota tem **8 jogos de 6 números** (de 01 a 60, como no volante da Mega-Sena) e custa R$ 48,00. O prêmio é dividido por cota.
- Os jogos ficam gravados na hora, e o participante pode alterá-los com o PIN até **29/12 às 23h59** (horário de Brasília).
- A aba **Participantes** mostra todos os jogos, quem já pagou e confere o resultado do sorteio.

## Banco de dados
Uma planilha Google com o script `backend/Code.gs` (Google Apps Script). O script valida tudo no servidor: prazo, PIN, nomes repetidos, números de 01 a 60 e múltiplos de 8 jogos (cotas).

- O organizador marca o pagamento escrevendo **Sim** na coluna **Pago** da planilha.
- Não altere as colunas **ID** e **PIN**.
- Para mudar prazo, valor ou número de jogos, edite o bloco `CONFIG` no topo do script e publique uma nova versão.

### Instalar o script (uma vez)
1. Abra a planilha → **Extensões → Apps Script**.
2. Apague o conteúdo e cole o arquivo `backend/Code.gs`. Salve.
3. **Implantar → Nova implantação** → tipo **App da Web** → Executar como **Eu**, Quem pode acessar **Qualquer pessoa** → **Implantar** e autorize.
4. Copie a URL que termina em `/exec` e coloque em `assets/config.js` (`apiUrl`).

Depois de alterar o script, use **Implantar → Gerenciar implantações → editar → Nova versão** para manter a mesma URL.
