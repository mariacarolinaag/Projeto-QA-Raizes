'use strict';
/**
 * API principal – Raízes do Nordeste (sistema simulado para avaliação de qualidade).
 * O pagamento é DESACOPLADO: a API apenas solicita, recebe a resposta, registra e atualiza o status.
 */
const express = require('express');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const regras = require('./regras');
const { criarBanco, verificarSenha } = require('./dados');

const STATUS = {
  AGUARDANDO: 'AGUARDANDO_PAGAMENTO',
  PAGO: 'PAGO',
  PREPARO: 'EM_PREPARO',
  PRONTO: 'PRONTO',
  RETIRADO: 'RETIRADO',
  CANCELADO: 'CANCELADO',
};
const STATUS_VENDA = [STATUS.PAGO, STATUS.PREPARO, STATUS.PRONTO, STATUS.RETIRADO];
const CANAIS = ['APP', 'TOTEM', 'BALCAO', 'PICKUP'];

const MSG = {
  BLOQUEADO: 'Conta bloqueada temporariamente. Tente novamente em 15 minutos.',
  LOGIN_INVALIDO: 'E-mail ou senha incorretos.',
  CARRINHO_VAZIO: 'Adicione pelo menos um item ao pedido.',
  PAGAMENTO_INDISPONIVEL: 'Não foi possível processar o pagamento. Nenhum valor foi cobrado.',
  PAGAMENTO_NEGADO: 'Pagamento não autorizado.',
  ACESSO_NEGADO: 'Acesso negado.',
};

const MAX_TENTATIVAS_LOGIN = 5;
const BLOQUEIO_MS = 15 * 60 * 1000;
const SESSAO_MS = 2 * 60 * 60 * 1000;

function criarApp(opcoes = {}) {
  const pagamentoUrl = opcoes.pagamentoUrl || 'http://127.0.0.1:4000';
  const timeoutPagamentoMs = opcoes.timeoutPagamentoMs || 2000;
  const segredoWebhook = opcoes.segredoWebhook || process.env.WEBHOOK_SECRET || 'segredo-webhook-teste';
  const modoTeste = process.env.NODE_ENV !== 'production';
  const logStream = opcoes.logArquivo ? fs.createWriteStream(opcoes.logArquivo, { flags: 'a' }) : null;

  let db = criarBanco();
  const app = express();
  app.disable('x-powered-by');
  app.set('etag', false);

  // ---------- Observabilidade: log estruturado (JSON) ----------
  function log(evento) {
    if (logStream) logStream.write(JSON.stringify({ ts: new Date().toISOString(), ...evento }) + '\n');
  }
  const erro = (res, status, mensagem, extra = {}) => res.status(status).json({ erro: mensagem, ...extra });

  // ---------- Cabeçalhos de segurança + ID de rastreio ----------
  app.use((req, res, next) => {
    req.id = crypto.randomUUID();
    res.setHeader('X-Request-Id', req.id);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Content-Security-Policy', "default-src 'self'; img-src 'self' data:; frame-ancestors 'none'; form-action 'self'; base-uri 'self'; object-src 'none'");
    res.setHeader('Permissions-Policy', 'geolocation=(self), camera=(), microphone=()');
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    if (req.path.startsWith('/api')) res.setHeader('Cache-Control', 'no-store');
    const inicio = process.hrtime.bigint();
    res.on('finish', () => {
      log({
        nivel: res.statusCode >= 500 ? 'error' : 'info',
        requestId: req.id,
        metodo: req.method,
        rota: req.path,
        status: res.statusCode,
        duracaoMs: Math.round(Number(process.hrtime.bigint() - inicio) / 1e4) / 100,
      });
    });
    next();
  });

  app.use(express.json({ limit: '10kb' }));
  app.use((err, req, res, next) => {
    if (err.type === 'entity.parse.failed') return erro(res, 400, 'JSON inválido.');
    if (err.type === 'entity.too.large') return erro(res, 413, 'Requisição muito grande.');
    return next(err);
  });
  app.use(express.static(path.join(__dirname, '..', 'public')));

  // ---------- Autenticação e autorização ----------
  function lerSessao(req) {
    const m = (req.get('Authorization') || '').match(/^Bearer ([a-f0-9]{64})$/);
    if (!m) return null;
    const s = db.sessoes.get(m[1]);
    if (!s || s.expiraEm < Date.now()) return null;
    return { ...s, token: m[1] };
  }
  function autenticar(...perfis) {
    return (req, res, next) => {
      const s = lerSessao(req);
      if (!s) return erro(res, 401, 'Autenticação necessária.');
      if (perfis.length && !perfis.includes(s.perfil)) return erro(res, 403, MSG.ACESSO_NEGADO);
      req.usuario = s;
      return next();
    };
  }
  const podeAcessarUnidade = (u, unidadeId) =>
    u.perfil === 'FRANQUEADORA' || (u.perfil === 'GERENTE' && u.unidadeId === unidadeId);

  function iguaisSeguro(a, b) {
    const x = Buffer.from(String(a));
    const y = Buffer.from(String(b));
    return x.length === y.length && crypto.timingSafeEqual(x, y);
  }

  /** Em ambiente de teste, permite simular a data (para testar produtos sazonais). */
  function dataReferencia(req) {
    const d = modoTeste && req.get('X-Data-Simulada');
    if (d && /^\d{4}-\d{2}-\d{2}$/.test(d)) return new Date(d + 'T12:00:00');
    return new Date();
  }

  function auditar(usuario, acao, dados) {
    const registro = {
      id: db.auditoria.length + 1,
      dataHora: new Date().toISOString(),
      usuarioId: usuario.id,
      perfil: usuario.perfil,
      acao,
      ...dados,
      unidadeId: dados.unidadeId !== undefined ? dados.unidadeId : usuario.unidadeId,
    };
    db.auditoria.push(registro);
    log({ nivel: 'audit', ...registro });
    return registro;
  }

  const buscarUnidade = (id) => db.unidades.find((u) => u.id === id);
  const buscarProduto = (id) => db.produtos.find((p) => p.id === id);
  const buscarCliente = (id) => db.clientes.find((c) => c.id === id);
  /** Visão pública do pedido: não expõe o vínculo com o cliente (LGPD – minimização). */
  function visaoPedido(p) {
    const { clienteId, ...resto } = p;
    return resto;
  }
  function registrarHistorico(pedido, status, extra = {}) {
    pedido.historico.push({ status, dataHora: new Date().toISOString(), ...extra });
  }

  /** Aplica a resposta do serviço de pagamento. Idempotente por transacaoId. */
  function aplicarResultadoPagamento(pedido, transacaoId, status) {
    if (db.transacoesProcessadas.has(transacaoId)) return { duplicado: true };
    if (pedido.status !== STATUS.AGUARDANDO) return { conflito: true };
    db.transacoesProcessadas.add(transacaoId);
    pedido.transacaoId = transacaoId;

    if (status === 'APROVADO') {
      pedido.status = STATUS.PAGO;
      registrarHistorico(pedido, STATUS.PAGO);
      const estoque = db.estoque[pedido.unidadeId];
      for (const l of pedido.itens) estoque[l.produtoId] = Math.max(0, (estoque[l.produtoId] || 0) - l.quantidade);
      const cliente = pedido.clienteId && buscarCliente(pedido.clienteId);
      if (cliente) {
        pedido.pontosGanhos = regras.calcularPontosGanhos(pedido.total);
        cliente.pontos = Math.max(0, cliente.pontos - pedido.pontosResgatados) + pedido.pontosGanhos;
      }
    } else {
      pedido.status = STATUS.CANCELADO;
      pedido.motivoCancelamento = MSG.PAGAMENTO_NEGADO;
      registrarHistorico(pedido, STATUS.CANCELADO, { motivo: MSG.PAGAMENTO_NEGADO });
    }
    log({ nivel: 'info', evento: 'PAGAMENTO_' + status, pedidoId: pedido.id, transacaoId });
    return { aplicado: true };
  }

  // ================= ROTAS =================

  app.get('/api/saude', async (req, res) => {
    let pagamento = 'indisponivel';
    try {
      const r = await fetch(pagamentoUrl + '/saude', { signal: AbortSignal.timeout(1000) });
      if (r.ok) pagamento = (await r.json()).status;
    } catch (e) { /* serviço externo fora */ }
    res.json({ status: 'ok', pagamento, dataHora: new Date().toISOString() });
  });

  // ---------- Login ----------
  app.post('/api/auth/login', (req, res) => {
    const email = String((req.body && req.body.email) || '').trim().toLowerCase();
    const senha = String((req.body && req.body.senha) || '');
    if (!email || !senha) return erro(res, 400, 'Informe e-mail e senha.');

    const agora = Date.now();
    const t = db.tentativasLogin.get(email) || { falhas: 0, bloqueadoAte: 0 };
    if (t.bloqueadoAte > agora) return erro(res, 423, MSG.BLOQUEADO);

    const usuario = [...db.clientes, ...db.funcionarios].find((u) => u.email === email && !u.anonimizado);
    if (!usuario || !verificarSenha(senha, usuario)) {
      t.falhas += 1;
      if (t.falhas >= MAX_TENTATIVAS_LOGIN) {
        t.falhas = 0;
        t.bloqueadoAte = agora + BLOQUEIO_MS;
        db.tentativasLogin.set(email, t);
        log({ nivel: 'warn', evento: 'CONTA_BLOQUEADA', requestId: req.id });
        return erro(res, 423, MSG.BLOQUEADO);
      }
      db.tentativasLogin.set(email, t);
      return erro(res, 401, MSG.LOGIN_INVALIDO);
    }

    db.tentativasLogin.delete(email);
    const token = crypto.randomBytes(32).toString('hex');
    const perfil = usuario.perfil || 'CLIENTE';
    const sessao = { id: usuario.id, nome: usuario.nome, perfil, unidadeId: usuario.unidadeId || null, expiraEm: agora + SESSAO_MS };
    db.sessoes.set(token, sessao);
    return res.json({ token, usuario: { id: sessao.id, nome: sessao.nome, perfil, unidadeId: sessao.unidadeId } });
  });

  app.post('/api/auth/logout', autenticar(), (req, res) => {
    db.sessoes.delete(req.usuario.token);
    res.status(204).end();
  });

  // ---------- Unidades e cardápio ----------
  app.get('/api/unidades', (req, res) => {
    res.json(db.unidades.map(({ precosRegionais, ...u }) => u));
  });

  app.get('/api/unidades/:id/cardapio', (req, res) => {
    const u = buscarUnidade(req.params.id);
    if (!u) return erro(res, 404, 'Unidade não encontrada.');
    const data = dataReferencia(req);
    const itens = db.produtos
      .filter((p) => regras.verificarDisponibilidade(p, u, db.estoque[u.id], data).ok)
      .map((p) => ({ id: p.id, nome: p.nome, categoria: p.categoria, preco: regras.precoNaUnidade(p, u), sazonal: Array.isArray(p.mesesSazonais) }));
    return res.json({ unidade: { id: u.id, nome: u.nome, cozinha: u.cozinha }, itens });
  });

  // ---------- Pedidos ----------
  app.post('/api/pedidos', (req, res) => {
    const sessao = lerSessao(req);
    const cliente = sessao && sessao.perfil === 'CLIENTE' ? buscarCliente(sessao.id) : null;
    const { unidadeId, itens, pontosResgate = 0, consentimentoMarketing = false, canal = 'APP' } = req.body || {};

    const u = buscarUnidade(unidadeId);
    if (!u) return erro(res, 404, 'Unidade não encontrada.');
    if (!CANAIS.includes(canal)) return erro(res, 400, 'Canal inválido.');
    if (!Array.isArray(itens) || itens.length === 0) return erro(res, 400, MSG.CARRINHO_VAZIO);
    if (itens.length > 30) return erro(res, 400, 'Quantidade de itens acima do permitido.');
    if (typeof consentimentoMarketing !== 'boolean') return erro(res, 400, 'Consentimento inválido.');

    const data = dataReferencia(req);
    const linhas = [];
    for (const it of itens) {
      const quantidade = it && it.quantidade;
      if (!regras.quantidadeValida(quantidade)) {
        return erro(res, 400, `Quantidade inválida. Informe de 1 a ${regras.QTD_MAX_POR_ITEM} unidades por item.`);
      }
      const p = buscarProduto(it.produtoId);
      const disp = regras.verificarDisponibilidade(p, u, db.estoque[u.id], data, quantidade);
      if (!disp.ok) return erro(res, 422, disp.motivo, { produtoId: it.produtoId });
      const preco = regras.precoNaUnidade(p, u);
      linhas.push({ produtoId: p.id, nome: p.nome, precoUnitario: preco, quantidade, subtotal: regras.arredondar(preco * quantidade) });
    }
    const subtotal = regras.calcularSubtotal(linhas);

    let descontoPontos = 0;
    if (pontosResgate !== 0) {
      if (!cliente) return erro(res, 401, 'Faça login para usar seus pontos.');
      const v = regras.validarResgate(cliente.pontos, pontosResgate, subtotal);
      if (!v.ok) return erro(res, 422, v.motivo);
      descontoPontos = regras.calcularDescontoPontos(pontosResgate);
    }

    const agora = new Date().toISOString();
    db.seqPedido += 1;
    const pedido = {
      id: 'PED-' + crypto.randomBytes(6).toString('hex').toUpperCase(),
      numero: db.seqPedido,
      unidadeId: u.id,
      clienteId: cliente ? cliente.id : null,
      canal,
      itens: linhas,
      subtotal,
      pontosResgatados: pontosResgate,
      descontoPontos,
      descontoManual: 0,
      total: regras.arredondar(subtotal - descontoPontos),
      pontosGanhos: 0,
      status: STATUS.AGUARDANDO,
      transacaoId: null,
      criadoEm: agora,
      historico: [{ status: STATUS.AGUARDANDO, dataHora: agora }],
    };
    db.pedidos.set(pedido.id, pedido);

    // LGPD: registro do consentimento (com data e hora) para clientes identificados.
    if (cliente) {
      db.consentimentos.push({ clienteId: cliente.id, finalidade: 'MARKETING', aceito: consentimentoMarketing, dataHora: agora, origem: 'CHECKOUT', canal });
    }
    log({ nivel: 'info', evento: 'PEDIDO_CRIADO', requestId: req.id, pedidoId: pedido.id, unidadeId: u.id, total: pedido.total });
    return res.status(201).json(visaoPedido(pedido));
  });

  app.get('/api/pedidos/:id', (req, res) => {
    const p = db.pedidos.get(req.params.id);
    if (!p) return erro(res, 404, 'Pedido não encontrado.');
    return res.json(visaoPedido(p));
  });

  // ---------- Pagamento (desacoplado) ----------
  app.post('/api/pedidos/:id/pagamento', async (req, res) => {
    const pedido = db.pedidos.get(req.params.id);
    if (!pedido) return erro(res, 404, 'Pedido não encontrado.');
    if (pedido.status !== STATUS.AGUARDANDO) return erro(res, 409, 'Este pedido não está aguardando pagamento.');
    const cartao = String((req.body && req.body.cartao) || '');
    if (!cartao) return erro(res, 400, 'Informe a forma de pagamento.');

    let resposta;
    try {
      const r = await fetch(pagamentoUrl + '/pagamentos', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Idempotency-Key': pedido.id },
        body: JSON.stringify({ pedidoId: pedido.id, valor: pedido.total, cartao }),
        signal: AbortSignal.timeout(timeoutPagamentoMs),
      });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      resposta = await r.json();
      if (!resposta || !resposta.transacaoId || !['APROVADO', 'NEGADO'].includes(resposta.status)) {
        throw new Error('Resposta inválida do serviço de pagamento');
      }
    } catch (e) {
      registrarHistorico(pedido, pedido.status, { evento: 'FALHA_COMUNICACAO_PAGAMENTO' });
      log({ nivel: 'error', evento: 'FALHA_PAGAMENTO', requestId: req.id, pedidoId: pedido.id, detalhe: e.name === 'TimeoutError' ? 'timeout' : e.message });
      return erro(res, 503, MSG.PAGAMENTO_INDISPONIVEL, { pedido: visaoPedido(pedido) });
    }

    aplicarResultadoPagamento(pedido, resposta.transacaoId, resposta.status);
    if (resposta.status === 'NEGADO') return erro(res, 402, MSG.PAGAMENTO_NEGADO, { pedido: visaoPedido(pedido) });
    return res.json(visaoPedido(pedido));
  });

  /** Notificação assíncrona do serviço de pagamento (webhook). Ignora duplicatas. */
  app.post('/api/pagamentos/webhook', (req, res) => {
    if (!iguaisSeguro(req.get('X-Webhook-Secret') || '', segredoWebhook)) {
      return erro(res, 401, 'Assinatura do webhook inválida.');
    }
    const { transacaoId, pedidoId, status } = req.body || {};
    if (!transacaoId || !pedidoId || !['APROVADO', 'NEGADO'].includes(status)) return erro(res, 400, 'Notificação inválida.');
    const pedido = db.pedidos.get(pedidoId);
    if (!pedido) return erro(res, 404, 'Pedido não encontrado.');
    const r = aplicarResultadoPagamento(pedido, transacaoId, status);
    if (r.duplicado) return res.json({ duplicado: true, mensagem: 'Notificação já processada.', pedido: visaoPedido(pedido) });
    if (r.conflito) return erro(res, 409, 'Este pedido não está aguardando pagamento.');
    return res.json({ duplicado: false, pedido: visaoPedido(pedido) });
  });

  // ---------- Operação da loja (gerente / franqueadora) ----------
  app.get('/api/unidades/:id/cozinha', autenticar('GERENTE', 'FRANQUEADORA'), (req, res) => {
    if (!buscarUnidade(req.params.id)) return erro(res, 404, 'Unidade não encontrada.');
    if (!podeAcessarUnidade(req.usuario, req.params.id)) return erro(res, 403, MSG.ACESSO_NEGADO);
    const fila = [...db.pedidos.values()]
      .filter((p) => p.unidadeId === req.params.id && [STATUS.PAGO, STATUS.PREPARO].includes(p.status))
      .sort((a, b) => a.criadoEm.localeCompare(b.criadoEm))
      .map(visaoPedido);
    return res.json(fila);
  });

  function pedidoDaLoja(req, res) {
    const p = db.pedidos.get(req.params.id);
    if (!p) { erro(res, 404, 'Pedido não encontrado.'); return null; }
    if (!podeAcessarUnidade(req.usuario, p.unidadeId)) { erro(res, 403, MSG.ACESSO_NEGADO); return null; }
    return p;
  }

  app.patch('/api/pedidos/:id/status', autenticar('GERENTE', 'FRANQUEADORA'), (req, res) => {
    const p = pedidoDaLoja(req, res);
    if (!p) return undefined;
    const novo = req.body && req.body.status;
    if (!regras.transicaoValida(p.status, novo)) return erro(res, 409, 'Transição de status inválida.');
    p.status = novo;
    registrarHistorico(p, novo, { usuarioId: req.usuario.id });
    return res.json(visaoPedido(p));
  });

  app.post('/api/pedidos/:id/cancelar', autenticar('GERENTE', 'FRANQUEADORA'), (req, res) => {
    const p = pedidoDaLoja(req, res);
    if (!p) return undefined;
    const motivo = String((req.body && req.body.motivo) || '').trim();
    if (motivo.length < 5) return erro(res, 400, 'Informe o motivo do cancelamento.');
    if (![STATUS.AGUARDANDO, STATUS.PAGO, STATUS.PREPARO].includes(p.status)) {
      return erro(res, 409, 'Este pedido não pode mais ser cancelado.');
    }
    const statusAnterior = p.status;
    if (statusAnterior !== STATUS.AGUARDANDO) {
      // Já pago: devolve estoque e pontos e marca estorno para o serviço externo.
      const estoque = db.estoque[p.unidadeId];
      for (const l of p.itens) estoque[l.produtoId] = (estoque[l.produtoId] || 0) + l.quantidade;
      const cliente = p.clienteId && buscarCliente(p.clienteId);
      if (cliente) cliente.pontos = Math.max(0, cliente.pontos - p.pontosGanhos) + p.pontosResgatados;
      p.estornoSolicitado = true;
    }
    p.status = STATUS.CANCELADO;
    p.motivoCancelamento = motivo;
    registrarHistorico(p, STATUS.CANCELADO, { motivo, usuarioId: req.usuario.id });
    auditar(req.usuario, 'CANCELAMENTO_PEDIDO', { unidadeId: p.unidadeId, pedidoId: p.id, statusAnterior, valor: p.total, motivo });
    return res.json(visaoPedido(p));
  });

  app.post('/api/pedidos/:id/desconto', autenticar('GERENTE', 'FRANQUEADORA'), (req, res) => {
    const p = pedidoDaLoja(req, res);
    if (!p) return undefined;
    if (p.status !== STATUS.AGUARDANDO) return erro(res, 409, 'Desconto só pode ser aplicado antes do pagamento.');
    const valor = req.body && req.body.valor;
    const motivo = String((req.body && req.body.motivo) || '').trim();
    if (motivo.length < 5) return erro(res, 400, 'Informe o motivo do desconto.');
    const v = regras.validarDescontoManual(valor, p.subtotal, p.descontoManual);
    if (!v.ok) return erro(res, 422, v.motivo);
    const totalAnterior = p.total;
    p.descontoManual = regras.arredondar(p.descontoManual + valor);
    p.total = regras.arredondar(p.subtotal - p.descontoPontos - p.descontoManual);
    auditar(req.usuario, 'DESCONTO_MANUAL', { unidadeId: p.unidadeId, pedidoId: p.id, valor, totalAnterior, totalNovo: p.total, motivo });
    return res.json(visaoPedido(p));
  });

  app.patch('/api/unidades/:id/estoque/:produtoId', autenticar('GERENTE', 'FRANQUEADORA'), (req, res) => {
    const u = buscarUnidade(req.params.id);
    if (!u || !buscarProduto(req.params.produtoId)) return erro(res, 404, 'Unidade ou produto não encontrado.');
    if (!podeAcessarUnidade(req.usuario, u.id)) return erro(res, 403, MSG.ACESSO_NEGADO);
    const quantidade = req.body && req.body.quantidade;
    const motivo = String((req.body && req.body.motivo) || '').trim();
    if (!Number.isInteger(quantidade) || quantidade < 0 || quantidade > 100000) return erro(res, 400, 'Quantidade inválida.');
    if (motivo.length < 5) return erro(res, 400, 'Informe o motivo do ajuste.');
    const anterior = db.estoque[u.id][req.params.produtoId] || 0;
    db.estoque[u.id][req.params.produtoId] = quantidade;
    auditar(req.usuario, 'AJUSTE_ESTOQUE', { unidadeId: u.id, produtoId: req.params.produtoId, quantidadeAnterior: anterior, quantidadeNova: quantidade, motivo });
    return res.json({ unidadeId: u.id, produtoId: req.params.produtoId, quantidade });
  });

  app.get('/api/auditoria', autenticar('GERENTE', 'FRANQUEADORA'), (req, res) => {
    let lista = db.auditoria;
    if (req.usuario.perfil === 'GERENTE') lista = lista.filter((a) => a.unidadeId === req.usuario.unidadeId);
    if (req.query.pedidoId) lista = lista.filter((a) => a.pedidoId === req.query.pedidoId);
    if (req.query.acao) lista = lista.filter((a) => a.acao === req.query.acao);
    res.json(lista);
  });

  // ---------- Matriz: relatório consolidado e ANONIMIZADO ----------
  app.get('/api/relatorios/vendas', autenticar('FRANQUEADORA'), (req, res) => {
    const vendas = [...db.pedidos.values()].filter((p) => STATUS_VENDA.includes(p.status));
    const porUnidade = db.unidades.map((u) => {
      const doLocal = vendas.filter((p) => p.unidadeId === u.id);
      const faturamento = regras.arredondar(doLocal.reduce((s, p) => s + p.total, 0));
      return { unidadeId: u.id, unidade: u.nome, regiao: u.regiao, pedidos: doLocal.length, faturamento, ticketMedio: doLocal.length ? regras.arredondar(faturamento / doLocal.length) : 0 };
    });
    const contagem = {};
    for (const p of vendas) for (const l of p.itens) contagem[l.nome] = (contagem[l.nome] || 0) + l.quantidade;
    const maisVendidos = Object.entries(contagem).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([produto, quantidade]) => ({ produto, quantidade }));
    res.json({ geradoEm: new Date().toISOString(), porUnidade, maisVendidos });
  });

  // ---------- LGPD: acesso a dados pessoais (auditado) ----------
  app.get('/api/clientes/:id', autenticar('FRANQUEADORA'), (req, res) => {
    const c = buscarCliente(req.params.id);
    if (!c || c.anonimizado) return erro(res, 404, 'Cliente não encontrado.');
    auditar(req.usuario, 'ACESSO_DADOS_PESSOAIS', { unidadeId: null, clienteId: c.id, finalidade: String(req.query.finalidade || 'não informada').slice(0, 100) });
    res.json({ id: c.id, nome: c.nome, email: c.email, telefone: c.telefone, pontos: c.pontos });
  });

  app.get('/api/me', autenticar('CLIENTE'), (req, res) => {
    const c = buscarCliente(req.usuario.id);
    res.json({ id: c.id, nome: c.nome, email: c.email, telefone: c.telefone, pontos: c.pontos });
  });

  app.get('/api/me/consentimentos', autenticar('CLIENTE'), (req, res) => {
    res.json(db.consentimentos.filter((c) => c.clienteId === req.usuario.id));
  });

  /** Direito de eliminação (LGPD art. 18): anonimiza o titular e desvincula seus pedidos. */
  app.delete('/api/me', autenticar('CLIENTE'), (req, res) => {
    const c = buscarCliente(req.usuario.id);
    Object.assign(c, { nome: 'Titular anonimizado', email: `anonimizado-${c.id}@invalido`, telefone: null, pontos: 0, anonimizado: true });
    for (const p of db.pedidos.values()) if (p.clienteId === c.id) p.clienteId = null;
    for (const [token, s] of db.sessoes) if (s.id === c.id) db.sessoes.delete(token);
    auditar(req.usuario, 'ANONIMIZACAO_TITULAR', { unidadeId: null, clienteId: c.id });
    res.json({ mensagem: 'Seus dados pessoais foram anonimizados.' });
  });

  // ---------- Apoio aos testes (desativado em produção) ----------
  if (modoTeste) {
    app.post('/api/test/reset', (req, res) => {
      db = criarBanco();
      res.status(204).end();
    });
  }

  app.use('/api', (req, res) => erro(res, 404, 'Rota não encontrada.'));
  // DEF-01 (OWASP ZAP): o 404 padrão do Express trocava a CSP por uma política incompleta.
  // Resposta 404 própria preserva os cabeçalhos de segurança definidos acima.
  app.use((req, res) => res.status(404).type('text/plain').send('Página não encontrada.'));
  app.use((err, req, res, next) => { // eslint-disable-line no-unused-vars
    log({ nivel: 'error', requestId: req.id, evento: 'ERRO_INTERNO', detalhe: err.message });
    erro(res, 500, 'Erro interno. Tente novamente.');
  });

  return app;
}

module.exports = { criarApp, STATUS, MSG };
