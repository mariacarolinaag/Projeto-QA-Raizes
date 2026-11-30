'use strict';
/**
 * Massa de dados de teste (fictícia). Tudo fica em memória e é recriado a cada reset,
 * garantindo testes reprodutíveis.
 *
 * Senha de todos os usuários de teste: Teste@123
 */
const crypto = require('crypto');

const SENHA_TESTE = 'Teste@123';

function gerarCredencial(senha, sal) {
  return { sal, hash: crypto.scryptSync(senha, sal, 32).toString('hex') };
}

// Calculado uma única vez (scrypt é propositalmente lento).
const CREDENCIAIS = {
  c1: gerarCredencial(SENHA_TESTE, 'sal-c1'),
  c2: gerarCredencial(SENHA_TESTE, 'sal-c2'),
  f1: gerarCredencial(SENHA_TESTE, 'sal-f1'),
  f2: gerarCredencial(SENHA_TESTE, 'sal-f2'),
  f3: gerarCredencial(SENHA_TESTE, 'sal-f3'),
};

function verificarSenha(senha, usuario) {
  const esperado = Buffer.from(usuario.hash, 'hex');
  const recebido = crypto.scryptSync(String(senha), usuario.sal, 32);
  return esperado.length === recebido.length && crypto.timingSafeEqual(esperado, recebido);
}

function estoqueCheio(qtd = 999) {
  return { p1: qtd, p2: qtd, p3: qtd, p4: qtd, p5: qtd, p6: qtd, p7: qtd, p8: qtd };
}

function criarBanco() {
  return {
    unidades: [
      { id: 'u1', nome: 'Recife – Boa Viagem', cidade: 'Recife', uf: 'PE', regiao: 'Nordeste', cozinha: 'COMPLETA', precosRegionais: {} },
      { id: 'u2', nome: 'Caruaru – Quiosque Centro', cidade: 'Caruaru', uf: 'PE', regiao: 'Nordeste', cozinha: 'REDUZIDA', precosRegionais: {} },
      { id: 'u3', nome: 'São Paulo – Paulista', cidade: 'São Paulo', uf: 'SP', regiao: 'Sudeste', cozinha: 'COMPLETA', precosRegionais: { p1: 14.0, p2: 21.0, p7: 36.0 } },
    ],
    produtos: [
      { id: 'p1', nome: 'Tapioca de queijo coalho', categoria: 'Tapiocas', preco: 12.0, requerCozinhaCompleta: false, mesesSazonais: null, ativo: true },
      { id: 'p2', nome: 'Cuscuz recheado com charque', categoria: 'Cuscuz', preco: 18.0, requerCozinhaCompleta: true, mesesSazonais: null, ativo: true },
      { id: 'p3', nome: 'Bolo de macaxeira (fatia)', categoria: 'Bolos', preco: 9.0, requerCozinhaCompleta: false, mesesSazonais: null, ativo: true },
      { id: 'p4', nome: 'Suco de cajá (400 ml)', categoria: 'Bebidas', preco: 8.0, requerCozinhaCompleta: false, mesesSazonais: null, ativo: true },
      { id: 'p5', nome: 'Café passado na hora', categoria: 'Bebidas', preco: 5.0, requerCozinhaCompleta: false, mesesSazonais: null, ativo: true },
      { id: 'p6', nome: 'Canjica junina', categoria: 'Juninos', preco: 10.0, requerCozinhaCompleta: false, mesesSazonais: [6, 7], ativo: true },
      { id: 'p7', nome: 'Café da manhã completo', categoria: 'Combos', preco: 32.0, requerCozinhaCompleta: true, mesesSazonais: null, ativo: true },
      { id: 'p8', nome: 'Pamonha', categoria: 'Juninos', preco: 9.0, requerCozinhaCompleta: false, mesesSazonais: [6, 7], ativo: true },
    ],
    // Estoque local por unidade. Em Caruaru o bolo de macaxeira está zerado.
    estoque: {
      u1: estoqueCheio(),
      u2: { ...estoqueCheio(), p3: 0 },
      u3: estoqueCheio(),
    },
    clientes: [
      { id: 'c1', nome: 'Ana Souza', email: 'ana@teste.com', telefone: '(81) 90000-0001', pontos: 300, ...CREDENCIAIS.c1 },
      { id: 'c2', nome: 'Bruno Lima', email: 'bruno@teste.com', telefone: '(81) 90000-0002', pontos: 50, ...CREDENCIAIS.c2 },
    ],
    funcionarios: [
      { id: 'f1', nome: 'Carla Mendes', email: 'gerente.boaviagem@raizes.com', perfil: 'GERENTE', unidadeId: 'u1', ...CREDENCIAIS.f1 },
      { id: 'f2', nome: 'Diego Alves', email: 'gerente.caruaru@raizes.com', perfil: 'GERENTE', unidadeId: 'u2', ...CREDENCIAIS.f2 },
      { id: 'f3', nome: 'Matriz Raízes', email: 'matriz@raizes.com', perfil: 'FRANQUEADORA', unidadeId: null, ...CREDENCIAIS.f3 },
    ],
    sessoes: new Map(),
    tentativasLogin: new Map(),
    pedidos: new Map(),
    seqPedido: 0,
    auditoria: [],
    consentimentos: [],
    transacoesProcessadas: new Set(),
  };
}

module.exports = { criarBanco, verificarSenha, SENHA_TESTE };
