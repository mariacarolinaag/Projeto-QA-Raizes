# Projeto QA – Raízes do Nordeste

Projeto Multidisciplinar (UNINTER – Análise e Desenvolvimento de Sistemas), trilha de Qualidade de Software.

**Funcionalidade avaliada:** Realização de Pedido com Pagamento Simulado
**Estudante:** Maria Carolina A. Gomes

## Estrutura

- `documento/`: trabalho escrito e planilha de métricas
- `raizes-do-nordeste-qa/sistema/`: sistema simulado e scripts de teste (Jest, Postman, Selenium, JMeter e OWASP ZAP)
- `raizes-do-nordeste-qa/evidencias/`: prints do trabalho e relatórios das execuções ([detalhes](raizes-do-nordeste-qa/evidencias/LEIA-ME.md))

## Reexecução de 30/11/2026

| Teste | Resultado | Situação |
|---|---|---|
| Jest | 36/36; 95,65% dos ramos | Atende |
| Newman | 79 requisições, 151 verificações, 0 falhas | Atende |
| Selenium | 15/15 | Atende |
| Lighthouse (mobile) | 100 / 100 / 96 / 100 (desempenho, acessibilidade, boas práticas, SEO) | Atende |
| JMeter, 500 usuários | 15.006 requisições, 0% de erro | Atende |
| JMeter, 2.000 usuários | 30.006 requisições, 4,33% de erro (limite: menor que 1%) | **Não atende** |
| OWASP ZAP (sem autenticação) | 0 alto, 0 médio, 0 baixo, 1 informativo | Atende |

A causa das falhas no teste de estresse ainda não foi investigada.

**Quem executou:** Jest, Newman, Selenium, Lighthouse e JMeter foram iniciados pela estudante por um script criado com apoio de IA (Claude, da Anthropic). O OWASP ZAP foi operado pela IA no computador da estudante, com autorização dela.

## Como executar

Na pasta `raizes-do-nordeste-qa/sistema` (requer Node.js; Java para JMeter e ZAP), conforme o [README do sistema](raizes-do-nordeste-qa/sistema/README.md).
