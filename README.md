# Bolão da Virada

Site para controlar as apostas e as cotas do bolão da Mega da Virada da empresa.

- Cada participante digita o **nome completo** e escolhe **8 apostas de 6 números** (de 01 a 60, como no volante da Mega-Sena).
- **Banco de dados**: o arquivo `data/apostas.json` deste repositório (histórico completo pelos commits). Cada aparelho guarda também uma cópia local.
- **Organizador** (aba "Organizador"): entra com um token do GitHub, importa os códigos enviados pelos participantes, marca pagamentos, configura valor/prazo, confere o resultado e exporta CSV.

## Como funciona o envio
1. O participante registra as apostas no próprio celular e recebe um **código** (botão de WhatsApp pronto).
2. O organizador cola o código na aba "Organizador" → as apostas são gravadas em `data/apostas.json`.
3. Num aparelho em que o organizador já entrou com o token, as apostas vão direto para o banco.

## Configuração
`assets/config.js`: número de WhatsApp do organizador (opcional). O repositório é detectado pelo endereço do GitHub Pages.
