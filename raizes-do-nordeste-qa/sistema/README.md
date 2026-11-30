# Raízes do Nordeste – Sistema Simulado (QA)

Sistema **simulado** usado apenas para avaliar a qualidade da feature
**"Realização de Pedido com Pagamento Simulado"**. Nenhum pagamento real é processado.

## Como rodar

```powershell
npm install
npm start
```

- Tela web (mobile-first): http://127.0.0.1:3000
- Serviço de pagamento simulado: http://127.0.0.1:4000
- Logs estruturados (JSON): `logs/api.log`

## Arquitetura

```
[Tela web / Totem] ──HTTP──> [API principal :3000] ──HTTP (timeout 2s, Idempotency-Key)──> [Pagamento simulado :4000]
                                    │                                                         │
                                    └──── POST /api/pagamentos/webhook  <──── (notificação) ──┘
```

A API **não processa pagamento**: apenas solicita, recebe a resposta, registra e atualiza o status.

## Usuários de teste (senha: `Teste@123`)

| E-mail | Perfil | Observação |
|---|---|---|
| ana@teste.com | Cliente | 300 pontos |
| bruno@teste.com | Cliente | 50 pontos |
| gerente.boaviagem@raizes.com | Gerente | Unidade u1 (Recife) |
| gerente.caruaru@raizes.com | Gerente | Unidade u2 (Caruaru) |
| matriz@raizes.com | Franqueadora | Acesso a todas as unidades |

## Unidades e regras

| Unidade | Cozinha | Particularidade |
|---|---|---|
| u1 – Recife – Boa Viagem | Completa | — |
| u2 – Caruaru – Quiosque Centro | Reduzida | Não vende cuscuz nem café da manhã completo; bolo de macaxeira sem estoque |
| u3 – São Paulo – Paulista | Completa | Preços regionais (tapioca, cuscuz, café da manhã) |

- Produtos **juninos** (canjica, pamonha) só são vendidos em junho e julho.
- **Fidelidade:** 1 ponto por R$ 1,00 pago; 100 pontos = R$ 5,00 de desconto.
- **Desconto manual** do gerente: no máximo 30% do subtotal (auditado).

## Cartões de teste (simulados)

| Valor | Resultado |
|---|---|
| `TESTE-APROVADO` | Aprovado |
| `TESTE-NEGADO` | Negado |

Modos do serviço de pagamento (`POST http://127.0.0.1:4000/admin/modo`):
`normal`, `fora_do_ar` (HTTP 503), `lento` (estoura o timeout de 2s).

## Principais rotas da API

| Método | Rota | Descrição |
|---|---|---|
| GET | /api/saude | Saúde da API e do serviço de pagamento |
| POST | /api/auth/login | Login (bloqueia após 5 tentativas erradas) |
| GET | /api/unidades | Lista unidades |
| GET | /api/unidades/:id/cardapio | Cardápio disponível na unidade |
| POST | /api/pedidos | Cria pedido |
| GET | /api/pedidos/:id | Acompanha status |
| POST | /api/pedidos/:id/pagamento | Solicita pagamento ao serviço externo |
| POST | /api/pagamentos/webhook | Notificação do pagamento (idempotente) |
| PATCH | /api/pedidos/:id/status | Loja avança status (gerente) |
| POST | /api/pedidos/:id/cancelar | Cancelamento (auditado) |
| POST | /api/pedidos/:id/desconto | Desconto manual (auditado) |
| PATCH | /api/unidades/:id/estoque/:produtoId | Ajuste de estoque (auditado) |
| GET | /api/auditoria | Registros de auditoria |
| GET | /api/relatorios/vendas | Relatório consolidado e anonimizado (matriz) |
| GET | /api/clientes/:id | Dados pessoais (acesso auditado – LGPD) |
| GET/DELETE | /api/me, /api/me/consentimentos | Direitos do titular (LGPD) |
| POST | /api/test/reset | Reinicia a massa de dados (somente fora de produção) |

Em ambiente de teste, o cabeçalho `X-Data-Simulada: AAAA-MM-DD` permite simular a data
(usado para testar os produtos sazonais).
