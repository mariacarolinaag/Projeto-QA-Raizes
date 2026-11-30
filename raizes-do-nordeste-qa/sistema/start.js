'use strict';
/**
 * Sobe os dois serviços:
 *   - API principal (porta 3000)  -> http://127.0.0.1:3000
 *   - Pagamento simulado (porta 4000), externo à API principal
 */
const fs = require('fs');
const path = require('path');
const { criarApp } = require('./src/app');
const { criarSimulador } = require('./src/pagamento-simulado');

const HOST = '127.0.0.1';
const PORTA = Number(process.env.PORTA) || 3000;
const PORTA_PAGAMENTO = Number(process.env.PORTA_PAGAMENTO) || 4000;

const pastaLogs = path.join(__dirname, 'logs');
fs.mkdirSync(pastaLogs, { recursive: true });

criarSimulador().listen(PORTA_PAGAMENTO, HOST, () => {
  console.log(`Pagamento simulado em http://${HOST}:${PORTA_PAGAMENTO}`);
});

criarApp({
  pagamentoUrl: `http://${HOST}:${PORTA_PAGAMENTO}`,
  logArquivo: path.join(pastaLogs, 'api.log'),
}).listen(PORTA, HOST, () => {
  console.log(`Raízes do Nordeste (API + tela) em http://${HOST}:${PORTA}`);
});
