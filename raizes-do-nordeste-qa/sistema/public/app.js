'use strict';
(function () {
  const $ = (id) => document.getElementById(id);
  const moeda = (v) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  const VALOR_PONTO = 0.05;
  const STATUS_LABEL = {
    AGUARDANDO_PAGAMENTO: 'Aguardando pagamento',
    PAGO: 'Pago – na fila da cozinha',
    EM_PREPARO: 'Em preparo',
    PRONTO: 'Pronto para retirada',
    RETIRADO: 'Retirado',
    CANCELADO: 'Cancelado',
  };
  const FINAIS = ['RETIRADO', 'CANCELADO'];
  const params = new URLSearchParams(location.search);
  const canal = ['APP', 'TOTEM', 'BALCAO', 'PICKUP'].includes(params.get('canal')) ? params.get('canal') : 'APP';

  const estado = {
    unidade: null,
    carrinho: new Map(), // produtoId -> { produto, quantidade }
    token: null,
    usuario: null,
    saldoPontos: 0,
    pedidoPendenteId: null,
    timerStatus: null,
    telaAnterior: 'tela-unidades',
  };

  async function api(metodo, url, corpo) {
    const headers = { Accept: 'application/json' };
    if (corpo) headers['Content-Type'] = 'application/json';
    if (estado.token) headers.Authorization = 'Bearer ' + estado.token;
    try {
      const r = await fetch(url, { method: metodo, headers, body: corpo ? JSON.stringify(corpo) : undefined });
      const dados = await r.json().catch(() => ({}));
      return { ok: r.ok, status: r.status, dados };
    } catch (e) {
      return { ok: false, status: 0, dados: { erro: 'Sem conexão com o servidor. Verifique sua internet.' } };
    }
  }

  function el(tag, props, ...filhos) {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(props || {})) {
      if (k === 'testid') e.dataset.testid = v;
      else if (k === 'onclick') e.addEventListener('click', v);
      else if (k === 'className') e.className = v;
      else e.setAttribute(k, v);
    }
    for (const f of filhos) if (f !== null && f !== undefined) e.append(f);
    return e;
  }

  function telaVisivel() {
    const t = [...document.querySelectorAll('.tela')].find((s) => !s.hidden);
    return t ? t.id : 'tela-unidades';
  }

  function mostrar(id) {
    document.querySelectorAll('.tela').forEach((t) => { t.hidden = t.id !== id; });
    $('barra-carrinho').hidden = id !== 'tela-cardapio';
    if (id !== 'tela-status') pararStatus();
    window.scrollTo(0, 0);
  }

  function mensagem(alvo, texto, tipo) {
    const m = $(alvo);
    m.textContent = texto || '';
    m.className = 'mensagem' + (texto ? ' ' + (tipo || 'erro') : '');
  }

  // ---------- Unidades ----------
  async function carregarUnidades() {
    const lista = $('lista-unidades');
    lista.textContent = '';
    lista.append(el('li', { className: 'sub' }, 'Carregando unidades…'));
    const r = await api('GET', '/api/unidades');
    lista.textContent = '';
    if (!r.ok) {
      lista.append(el('li', { className: 'mensagem erro' }, r.dados.erro || 'Não foi possível carregar as unidades.'));
      return;
    }
    for (const u of r.dados) {
      lista.append(el('li', {},
        el('button', { className: 'cartao-unidade', type: 'button', testid: 'unidade-' + u.id, onclick: () => escolherUnidade(u) },
          el('strong', {}, u.nome),
          el('span', {}, `${u.cidade}/${u.uf} · ${u.cozinha === 'COMPLETA' ? 'Cozinha completa' : 'Cardápio reduzido'}`))));
    }
  }

  async function escolherUnidade(u) {
    if (!estado.unidade || estado.unidade.id !== u.id) {
      estado.carrinho.clear();
      estado.pedidoPendenteId = null;
    }
    estado.unidade = u;
    $('nome-unidade').textContent = u.nome;
    $('tipo-cozinha').textContent = u.cozinha === 'COMPLETA' ? 'Cozinha completa' : 'Quiosque · cardápio reduzido';
    const lista = $('lista-produtos');
    lista.textContent = 'Carregando cardápio…';
    mostrar('tela-cardapio');
    atualizarBarra();
    const r = await api('GET', `/api/unidades/${encodeURIComponent(u.id)}/cardapio`);
    lista.textContent = '';
    if (!r.ok) {
      lista.append(el('p', { className: 'mensagem erro' }, r.dados.erro || 'Não foi possível carregar o cardápio.'));
      return;
    }
    const categorias = {};
    for (const p of r.dados.itens) (categorias[p.categoria] = categorias[p.categoria] || []).push(p);
    for (const [cat, produtos] of Object.entries(categorias)) {
      lista.append(el('h2', { className: 'categoria' }, cat));
      for (const p of produtos) {
        lista.append(el('article', { className: 'produto', testid: 'produto-' + p.id },
          el('div', { className: 'info' },
            el('h3', {}, p.nome, p.sazonal ? el('span', { className: 'selo' }, 'Sazonal') : null),
            el('span', { className: 'preco', testid: 'preco-' + p.id }, moeda(p.preco))),
          el('button', { className: 'adicionar', type: 'button', testid: 'add-' + p.id, 'aria-label': 'Adicionar ' + p.nome, onclick: () => adicionar(p) }, 'Adicionar')));
      }
    }
    atualizarBotoesAdicionar();
  }

  // ---------- Carrinho ----------
  function alterarQuantidade(produto, delta) {
    const item = estado.carrinho.get(produto.id);
    const nova = (item ? item.quantidade : 0) + delta;
    if (nova <= 0) estado.carrinho.delete(produto.id);
    else estado.carrinho.set(produto.id, { produto, quantidade: Math.min(20, nova) });
    estado.pedidoPendenteId = null;
    atualizarBarra();
  }
  function adicionar(produto) {
    alterarQuantidade(produto, 1);
    atualizarBotoesAdicionar();
  }
  function subtotalCarrinho() {
    let s = 0;
    for (const { produto, quantidade } of estado.carrinho.values()) s += produto.preco * quantidade;
    return Math.round(s * 100) / 100;
  }
  function qtdItens() {
    let n = 0;
    for (const i of estado.carrinho.values()) n += i.quantidade;
    return n;
  }
  function atualizarBarra() {
    const n = qtdItens();
    $('resumo-carrinho').textContent = n ? `${n} ${n === 1 ? 'item' : 'itens'} · ${moeda(subtotalCarrinho())}` : 'Seu pedido está vazio';
    $('btn-finalizar').disabled = n === 0;
  }
  function atualizarBotoesAdicionar() {
    document.querySelectorAll('[data-testid^="add-"]').forEach((b) => {
      const id = b.dataset.testid.slice(4);
      const item = estado.carrinho.get(id);
      b.textContent = item ? `Adicionar (${item.quantidade})` : 'Adicionar';
    });
  }

  // ---------- Finalização ----------
  async function abrirCheckout() {
    mensagem('mensagem-checkout', '');
    $('input-pontos').value = '0';
    $('consentimento').checked = false; // LGPD: opt-in, nunca pré-marcado
    const ehCliente = estado.usuario && estado.usuario.perfil === 'CLIENTE';
    $('bloco-pontos').hidden = !ehCliente;
    if (ehCliente) {
      const r = await api('GET', '/api/me');
      estado.saldoPontos = r.ok ? r.dados.pontos : 0;
      $('saldo-pontos').textContent = String(estado.saldoPontos);
    }
    renderizarCheckout();
    mostrar('tela-checkout');
  }

  function renderizarCheckout() {
    const lista = $('itens-checkout');
    lista.textContent = '';
    if (estado.carrinho.size === 0) lista.append(el('li', { className: 'sub' }, 'Nenhum item no pedido.'));
    for (const { produto, quantidade } of estado.carrinho.values()) {
      lista.append(el('li', { testid: 'item-' + produto.id },
        el('span', { className: 'nome' }, produto.nome),
        el('div', { className: 'qtd' },
          el('button', { type: 'button', className: 'qtd-btn', testid: 'menos-' + produto.id, 'aria-label': 'Diminuir ' + produto.nome, onclick: () => { alterarQuantidade(produto, -1); renderizarCheckout(); } }, '−'),
          el('span', { testid: 'qtd-' + produto.id }, String(quantidade)),
          el('button', { type: 'button', className: 'qtd-btn', testid: 'mais-' + produto.id, 'aria-label': 'Aumentar ' + produto.nome, onclick: () => { alterarQuantidade(produto, 1); renderizarCheckout(); } }, '+')),
        el('span', { className: 'valor' }, moeda(produto.preco * quantidade))));
    }
    recalcular();
  }

  function pontosInformados() {
    const v = Number($('input-pontos').value);
    return Number.isInteger(v) && v > 0 ? v : 0;
  }

  function recalcular() {
    const subtotal = subtotalCarrinho();
    const desconto = $('bloco-pontos').hidden ? 0 : Math.round(pontosInformados() * VALOR_PONTO * 100) / 100;
    $('subtotal').textContent = moeda(subtotal);
    $('desconto').textContent = desconto ? '− ' + moeda(desconto) : moeda(0);
    $('total').textContent = moeda(Math.max(0, subtotal - desconto));
  }

  async function pagar() {
    mensagem('mensagem-checkout', '');
    if (estado.carrinho.size === 0) {
      mensagem('mensagem-checkout', 'Adicione pelo menos um item ao pedido.');
      return;
    }
    const btn = $('btn-pagar');
    btn.disabled = true;
    btn.textContent = 'Processando…';
    try {
      let pedidoId = estado.pedidoPendenteId;
      if (!pedidoId) {
        const corpo = {
          unidadeId: estado.unidade.id,
          itens: [...estado.carrinho.values()].map(({ produto, quantidade }) => ({ produtoId: produto.id, quantidade })),
          pontosResgate: $('bloco-pontos').hidden ? 0 : pontosInformados(),
          consentimentoMarketing: $('consentimento').checked,
          canal,
        };
        const r = await api('POST', '/api/pedidos', corpo);
        if (!r.ok) {
          mensagem('mensagem-checkout', r.dados.erro || 'Não foi possível criar o pedido.');
          return;
        }
        pedidoId = r.dados.id;
        estado.pedidoPendenteId = pedidoId;
      }
      const p = await api('POST', `/api/pedidos/${encodeURIComponent(pedidoId)}/pagamento`, { cartao: $('select-pagamento').value });
      if (p.ok) {
        estado.pedidoPendenteId = null;
        estado.carrinho.clear();
        atualizarBarra();
        abrirStatus(p.dados);
        return;
      }
      if (p.status === 402) {
        estado.pedidoPendenteId = null;
        mensagem('mensagem-checkout', 'Pagamento não autorizado. Tente outro cartão ou forma de pagamento.');
        return;
      }
      if (p.status === 409 || p.status === 404) estado.pedidoPendenteId = null;
      mensagem('mensagem-checkout', p.dados.erro || 'Não foi possível processar o pagamento.');
    } finally {
      btn.disabled = false;
      btn.textContent = 'Pagar';
    }
  }

  // ---------- Acompanhamento ----------
  function renderizarStatus(p) {
    $('numero-pedido').textContent = String(p.numero);
    $('status-pedido').textContent = STATUS_LABEL[p.status] || p.status;
    $('status-pedido').dataset.status = p.status;
    $('total-pago').textContent = 'Total: ' + moeda(p.total) + (p.pontosGanhos ? ` · você ganhou ${p.pontosGanhos} pontos` : '');
    const lt = $('linha-tempo');
    lt.textContent = '';
    for (const h of p.historico.filter((x) => !x.evento)) {
      lt.append(el('li', {}, el('strong', {}, STATUS_LABEL[h.status] || h.status), ' ',
        el('time', { datetime: h.dataHora }, new Date(h.dataHora).toLocaleTimeString('pt-BR'))));
    }
  }
  function abrirStatus(pedido) {
    renderizarStatus(pedido);
    mostrar('tela-status');
    pararStatus();
    estado.timerStatus = setInterval(async () => {
      const r = await api('GET', `/api/pedidos/${encodeURIComponent(pedido.id)}`);
      if (r.ok) {
        renderizarStatus(r.dados);
        if (FINAIS.includes(r.dados.status)) pararStatus();
      }
    }, 3000);
  }
  function pararStatus() {
    if (estado.timerStatus) clearInterval(estado.timerStatus);
    estado.timerStatus = null;
  }

  // ---------- Login ----------
  function atualizarConta() {
    const logado = !!estado.usuario;
    $('saudacao').textContent = logado ? 'Olá, ' + estado.usuario.nome.split(' ')[0] : '';
    $('btn-entrar').hidden = logado;
    $('btn-sair').hidden = !logado;
  }
  async function entrar(ev) {
    ev.preventDefault();
    mensagem('mensagem-login', '');
    const email = $('email').value.trim();
    const senha = $('senha').value;
    if (!email || !senha) {
      mensagem('mensagem-login', 'Informe e-mail e senha.');
      return;
    }
    const r = await api('POST', '/api/auth/login', { email, senha });
    if (!r.ok) {
      mensagem('mensagem-login', r.dados.erro || 'Não foi possível entrar.');
      return;
    }
    estado.token = r.dados.token;
    estado.usuario = r.dados.usuario;
    $('senha').value = '';
    atualizarConta();
    if (estado.telaAnterior === 'tela-checkout') abrirCheckout();
    else mostrar(estado.telaAnterior);
  }
  async function sair() {
    await api('POST', '/api/auth/logout');
    estado.token = null;
    estado.usuario = null;
    atualizarConta();
    if (telaVisivel() === 'tela-checkout') abrirCheckout();
  }

  // ---------- Eventos ----------
  $('btn-finalizar').addEventListener('click', abrirCheckout);
  $('btn-voltar-cardapio').addEventListener('click', () => { mostrar('tela-cardapio'); atualizarBotoesAdicionar(); });
  $('btn-trocar-unidade').addEventListener('click', () => mostrar('tela-unidades'));
  $('btn-pagar').addEventListener('click', pagar);
  $('input-pontos').addEventListener('input', () => { estado.pedidoPendenteId = null; recalcular(); });
  $('consentimento').addEventListener('change', () => { estado.pedidoPendenteId = null; });
  $('btn-novo-pedido').addEventListener('click', () => { pararStatus(); mostrar('tela-unidades'); });
  $('btn-entrar').addEventListener('click', () => {
    estado.telaAnterior = telaVisivel();
    mensagem('mensagem-login', '');
    mostrar('tela-login');
  });
  $('btn-cancelar-login').addEventListener('click', () => mostrar(estado.telaAnterior));
  $('btn-sair').addEventListener('click', sair);
  $('form-login').addEventListener('submit', entrar);

  atualizarConta();
  carregarUnidades();
})();
