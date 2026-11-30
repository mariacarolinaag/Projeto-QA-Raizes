# Evidências

Esta pasta reúne dois tipos de material:

1. **Prints do trabalho** (arquivos `fig*.png`), extraídos do documento. O número segue a ordem das imagens no documento. Não há print do teste de estresse (DES-02).
2. **Saídas das ferramentas geradas em 30/11/2026.** Elas não são os relatórios da execução de 24/11/2026 citada no documento.

## Rodada completa de 30/11/2026 (início às 19:54; ZAP às 20:02)

Resumo da rodada: [resumo.txt](execucao-20261130-195403/resumo.txt). Nele, "código 0" indica apenas que o comando terminou sem erro, não que o teste atendeu à meta. A linha do ZAP aparece como não executado porque o script não o localizou; ele foi executado depois pela interface gráfica, operada pela IA com autorização. Os demais testes foram iniciados por mim por um script criado com apoio de IA.

| Teste | Relatório | Resultado |
|---|---|---|
| Jest | [cobertura](01-unitarios/cobertura/index.html), [saída](execucao-20261130-195403/1-jest.txt) | 36/36 |
| Newman | [HTML](02-api/relatorio-newman.html), [XML](02-api/resultado-newman.xml) | 151 verificações, 0 falhas |
| Selenium | [HTML](03-e2e/relatorio.html), [JSON](03-e2e/resultado.json) | 15/15 |
| JMeter DES-01 | [JTL](04-desempenho/des01-20261130-195403.jtl), [painel](04-desempenho/painel-des01-20261130-195403/index.html) | 0% de erro |
| JMeter DES-02 | [JTL](04-desempenho/des02-20261130-195403.jtl), [painel](04-desempenho/painel-des02-20261130-195403/index.html) | **4,33% de erro: não atende** (limite menor que 1%) |
| OWASP ZAP | [HTML](05-seguranca/relatorio-zap.html), [JSON](05-seguranca/relatorio-zap.json) | 1 alerta informativo |
| Lighthouse | [HTML](06-usabilidade/lighthouse-20261130-195403.report.html), [JSON](06-usabilidade/lighthouse-20261130-195403.report.json) | 100 / 100 / 96 / 100 |

Os relatórios de Jest, Newman e Selenium usam nomes fixos e substituíram os de execuções anteriores do mesmo dia.

No painel do JMeter, o p95 da linha "Total" do DES-02 (2.438 ms) difere do calculado com todas as linhas do JTL (2.229 ms), usado no documento.

## Outras tentativas de 30/11/2026

- **Execução manual:** [DES-01](04-desempenho/painel-des01/index.html) (`des01.jtl`) e [DES-02](04-desempenho/des02.jtl). Esse DES-02 teve cerca de 43% de falhas, o arquivo está incompleto (29.883 registros completos) e não há painel. Não foi possível confirmar se o sistema ficou aberto durante todo o teste. Há também a [saída do Jest](01-unitarios/saida-jest.txt) e o Lighthouse do navegador ([HTML](06-usabilidade/127.0.0.1_3000-20261130T194524.html)).
- **Execução do script às 19:53:** [saídas](execucao-20261130-195314/3-selenium.txt). O Selenium aprovou 12/15; três cenários falharam com "fetch failed", de causa não identificada. Não chegou aos testes de carga. Os arquivos `03-e2e/RESP-05-falha.png`, `RESP-06-falha.png` e `RESP-07-falha.png` são dos horários dessa execução.

## Prints do trabalho

- [fig05-jest-cobertura.png](01-unitarios/fig05-jest-cobertura.png)
- [fig06-newman-resumo.png](02-api/fig06-newman-resumo.png)
- [fig07-newman-falha-recuperacao-pagamento.png](02-api/fig07-newman-falha-recuperacao-pagamento.png)
- [fig08a-cardapio.png](03-e2e/fig08a-cardapio.png)
- [fig08b-finalizacao-consentimento.png](03-e2e/fig08b-finalizacao-consentimento.png)
- [fig08c-pedido-pago.png](03-e2e/fig08c-pedido-pago.png)
- [fig09a-cartao-recusado.png](03-e2e/fig09a-cartao-recusado.png)
- [fig09b-pagamento-fora-do-ar.png](03-e2e/fig09b-pagamento-fora-do-ar.png)
- [fig09c-resgate-pontos.png](03-e2e/fig09c-resgate-pontos.png)
- [fig10-resultado-suite-e2e.png](03-e2e/fig10-resultado-suite-e2e.png)
- [fig11a-android-360x740.png](03-e2e/fig11a-android-360x740.png)
- [fig11b-tablet-768x1024.png](03-e2e/fig11b-tablet-768x1024.png)
- [fig11c-totem-1080x1920.png](03-e2e/fig11c-totem-1080x1920.png)
- [fig12-jmeter-carga-500-usuarios.png](04-desempenho/fig12-jmeter-carga-500-usuarios.png)
- [fig13a-zap-antes-da-correcao.png](05-seguranca/fig13a-zap-antes-da-correcao.png)
- [fig13b-zap-depois-da-correcao.png](05-seguranca/fig13b-zap-depois-da-correcao.png)
- [fig14-lighthouse.png](06-usabilidade/fig14-lighthouse.png)
