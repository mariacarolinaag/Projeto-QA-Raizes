'use strict';
/**
 * Gera a coleção Postman (v2.1) dos testes de API / integração / sistema.
 * Uso: node testes/api/gerar-colecao.js
 * A coleção gerada pode ser importada no Postman ou executada com o Newman.
 */
const fs = require('fs');
const path = require('path');

const DATA_NOV = { key: 'X-Data-Simulada', value: '2026-11-24' };
const auth = (v) => ({ key: 'Authorization', value: `Bearer {{${v}}}` });
const js = (v) => JSON.stringify(v);

// ---------- trechos de teste reutilizáveis ----------
const st = (n) => `pm.test(${js('Status HTTP ' + n)}, () => pm.response.to.have.status(${n}));`;
const msg = (m) => `pm.test(${js('Mensagem: "' + m + '"')}, () => pm.expect(pm.response.json().erro).to.eql(${js(m)}));`;
const tempo = (ms) => `pm.test(${js('Tempo de resposta < ' + ms + ' ms')}, () => pm.expect(pm.response.responseTime).to.be.below(${ms}));`;
const espera = (ms) => `setTimeout(() => {}, ${ms});`;

function req(name, method, url, { body, headers = [], tests = [], pre = [], desc } = {}) {
  const header = [...headers];
  if (body !== undefined) header.push({ key: 'Content-Type', value: 'application/json' });
  const item = { name, request: { method, header, url } };
  if (desc) item.request.description = desc;
  if (body !== undefined) {
    item.request.body = { mode: 'raw', raw: typeof body === 'string' ? body : JSON.stringify(body, null, 2), options: { raw: { language: 'json' } } };
  }
  item.event = [];
  if (pre.length) item.event.push({ listen: 'prerequest', script: { type: 'text/javascript', exec: pre } });
  if (tests.length) item.event.push({ listen: 'test', script: { type: 'text/javascript', exec: tests } });
  return item;
}
const pasta = (name, description, item) => ({ name, description, item });
const API = '{{baseUrl}}/api';
const PAG = '{{pagUrl}}';

const login = (nome, email, variavel, senha = 'Teste@123') =>
  req(nome, 'POST', `${API}/auth/login`, {
    body: { email, senha },
    tests: [st(200), `pm.environment.set(${js(variavel)}, pm.response.json().token);`],
  });

const criarPedido = (nome, variavel, corpo, extra = {}) =>
  req(nome, 'POST', `${API}/pedidos`, {
    body: corpo,
    headers: [DATA_NOV, ...(extra.headers || [])],
    tests: [st(201), `const p = pm.response.json(); pm.environment.set(${js(variavel)}, p.id);`, ...(extra.tests || [])],
  });

const colecao = {
  info: {
    name: 'Raízes do Nordeste – Testes de API, Integração e Sistema',
    description: 'Feature: Realização de Pedido com Pagamento Simulado. Cada requisição referencia o critério de aceitação (CA), requisito (RF/RNF/RQ) e caso de teste (CT-API).',
    schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json',
  },
  item: [
    pasta('00 · Preparação do ambiente', 'Reinicia a massa de dados para garantir testes reprodutíveis.', [
      req('Reiniciar dados da API', 'POST', `${API}/test/reset`, { tests: [st(204)] }),
      req('Reiniciar serviço de pagamento simulado', 'POST', `${PAG}/admin/reset`, { tests: [st(204)] }),
      req('CT-API-01 · Saúde da API e do serviço de pagamento (RQ08)', 'GET', `${API}/saude`, {
        tests: [st(200), tempo(1000), "pm.test('API e pagamento operacionais', () => { const r = pm.response.json(); pm.expect(r.status).to.eql('ok'); pm.expect(r.pagamento).to.eql('ok'); });",
          "pm.test('Resposta possui ID de rastreio (X-Request-Id)', () => pm.response.to.have.header('X-Request-Id'));"],
      }),
      login('Login – cliente Ana (300 pontos)', 'ana@teste.com', 'tokenAna'),
      login('Login – cliente Bruno (50 pontos)', 'bruno@teste.com', 'tokenBruno'),
      login('Login – gerente Recife (u1)', 'gerente.boaviagem@raizes.com', 'tokenGerenteU1'),
      login('Login – gerente Caruaru (u2)', 'gerente.caruaru@raizes.com', 'tokenGerenteU2'),
      login('Login – franqueadora (matriz)', 'matriz@raizes.com', 'tokenMatriz'),
    ]),

    pasta('01 · Autenticação', 'Login válido e inválido.', [
      req('CT-API-02 · Login com credenciais válidas', 'POST', `${API}/auth/login`, {
        body: { email: 'ana@teste.com', senha: 'Teste@123' },
        tests: [st(200), "pm.test('Retorna token e perfil CLIENTE', () => { const r = pm.response.json(); pm.expect(r.token).to.match(/^[a-f0-9]{64}$/); pm.expect(r.usuario.perfil).to.eql('CLIENTE'); });",
          "pm.test('Não devolve senha nem hash', () => pm.expect(pm.response.text()).to.not.match(/hash|senha|sal/i));"],
      }),
      req('CT-API-03 · Login com senha inválida', 'POST', `${API}/auth/login`, {
        body: { email: 'ana@teste.com', senha: '123errada' },
        tests: [st(401), msg('E-mail ou senha incorretos.')],
      }),
      req('CT-API-04 · Login com e-mail inexistente (mesma mensagem – evita enumeração)', 'POST', `${API}/auth/login`, {
        body: { email: 'naoexiste@teste.com', senha: 'qualquer' },
        tests: [st(401), msg('E-mail ou senha incorretos.')],
      }),
      req('CT-API-05 · Login sem informar senha', 'POST', `${API}/auth/login`, {
        body: { email: 'ana@teste.com' },
        tests: [st(400), msg('Informe e-mail e senha.')],
      }),
    ]),

    pasta('02 · Cardápio por unidade (RF01, RF02)', 'Cada unidade exibe somente o que pode vender.', [
      req('CT-API-06 · Listar unidades (RF01)', 'GET', `${API}/unidades`, {
        tests: [st(200), tempo(2000), "pm.test('Retorna 3 unidades', () => pm.expect(pm.response.json()).to.have.lengthOf(3));"],
      }),
      req('CT-API-07 · CA01 – Cardápio Recife (cozinha completa, novembro)', 'GET', `${API}/unidades/u1/cardapio`, {
        headers: [DATA_NOV],
        tests: [st(200), tempo(2000),
          "const ids = pm.response.json().itens.map(i => i.id);",
          "pm.test('Exibe cuscuz e café da manhã completo', () => pm.expect(ids).to.include.members(['p2','p7']));",
          "pm.test('Não exibe produtos juninos em novembro', () => pm.expect(ids).to.not.include.members(['p6']) && pm.expect(ids).to.not.include('p8'));"],
      }),
      req('CT-API-08 · CA02 – Cardápio Caruaru (cozinha reduzida)', 'GET', `${API}/unidades/u2/cardapio`, {
        headers: [DATA_NOV],
        tests: [st(200),
          "const ids = pm.response.json().itens.map(i => i.id);",
          "pm.test('Não exibe produtos que exigem cozinha completa', () => { pm.expect(ids).to.not.include('p2'); pm.expect(ids).to.not.include('p7'); });",
          "pm.test('Não exibe produto sem estoque (bolo de macaxeira)', () => pm.expect(ids).to.not.include('p3'));",
          "pm.test('Exibe tapioca', () => pm.expect(ids).to.include('p1'));"],
      }),
      req('CT-API-09 · Preço regional em São Paulo', 'GET', `${API}/unidades/u3/cardapio`, {
        headers: [DATA_NOV],
        tests: [st(200), "pm.test('Tapioca custa R$ 14,00 em SP', () => pm.expect(pm.response.json().itens.find(i => i.id === 'p1').preco).to.eql(14));"],
      }),
      req('CT-API-10 · Cardápio em junho exibe produtos juninos', 'GET', `${API}/unidades/u1/cardapio`, {
        headers: [{ key: 'X-Data-Simulada', value: '2026-06-15' }],
        tests: [st(200), "pm.test('Exibe canjica e pamonha em junho', () => pm.expect(pm.response.json().itens.map(i => i.id)).to.include.members(['p6','p8']));"],
      }),
      req('CT-API-11 · Unidade inexistente', 'GET', `${API}/unidades/u999/cardapio`, { tests: [st(404), msg('Unidade não encontrada.')] }),
    ]),

    pasta('03 · Criação de pedido (RF02, RF03, RF04)', 'Validações de entrada, positivas e negativas.', [
      req('CT-API-12 · CA02 – Cuscuz no quiosque de Caruaru (forçado pela API)', 'POST', `${API}/pedidos`, {
        headers: [DATA_NOV], body: { unidadeId: 'u2', itens: [{ produtoId: 'p2', quantidade: 1 }] },
        tests: [st(422), msg('Produto indisponível nesta unidade')],
      }),
      req('CT-API-13 · CA03 – Canjica junina em novembro', 'POST', `${API}/pedidos`, {
        headers: [DATA_NOV], body: { unidadeId: 'u1', itens: [{ produtoId: 'p6', quantidade: 1 }] },
        tests: [st(422), msg('Produto fora de temporada')],
      }),
      req('CT-API-14 · CA15 – Pedido sem itens', 'POST', `${API}/pedidos`, {
        body: { unidadeId: 'u1', itens: [] },
        tests: [st(400), msg('Adicione pelo menos um item ao pedido.')],
      }),
      req('CT-API-15 · Quantidade inválida (0)', 'POST', `${API}/pedidos`, {
        body: { unidadeId: 'u1', itens: [{ produtoId: 'p1', quantidade: 0 }] },
        tests: [st(400), msg('Quantidade inválida. Informe de 1 a 20 unidades por item.')],
      }),
      req('CT-API-16 · Produto sem estoque (bolo em Caruaru)', 'POST', `${API}/pedidos`, {
        headers: [DATA_NOV], body: { unidadeId: 'u2', itens: [{ produtoId: 'p3', quantidade: 1 }] },
        tests: [st(422), msg('Estoque insuficiente para este produto')],
      }),
      criarPedido('CT-API-17 · CA04 – Pedido com 3 tapiocas em Recife (total R$ 36,00)', 'pedidoRecife',
        { unidadeId: 'u1', itens: [{ produtoId: 'p1', quantidade: 3 }] },
        { tests: [tempo(1500), "pm.test('Total = R$ 36,00 e status AGUARDANDO_PAGAMENTO', () => { pm.expect(p.total).to.eql(36); pm.expect(p.status).to.eql('AGUARDANDO_PAGAMENTO'); });"] }),
      req('CT-API-18 · CA06 – Bruno tenta resgatar 100 pontos tendo 50', 'POST', `${API}/pedidos`, {
        headers: [auth('tokenBruno'), DATA_NOV], body: { unidadeId: 'u1', itens: [{ produtoId: 'p1', quantidade: 2 }], pontosResgate: 100 },
        tests: [st(422), msg('Saldo de pontos insuficiente')],
      }),
      req('CT-API-19 · Resgate de pontos sem login', 'POST', `${API}/pedidos`, {
        headers: [DATA_NOV], body: { unidadeId: 'u1', itens: [{ produtoId: 'p1', quantidade: 2 }], pontosResgate: 100 },
        tests: [st(401), msg('Faça login para usar seus pontos.')],
      }),
      criarPedido('CT-API-20 · CA05 – Ana resgata 200 pontos em São Paulo (pontos de outra unidade)', 'pedidoAna',
        { unidadeId: 'u3', itens: [{ produtoId: 'p2', quantidade: 2 }], pontosResgate: 200, consentimentoMarketing: false },
        { headers: [auth('tokenAna')], tests: ["pm.test('Subtotal R$ 42,00 (preço regional), desconto R$ 10,00, total R$ 32,00', () => { pm.expect(p.subtotal).to.eql(42); pm.expect(p.descontoPontos).to.eql(10); pm.expect(p.total).to.eql(32); });"] }),
      req('CT-API-21 · CA12 – Consentimento registrado com data e hora (RQ06)', 'GET', `${API}/me/consentimentos`, {
        headers: [auth('tokenAna')],
        tests: [st(200), "const c = pm.response.json().pop();",
          "pm.test('Consentimento de marketing registrado como NÃO aceito', () => { pm.expect(c.finalidade).to.eql('MARKETING'); pm.expect(c.aceito).to.eql(false); });",
          "pm.test('Registro possui data e hora válidas', () => pm.expect(new Date(c.dataHora).toString()).to.not.eql('Invalid Date'));"],
      }),
    ]),

    pasta('04 · Pagamento desacoplado e tolerância a falhas (RF05, RF06, RF07, RQ04)', 'Integração com o serviço de pagamento simulado.', [
      req('CT-API-22 · CA07 – Pagamento aprovado', 'POST', `${API}/pedidos/{{pedidoRecife}}/pagamento`, {
        body: { cartao: 'TESTE-APROVADO' },
        tests: [st(200), tempo(1500), "const p = pm.response.json(); pm.environment.set('transacaoRecife', p.transacaoId);",
          "pm.test('Status PAGO com transação registrada', () => { pm.expect(p.status).to.eql('PAGO'); pm.expect(p.transacaoId).to.match(/^TRX-/); });"],
      }),
      req('CT-API-23 · CA07 – Pedido pago entra na fila da cozinha (RF07)', 'GET', `${API}/unidades/u1/cozinha`, {
        headers: [auth('tokenGerenteU1')],
        tests: [st(200), "pm.test('Pedido está na fila da cozinha de Recife', () => pm.expect(pm.response.json().map(p => p.id)).to.include(pm.environment.get('pedidoRecife')));"],
      }),
      req('CT-API-24 · CA10 – Notificação de pagamento duplicada é ignorada', 'POST', `${API}/pagamentos/webhook`, {
        headers: [{ key: 'X-Webhook-Secret', value: '{{webhookSecret}}' }],
        body: '{\n  "transacaoId": "{{transacaoRecife}}",\n  "pedidoId": "{{pedidoRecife}}",\n  "status": "APROVADO"\n}',
        tests: [st(200), "pm.test('Duplicata reconhecida', () => pm.expect(pm.response.json().duplicado).to.eql(true));"],
      }),
      req('CT-API-25 · CA10 – Existe apenas 1 cobrança no serviço externo', 'GET', `${PAG}/admin/transacoes?pedidoId={{pedidoRecife}}`, {
        tests: [st(200), "pm.test('Exatamente 1 transação para o pedido', () => pm.expect(pm.response.json()).to.have.lengthOf(1));"],
      }),
      req('CT-API-26 · Pagar novamente um pedido já pago', 'POST', `${API}/pedidos/{{pedidoRecife}}/pagamento`, {
        body: { cartao: 'TESTE-APROVADO' },
        tests: [st(409), msg('Este pedido não está aguardando pagamento.')],
      }),
      req('CT-API-27 · CA05 – Pagamento do pedido da Ana com pontos', 'POST', `${API}/pedidos/{{pedidoAna}}/pagamento`, {
        body: { cartao: 'TESTE-APROVADO' },
        tests: [st(200), "pm.test('Pago e gerou 32 pontos', () => { const p = pm.response.json(); pm.expect(p.status).to.eql('PAGO'); pm.expect(p.pontosGanhos).to.eql(32); });"],
      }),
      req('CT-API-28 · CA05 – Saldo de pontos atualizado (300 − 200 + 32 = 132)', 'GET', `${API}/me`, {
        headers: [auth('tokenAna')],
        tests: [st(200), "pm.test('Saldo = 132 pontos', () => pm.expect(pm.response.json().pontos).to.eql(132));"],
      }),
      criarPedido('Preparação – pedido para cartão recusado', 'pedidoRecusado', { unidadeId: 'u1', itens: [{ produtoId: 'p5', quantidade: 1 }] }),
      req('CT-API-29 · CA08 – Pagamento negado', 'POST', `${API}/pedidos/{{pedidoRecusado}}/pagamento`, {
        body: { cartao: 'TESTE-NEGADO' },
        tests: [st(402), msg('Pagamento não autorizado.'),
          "pm.test('Pedido CANCELADO', () => pm.expect(pm.response.json().pedido.status).to.eql('CANCELADO'));"],
      }),
      req('CT-API-30 · CA08 – Pedido recusado NÃO vai para a cozinha', 'GET', `${API}/unidades/u1/cozinha`, {
        headers: [auth('tokenGerenteU1')],
        tests: [st(200), "pm.test('Pedido recusado ausente da fila', () => pm.expect(pm.response.json().map(p => p.id)).to.not.include(pm.environment.get('pedidoRecusado')));"],
      }),
      req('Preparação – colocar serviço de pagamento FORA DO AR', 'POST', `${PAG}/admin/modo`, { body: { modo: 'fora_do_ar' }, tests: [st(200)] }),
      criarPedido('Preparação – pedido durante a falha', 'pedidoFalha', { unidadeId: 'u1', itens: [{ produtoId: 'p4', quantidade: 2 }] }),
      req('CT-API-31 · CA09 – Serviço de pagamento fora do ar', 'POST', `${API}/pedidos/{{pedidoFalha}}/pagamento`, {
        body: { cartao: 'TESTE-APROVADO' },
        tests: [st(503), msg('Não foi possível processar o pagamento. Nenhum valor foi cobrado.'),
          "pm.test('Pedido NÃO fica como PAGO', () => pm.expect(pm.response.json().pedido.status).to.eql('AGUARDANDO_PAGAMENTO'));"],
      }),
      req('Preparação – colocar serviço de pagamento LENTO (> timeout de 2 s)', 'POST', `${PAG}/admin/modo`, { body: { modo: 'lento' }, tests: [st(200)] }),
      req('CT-API-32 · CA09 – Timeout do serviço de pagamento', 'POST', `${API}/pedidos/{{pedidoFalha}}/pagamento`, {
        body: { cartao: 'TESTE-APROVADO' },
        tests: [st(503), msg('Não foi possível processar o pagamento. Nenhum valor foi cobrado.'),
          "pm.test('Sistema desiste em até ~2,5 s (não trava o cliente)', () => pm.expect(pm.response.responseTime).to.be.below(2500));"],
      }),
      req('CT-API-33 · CA09 – Nenhuma cobrança registrada após as falhas', 'GET', `${PAG}/admin/transacoes?pedidoId={{pedidoFalha}}`, {
        pre: [espera(4000)],
        tests: [st(200), "pm.test('Zero transações para o pedido', () => pm.expect(pm.response.json()).to.have.lengthOf(0));"],
      }),
      req('Preparação – restaurar serviço de pagamento', 'POST', `${PAG}/admin/modo`, { body: { modo: 'normal' }, tests: [st(200)] }),
      req('CT-API-34 · Recuperação: nova tentativa após a falha é aprovada', 'POST', `${API}/pedidos/{{pedidoFalha}}/pagamento`, {
        body: { cartao: 'TESTE-APROVADO' },
        tests: [st(200), "pm.test('Pedido PAGO', () => pm.expect(pm.response.json().status).to.eql('PAGO'));"],
      }),
      req('CT-API-35 · Recuperação gerou exatamente 1 cobrança', 'GET', `${PAG}/admin/transacoes?pedidoId={{pedidoFalha}}`, {
        tests: [st(200), "pm.test('Exatamente 1 transação', () => pm.expect(pm.response.json()).to.have.lengthOf(1));"],
      }),
      req('CT-API-36 · Webhook sem assinatura é rejeitado', 'POST', `${API}/pagamentos/webhook`, {
        body: '{\n  "transacaoId": "TRX-falso",\n  "pedidoId": "{{pedidoRecife}}",\n  "status": "APROVADO"\n}',
        tests: [st(401), msg('Assinatura do webhook inválida.')],
      }),
    ]),

    pasta('05 · Operação da loja, isolamento entre unidades e auditoria (RF06, RF08, RNF02, RQ08)', '', [
      req('CT-API-37 · CA13 – Gerente de Caruaru tenta cancelar pedido de Recife', 'POST', `${API}/pedidos/{{pedidoRecife}}/cancelar`, {
        headers: [auth('tokenGerenteU2')], body: { motivo: 'Tentativa indevida' },
        tests: [st(403), msg('Acesso negado.')],
      }),
      req('CT-API-38 · CA13 – Gerente de Caruaru tenta ver a cozinha de Recife', 'GET', `${API}/unidades/u1/cozinha`, {
        headers: [auth('tokenGerenteU2')], tests: [st(403), msg('Acesso negado.')],
      }),
      req('CT-API-39 · Acesso à cozinha sem autenticação', 'GET', `${API}/unidades/u1/cozinha`, { tests: [st(401), msg('Autenticação necessária.')] }),
      req('CT-API-40 · Cliente tenta acessar a auditoria', 'GET', `${API}/auditoria`, { headers: [auth('tokenAna')], tests: [st(403)] }),
      req('CT-API-41 · Loja avança status: PAGO → EM_PREPARO', 'PATCH', `${API}/pedidos/{{pedidoRecife}}/status`, {
        headers: [auth('tokenGerenteU1')], body: { status: 'EM_PREPARO' },
        tests: [st(200), "pm.test('Status EM_PREPARO', () => pm.expect(pm.response.json().status).to.eql('EM_PREPARO'));"],
      }),
      req('CT-API-42 · Transição inválida: EM_PREPARO → RETIRADO', 'PATCH', `${API}/pedidos/{{pedidoRecife}}/status`, {
        headers: [auth('tokenGerenteU1')], body: { status: 'RETIRADO' },
        tests: [st(409), msg('Transição de status inválida.')],
      }),
      criarPedido('Preparação – pedido para desconto manual', 'pedidoDesconto', { unidadeId: 'u1', itens: [{ produtoId: 'p7', quantidade: 1 }] }),
      req('CT-API-43 · CA14 – Gerente aplica desconto de R$ 5,00', 'POST', `${API}/pedidos/{{pedidoDesconto}}/desconto`, {
        headers: [auth('tokenGerenteU1')], body: { valor: 5, motivo: 'Cliente aguardou além do previsto' },
        tests: [st(200), "pm.test('Total R$ 32,00 → R$ 27,00', () => pm.expect(pm.response.json().total).to.eql(27));"],
      }),
      req('CT-API-44 · Desconto acima de 30% é bloqueado', 'POST', `${API}/pedidos/{{pedidoDesconto}}/desconto`, {
        headers: [auth('tokenGerenteU1')], body: { valor: 10, motivo: 'Tentativa de desconto alto' },
        tests: [st(422), msg('Desconto acima do limite permitido (30% do subtotal)')],
      }),
      req('CT-API-45 · Cancelamento sem motivo é recusado', 'POST', `${API}/pedidos/{{pedidoRecife}}/cancelar`, {
        headers: [auth('tokenGerenteU1')], body: {},
        tests: [st(400), msg('Informe o motivo do cancelamento.')],
      }),
      req('CT-API-46 · CA14 – Gerente cancela pedido em preparo', 'POST', `${API}/pedidos/{{pedidoRecife}}/cancelar`, {
        headers: [auth('tokenGerenteU1')], body: { motivo: 'Cliente desistiu na loja' },
        tests: [st(200), "pm.test('Pedido CANCELADO com estorno solicitado', () => { const p = pm.response.json(); pm.expect(p.status).to.eql('CANCELADO'); pm.expect(p.estornoSolicitado).to.eql(true); });"],
      }),
      req('CT-API-47 · Ajuste de estoque pelo gerente', 'PATCH', `${API}/unidades/u1/estoque/p1`, {
        headers: [auth('tokenGerenteU1')], body: { quantidade: 50, motivo: 'Contagem de inventário' },
        tests: [st(200)],
      }),
      req('CT-API-48 · CA14 – Auditoria registra cancelamento, desconto e ajuste (RQ08)', 'GET', `${API}/auditoria`, {
        headers: [auth('tokenMatriz')],
        tests: [st(200), "const a = pm.response.json(); const acoes = a.map(x => x.acao);",
          "pm.test('Contém CANCELAMENTO_PEDIDO, DESCONTO_MANUAL e AJUSTE_ESTOQUE', () => pm.expect(acoes).to.include.members(['CANCELAMENTO_PEDIDO','DESCONTO_MANUAL','AJUSTE_ESTOQUE']));",
          "pm.test('Cada registro tem usuário, data/hora e unidade', () => a.forEach(x => { pm.expect(x.usuarioId).to.be.a('string'); pm.expect(new Date(x.dataHora).toString()).to.not.eql('Invalid Date'); }));",
          "const canc = a.find(x => x.acao === 'CANCELAMENTO_PEDIDO');",
          "pm.test('Cancelamento registrado pelo gerente f1 com o motivo', () => { pm.expect(canc.usuarioId).to.eql('f1'); pm.expect(canc.motivo).to.eql('Cliente desistiu na loja'); });"],
      }),
      req('CT-API-49 · Gerente de Caruaru só vê auditoria da própria unidade', 'GET', `${API}/auditoria`, {
        headers: [auth('tokenGerenteU2')],
        tests: [st(200), "pm.test('Nenhum registro de outra unidade', () => pm.response.json().forEach(x => pm.expect(x.unidadeId).to.eql('u2')));"],
      }),
    ]),

    pasta('06 · LGPD e privacidade (RNF03, RQ06)', '', [
      req('CT-API-50 · Consulta pública do pedido não expõe o cliente', 'GET', `${API}/pedidos/{{pedidoAna}}`, {
        tests: [st(200), "pm.test('Resposta sem clienteId, nome, e-mail ou telefone', () => pm.expect(pm.response.text()).to.not.match(/clienteId|ana@teste|Ana Souza|90000-0001/));"],
      }),
      req('CT-API-51 · Relatório consolidado da matriz é anonimizado', 'GET', `${API}/relatorios/vendas`, {
        headers: [auth('tokenMatriz')],
        tests: [st(200), "pm.test('Possui dados por unidade', () => pm.expect(pm.response.json().porUnidade).to.have.lengthOf(3));",
          "pm.test('Não contém dados pessoais', () => pm.expect(pm.response.text()).to.not.match(/@|telefone|clienteId|Ana|Bruno/));"],
      }),
      req('CT-API-52 · Gerente não acessa relatório consolidado', 'GET', `${API}/relatorios/vendas`, { headers: [auth('tokenGerenteU1')], tests: [st(403)] }),
      req('CT-API-53 · Acesso a dados pessoais pela matriz', 'GET', `${API}/clientes/c1?finalidade=Atendimento%20a%20reclamacao`, {
        headers: [auth('tokenMatriz')], tests: [st(200)],
      }),
      req('CT-API-54 · Acesso a dados pessoais fica auditado', 'GET', `${API}/auditoria?acao=ACESSO_DADOS_PESSOAIS`, {
        headers: [auth('tokenMatriz')],
        tests: [st(200), "pm.test('Registro de acesso com finalidade', () => { const r = pm.response.json(); pm.expect(r).to.have.lengthOf(1); pm.expect(r[0].finalidade).to.eql('Atendimento a reclamacao'); });"],
      }),
      req('CT-API-55 · Direito de eliminação: Ana solicita anonimização', 'DELETE', `${API}/me`, {
        headers: [auth('tokenAna')], tests: [st(200), "pm.test('Confirmação', () => pm.expect(pm.response.json().mensagem).to.eql('Seus dados pessoais foram anonimizados.'));"],
      }),
      req('CT-API-56 · Após anonimização, os dados não são mais localizados', 'GET', `${API}/clientes/c1`, {
        headers: [auth('tokenMatriz')], tests: [st(404)],
      }),
    ]),

    pasta('07 · Segurança da API', '', [
      req('CT-API-57 · Bloqueio após 5 tentativas de login erradas', 'POST', `${API}/auth/login`, {
        pre: [
          "const tentar = (n) => { if (n === 0) return; pm.sendRequest({ url: pm.environment.get('baseUrl') + '/api/auth/login', method: 'POST', header: { 'Content-Type': 'application/json' }, body: { mode: 'raw', raw: JSON.stringify({ email: 'bruno@teste.com', senha: 'errada' + n }) } }, () => tentar(n - 1)); };",
          'tentar(4);',
        ],
        body: { email: 'bruno@teste.com', senha: 'errada5' },
        tests: [st(423), msg('Conta bloqueada temporariamente. Tente novamente em 15 minutos.')],
      }),
      req('CT-API-58 · Conta bloqueada recusa até a senha correta', 'POST', `${API}/auth/login`, {
        body: { email: 'bruno@teste.com', senha: 'Teste@123' },
        tests: [st(423)],
      }),
      req('CT-API-59 · Token inválido é rejeitado', 'GET', `${API}/me`, {
        headers: [{ key: 'Authorization', value: 'Bearer 0000000000000000000000000000000000000000000000000000000000000000' }],
        tests: [st(401)],
      }),
      req('CT-API-60 · Cabeçalhos de segurança presentes', 'GET', `${API}/unidades`, {
        tests: [st(200),
          "['X-Content-Type-Options','X-Frame-Options','Content-Security-Policy','Referrer-Policy'].forEach(h => pm.test('Cabeçalho ' + h, () => pm.response.to.have.header(h)));",
          "pm.test('Não expõe X-Powered-By', () => pm.response.to.not.have.header('X-Powered-By'));"],
      }),
      req('CT-API-61 · JSON malformado', 'POST', `${API}/pedidos`, { body: '{ "unidadeId": "u1", itens: ', tests: [st(400), msg('JSON inválido.')] }),
      req('CT-API-62 · Tentativa de injeção no ID do produto', 'POST', `${API}/pedidos`, {
        body: { unidadeId: 'u1', itens: [{ produtoId: "p1' OR '1'='1", quantidade: 1 }] },
        tests: [st(422), msg('Produto indisponível nesta unidade')],
      }),
    ]),
  ],
};

const ambiente = {
  name: 'Raízes – Local',
  values: [
    { key: 'baseUrl', value: 'http://127.0.0.1:3000', enabled: true },
    { key: 'pagUrl', value: 'http://127.0.0.1:4000', enabled: true },
    { key: 'webhookSecret', value: 'segredo-webhook-teste', enabled: true },
  ],
};

fs.writeFileSync(path.join(__dirname, 'raizes-api.postman_collection.json'), JSON.stringify(colecao, null, 2));
fs.writeFileSync(path.join(__dirname, 'local.postman_environment.json'), JSON.stringify(ambiente, null, 2));
const total = colecao.item.reduce((s, p) => s + p.item.length, 0);
console.log(`Coleção gerada com ${total} requisições.`);
