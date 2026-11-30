'use strict';
/**
 * SERVIÇO DE PAGAMENTO SIMULADO (externo ao sistema principal).
 * Nenhum pagamento real é processado. Serve apenas para avaliar o fluxo de qualidade.
 *
 * Cartões de teste:
 *   TESTE-APROVADO -> APROVADO
 *   TESTE-NEGADO   -> NEGADO
 *   qualquer outro -> NEGADO (cartão inválido)
 *
 * Modos (POST /admin/modo):
 *   normal      -> responde normalmente
 *   fora_do_ar  -> responde HTTP 503
 *   lento       -> demora mais que o timeout do sistema principal
 *
 * Idempotência: o mesmo cabeçalho Idempotency-Key sempre devolve a mesma transação
 * (evita cobrança duplicada em novas tentativas).
 */
const express = require('express');
const crypto = require('crypto');

const MODOS = ['normal', 'fora_do_ar', 'lento'];

function criarSimulador({ atrasoLentoMs = 5000 } = {}) {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '10kb' }));

  let modo = 'normal';
  let transacoes = new Map(); // Idempotency-Key -> transação

  app.get('/saude', (req, res) => res.json({ status: modo === 'fora_do_ar' ? 'indisponivel' : 'ok', modo }));

  app.post('/pagamentos', async (req, res) => {
    if (modo === 'fora_do_ar') return res.status(503).json({ erro: 'Serviço de pagamento indisponível' });

    const chave = req.get('Idempotency-Key');
    const { pedidoId, valor, cartao } = req.body || {};
    if (!chave || !pedidoId || typeof valor !== 'number' || valor <= 0) {
      return res.status(400).json({ erro: 'Requisição de pagamento inválida' });
    }
    if (transacoes.has(chave)) return res.json(transacoes.get(chave));

    if (modo === 'lento') {
      let clienteDesistiu = false;
      res.on('close', () => { if (!res.writableFinished) clienteDesistiu = true; });
      await new Promise((r) => setTimeout(r, atrasoLentoMs));
      // Se o sistema principal já desistiu (timeout), a transação é descartada: nada é cobrado.
      if (clienteDesistiu) return;
    }

    const aprovado = cartao === 'TESTE-APROVADO';
    const transacao = {
      transacaoId: 'TRX-' + crypto.randomUUID(),
      pedidoId,
      valor,
      status: aprovado ? 'APROVADO' : 'NEGADO',
      motivo: aprovado ? null : (cartao === 'TESTE-NEGADO' ? 'Recusado pelo emissor' : 'Cartão inválido'),
      dataHora: new Date().toISOString(),
    };
    transacoes.set(chave, transacao);
    res.json(transacao);
  });

  // ---- Rotas de controle para os testes ----
  app.get('/admin/transacoes', (req, res) => {
    const lista = [...transacoes.values()];
    res.json(req.query.pedidoId ? lista.filter((t) => t.pedidoId === req.query.pedidoId) : lista);
  });

  app.post('/admin/modo', (req, res) => {
    const novo = req.body && req.body.modo;
    if (!MODOS.includes(novo)) return res.status(400).json({ erro: 'Modo inválido. Use: ' + MODOS.join(', ') });
    modo = novo;
    res.json({ modo });
  });

  app.post('/admin/reset', (req, res) => {
    modo = 'normal';
    transacoes = new Map();
    res.status(204).end();
  });

  return app;
}

module.exports = { criarSimulador };
