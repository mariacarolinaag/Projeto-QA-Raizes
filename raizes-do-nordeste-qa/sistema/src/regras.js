'use strict';
/**
 * Regras de negócio puras (sem acesso a banco ou rede).
 * Ficam isoladas para permitir testes unitários (Jest).
 */

const VALOR_PONTO = 0.05;            // 100 pontos = R$ 5,00
const PONTOS_POR_REAL = 1;           // 1 ponto para cada R$ 1,00 pago
const QTD_MAX_POR_ITEM = 20;
const LIMITE_DESCONTO_MANUAL = 0.30; // gerente pode dar no máximo 30% do subtotal

const MENSAGENS = {
  INDISPONIVEL: 'Produto indisponível nesta unidade',
  FORA_TEMPORADA: 'Produto fora de temporada',
  SEM_ESTOQUE: 'Estoque insuficiente para este produto',
  SALDO_INSUFICIENTE: 'Saldo de pontos insuficiente',
  PONTOS_INVALIDOS: 'Quantidade de pontos inválida',
  PONTOS_ACIMA_TOTAL: 'Os pontos devem cobrir menos que o valor total do pedido',
  DESCONTO_INVALIDO: 'Valor de desconto inválido',
  DESCONTO_ACIMA_LIMITE: 'Desconto acima do limite permitido (30% do subtotal)',
};

function arredondar(valor) {
  return Math.round((valor + Number.EPSILON) * 100) / 100;
}

/** Preço do produto na unidade (algumas regiões têm preço próprio). */
function precoNaUnidade(produto, unidade) {
  const regional = unidade.precosRegionais && unidade.precosRegionais[produto.id];
  return typeof regional === 'number' ? regional : produto.preco;
}

/**
 * Verifica se um produto pode ser vendido na unidade, na data e quantidade informadas.
 * Regras: produto ativo, tipo de cozinha, sazonalidade e estoque local.
 */
function verificarDisponibilidade(produto, unidade, estoqueUnidade, data, quantidade = 1) {
  if (!produto || !produto.ativo || !unidade) {
    return { ok: false, motivo: MENSAGENS.INDISPONIVEL };
  }
  if (produto.requerCozinhaCompleta && unidade.cozinha !== 'COMPLETA') {
    return { ok: false, motivo: MENSAGENS.INDISPONIVEL };
  }
  if (Array.isArray(produto.mesesSazonais)) {
    const mes = (data || new Date()).getMonth() + 1;
    if (!produto.mesesSazonais.includes(mes)) {
      return { ok: false, motivo: MENSAGENS.FORA_TEMPORADA };
    }
  }
  const emEstoque = (estoqueUnidade && estoqueUnidade[produto.id]) || 0;
  if (emEstoque < quantidade) {
    return { ok: false, motivo: MENSAGENS.SEM_ESTOQUE };
  }
  return { ok: true };
}

function quantidadeValida(quantidade) {
  return Number.isInteger(quantidade) && quantidade >= 1 && quantidade <= QTD_MAX_POR_ITEM;
}

/** Soma os subtotais das linhas do pedido: [{ precoUnitario, quantidade }]. */
function calcularSubtotal(linhas) {
  return arredondar(linhas.reduce((soma, l) => soma + l.precoUnitario * l.quantidade, 0));
}

function calcularDescontoPontos(pontos) {
  return arredondar(pontos * VALOR_PONTO);
}

function calcularPontosGanhos(valorPago) {
  return Math.floor(valorPago * PONTOS_POR_REAL);
}

/** Valida o resgate de pontos antes de criar o pedido. */
function validarResgate(saldo, pontos, subtotal) {
  if (!Number.isInteger(pontos) || pontos < 0) return { ok: false, motivo: MENSAGENS.PONTOS_INVALIDOS };
  if (pontos > saldo) return { ok: false, motivo: MENSAGENS.SALDO_INSUFICIENTE };
  if (calcularDescontoPontos(pontos) >= subtotal) return { ok: false, motivo: MENSAGENS.PONTOS_ACIMA_TOTAL };
  return { ok: true };
}

/** Valida desconto manual dado pelo gerente (acumulado não pode passar de 30% do subtotal). */
function validarDescontoManual(valor, subtotal, descontoJaAplicado = 0) {
  if (typeof valor !== 'number' || !Number.isFinite(valor) || valor <= 0) {
    return { ok: false, motivo: MENSAGENS.DESCONTO_INVALIDO };
  }
  if (arredondar(descontoJaAplicado + valor) > arredondar(subtotal * LIMITE_DESCONTO_MANUAL)) {
    return { ok: false, motivo: MENSAGENS.DESCONTO_ACIMA_LIMITE };
  }
  return { ok: true };
}

const TRANSICOES = {
  PAGO: ['EM_PREPARO'],
  EM_PREPARO: ['PRONTO'],
  PRONTO: ['RETIRADO'],
};

/** Fluxo de status operado pela loja: Pago → Em preparo → Pronto → Retirado. */
function transicaoValida(statusAtual, novoStatus) {
  return (TRANSICOES[statusAtual] || []).includes(novoStatus);
}

module.exports = {
  VALOR_PONTO,
  PONTOS_POR_REAL,
  QTD_MAX_POR_ITEM,
  LIMITE_DESCONTO_MANUAL,
  MENSAGENS,
  arredondar,
  precoNaUnidade,
  verificarDisponibilidade,
  quantidadeValida,
  calcularSubtotal,
  calcularDescontoPontos,
  calcularPontosGanhos,
  validarResgate,
  validarDescontoManual,
  transicaoValida,
};
