'use strict';
/**
 * TESTES UNITÁRIOS – regras de negócio (src/regras.js)
 * Rastreabilidade: RF02, RF03, RF04, RF06, RQ07 (ver matriz de rastreabilidade).
 */
const r = require('../../src/regras');

const unidadeCompleta = { id: 'u1', cozinha: 'COMPLETA', precosRegionais: {} };
const unidadeReduzida = { id: 'u2', cozinha: 'REDUZIDA', precosRegionais: {} };
const unidadeSP = { id: 'u3', cozinha: 'COMPLETA', precosRegionais: { p1: 14 } };
const tapioca = { id: 'p1', preco: 12, requerCozinhaCompleta: false, mesesSazonais: null, ativo: true };
const cuscuz = { id: 'p2', preco: 18, requerCozinhaCompleta: true, mesesSazonais: null, ativo: true };
const canjica = { id: 'p6', preco: 10, requerCozinhaCompleta: false, mesesSazonais: [6, 7], ativo: true };
const estoque = { p1: 10, p2: 10, p6: 10 };
const NOVEMBRO = new Date('2026-11-24T12:00:00');
const JUNHO = new Date('2026-06-15T12:00:00');

describe('TU01–TU06 · Disponibilidade do produto na unidade (RF02, RQ07)', () => {
  test('TU01 – produto comum está disponível em unidade com estoque', () => {
    expect(r.verificarDisponibilidade(tapioca, unidadeReduzida, estoque, NOVEMBRO)).toEqual({ ok: true });
  });
  test('TU02 – produto que exige cozinha completa é recusado no quiosque', () => {
    expect(r.verificarDisponibilidade(cuscuz, unidadeReduzida, estoque, NOVEMBRO))
      .toEqual({ ok: false, motivo: 'Produto indisponível nesta unidade' });
  });
  test('TU03 – produto que exige cozinha completa é aceito em unidade completa', () => {
    expect(r.verificarDisponibilidade(cuscuz, unidadeCompleta, estoque, NOVEMBRO).ok).toBe(true);
  });
  test('TU04 – produto junino é recusado fora de temporada (novembro)', () => {
    expect(r.verificarDisponibilidade(canjica, unidadeCompleta, estoque, NOVEMBRO))
      .toEqual({ ok: false, motivo: 'Produto fora de temporada' });
  });
  test('TU05 – produto junino é aceito em junho', () => {
    expect(r.verificarDisponibilidade(canjica, unidadeCompleta, estoque, JUNHO).ok).toBe(true);
  });
  test('TU06 – estoque menor que a quantidade pedida é recusado', () => {
    expect(r.verificarDisponibilidade(tapioca, unidadeCompleta, { p1: 2 }, NOVEMBRO, 3))
      .toEqual({ ok: false, motivo: 'Estoque insuficiente para este produto' });
  });
  test('TU07 – produto inexistente ou inativo é recusado', () => {
    expect(r.verificarDisponibilidade(undefined, unidadeCompleta, estoque, NOVEMBRO).ok).toBe(false);
    expect(r.verificarDisponibilidade({ ...tapioca, ativo: false }, unidadeCompleta, estoque, NOVEMBRO).ok).toBe(false);
  });
});

describe('TU08–TU09 · Preço regional', () => {
  test('TU08 – usa o preço padrão quando a unidade não tem preço regional', () => {
    expect(r.precoNaUnidade(tapioca, unidadeCompleta)).toBe(12);
  });
  test('TU09 – usa o preço regional quando existir (São Paulo)', () => {
    expect(r.precoNaUnidade(tapioca, unidadeSP)).toBe(14);
  });
});

describe('TU10–TU13 · Quantidade e totais (RF03)', () => {
  test.each([1, 5, 20])('TU10 – quantidade %i é válida', (q) => {
    expect(r.quantidadeValida(q)).toBe(true);
  });
  test.each([0, -1, 21, 1.5, '2', null])('TU11 – quantidade %p é inválida', (q) => {
    expect(r.quantidadeValida(q)).toBe(false);
  });
  test('TU12 – subtotal soma preço × quantidade (2 tapiocas de R$ 12 = R$ 24)', () => {
    expect(r.calcularSubtotal([{ precoUnitario: 12, quantidade: 2 }])).toBe(24);
  });
  test('TU13 – subtotal arredonda centavos corretamente (0,1 + 0,2)', () => {
    expect(r.calcularSubtotal([{ precoUnitario: 0.1, quantidade: 1 }, { precoUnitario: 0.2, quantidade: 1 }])).toBe(0.3);
  });
});

describe('TU14–TU19 · Fidelidade (RF04)', () => {
  test('TU14 – 200 pontos valem R$ 10,00 de desconto', () => {
    expect(r.calcularDescontoPontos(200)).toBe(10);
  });
  test('TU15 – pedido de R$ 45,90 gera 45 pontos (arredonda para baixo)', () => {
    expect(r.calcularPontosGanhos(45.9)).toBe(45);
  });
  test('TU16 – resgate válido dentro do saldo', () => {
    expect(r.validarResgate(300, 200, 36)).toEqual({ ok: true });
  });
  test('TU17 – resgate acima do saldo é recusado', () => {
    expect(r.validarResgate(50, 100, 36)).toEqual({ ok: false, motivo: 'Saldo de pontos insuficiente' });
  });
  test('TU18 – pontos negativos ou fracionados são recusados', () => {
    expect(r.validarResgate(300, -100, 36).ok).toBe(false);
    expect(r.validarResgate(300, 10.5, 36).ok).toBe(false);
  });
  test('TU19 – desconto em pontos não pode cobrir o pedido inteiro', () => {
    expect(r.validarResgate(1000, 300, 15))
      .toEqual({ ok: false, motivo: 'Os pontos devem cobrir menos que o valor total do pedido' });
  });
});

describe('TU20–TU22 · Desconto manual do gerente (RF08)', () => {
  test('TU20 – desconto até 30% do subtotal é aceito', () => {
    expect(r.validarDescontoManual(30, 100)).toEqual({ ok: true });
  });
  test('TU21 – desconto acumulado acima de 30% é recusado', () => {
    expect(r.validarDescontoManual(10, 100, 25).ok).toBe(false);
  });
  test('TU22 – desconto zero, negativo ou não numérico é recusado', () => {
    expect(r.validarDescontoManual(0, 100).ok).toBe(false);
    expect(r.validarDescontoManual(-5, 100).ok).toBe(false);
    expect(r.validarDescontoManual('10', 100).ok).toBe(false);
  });
});

describe('TU23–TU24 · Fluxo de status do pedido (RF06)', () => {
  test.each([
    ['PAGO', 'EM_PREPARO'],
    ['EM_PREPARO', 'PRONTO'],
    ['PRONTO', 'RETIRADO'],
  ])('TU23 – transição %s → %s é permitida', (de, para) => {
    expect(r.transicaoValida(de, para)).toBe(true);
  });
  test.each([
    ['AGUARDANDO_PAGAMENTO', 'EM_PREPARO'],
    ['PAGO', 'RETIRADO'],
    ['CANCELADO', 'PAGO'],
    ['RETIRADO', 'PRONTO'],
  ])('TU24 – transição %s → %s é bloqueada', (de, para) => {
    expect(r.transicaoValida(de, para)).toBe(false);
  });
});
