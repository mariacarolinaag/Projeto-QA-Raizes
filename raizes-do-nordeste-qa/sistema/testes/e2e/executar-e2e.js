'use strict';
/**
 * TESTES E2E (Selenium WebDriver + Chrome) – fluxo do cliente no celular,
 * mais testes de RESPONSIVIDADE em vários tamanhos de tela.
 * Esta suíte também é a SUÍTE DE REGRESSÃO executada a cada alteração.
 *
 * Uso: node testes/e2e/executar-e2e.js   (com o sistema rodando em 127.0.0.1:3000)
 * Saída: ../evidencias/03-e2e/ (prints, resultado.json, relatorio.html)
 */
const fs = require('fs');
const path = require('path');
const { Builder, By, until } = require('selenium-webdriver');
const chrome = require('selenium-webdriver/chrome');

const BASE = process.env.BASE_URL || 'http://127.0.0.1:3000';
const PAG = process.env.PAG_URL || 'http://127.0.0.1:4000';
const SAIDA = path.resolve(__dirname, '..', '..', '..', 'evidencias', '03-e2e');
const CELULAR = { nome: 'iPhone 13 mini', width: 375, height: 812, mobile: true };

fs.mkdirSync(SAIDA, { recursive: true });

let driver;
let cliques = 0;
const resultados = [];

const sel = (testid) => By.css(`[data-testid="${testid}"]`);

async function emular({ width, height, mobile }) {
  await driver.sendDevToolsCommand('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 2, mobile });
  await driver.sendDevToolsCommand('Emulation.setTouchEmulationEnabled', mobile ? { enabled: true, maxTouchPoints: 5 } : { enabled: false });
}
async function visivel(testid, timeout = 5000) {
  const el = await driver.wait(until.elementLocated(sel(testid)), timeout);
  await driver.wait(until.elementIsVisible(el), timeout);
  return el;
}
async function clicar(testid) {
  const el = await visivel(testid);
  await driver.wait(until.elementIsEnabled(el), 5000);
  await driver.executeScript('arguments[0].scrollIntoView({block:"center"})', el);
  await el.click();
  cliques += 1;
}
async function texto(testid) {
  return (await visivel(testid)).getText();
}
async function esperarTexto(testid, contem, timeout = 6000) {
  await driver.wait(async () => (await texto(testid)).includes(contem), timeout, `"${testid}" não mostrou "${contem}"`);
}
async function print(nome) {
  const arquivo = `${nome}.png`;
  fs.writeFileSync(path.join(SAIDA, arquivo), await driver.takeScreenshot(), 'base64');
  return arquivo;
}
async function post(url, corpo) {
  await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: corpo ? JSON.stringify(corpo) : undefined });
}
async function reiniciar() {
  await post(`${BASE}/api/test/reset`);
  await post(`${PAG}/admin/reset`);
  await driver.get(BASE);
  await visivel('unidade-u1');
}
function verificar(condicao, mensagem) {
  if (!condicao) throw new Error(mensagem);
}

async function cenario(id, titulo, requisitos, fn) {
  const inicio = Date.now();
  const r = { id, titulo, requisitos, status: 'APROVADO', detalhes: [], prints: [] };
  try {
    await reiniciar();
    await emular(CELULAR);
    cliques = 0;
    await fn(r);
  } catch (e) {
    r.status = 'REPROVADO';
    r.detalhes.push('ERRO: ' + e.message.split('\n')[0]);
    try { r.prints.push(await print(`${id}-falha`)); } catch (_) { /* ignora */ }
  }
  r.duracaoMs = Date.now() - inicio;
  resultados.push(r);
  console.log(`${r.status === 'APROVADO' ? '✔' : '✘'} ${id} – ${titulo} (${r.duracaoMs} ms)`);
  r.detalhes.forEach((d) => console.log('     ' + d));
}

// ============================ CENÁRIOS ============================
async function cenarios() {
  await cenario('E2E-01', 'Fluxo completo de compra no celular em até 3 cliques', 'RQ03, CA11, RF01–RF07', async (r) => {
    await clicar('unidade-u1');
    await visivel('add-p1');
    r.prints.push(await print('E2E-01a-cardapio'));
    cliques = 0; // a contagem começa após a escolha do produto (RQ03)
    await clicar('add-p1');
    await clicar('btn-finalizar');
    r.prints.push(await print('E2E-01b-finalizacao'));
    await clicar('btn-pagar');
    await esperarTexto('status-pedido', 'Pago');
    r.prints.push(await print('E2E-01c-pedido-pago'));
    r.detalhes.push(`Cliques após escolher o produto: ${cliques} (meta ≤ 3)`);
    verificar(cliques <= 3, `Foram necessários ${cliques} cliques`);
  });

  await cenario('E2E-02', 'Pagamento recusado exibe mensagem e não conclui o pedido', 'CA08, RF05', async (r) => {
    await clicar('unidade-u1');
    await clicar('add-p5');
    await clicar('btn-finalizar');
    await (await visivel('select-pagamento')).sendKeys('Cartão de teste – recusado');
    await clicar('btn-pagar');
    await esperarTexto('mensagem', 'Pagamento não autorizado');
    r.detalhes.push('Mensagem: ' + (await texto('mensagem')));
    verificar(await (await visivel('btn-pagar')).isDisplayed(), 'Cliente deveria continuar na finalização');
    r.prints.push(await print('E2E-02-pagamento-recusado'));
  });

  await cenario('E2E-03', 'Consentimento LGPD desmarcado por padrão e pedido concluído sem aceitar', 'CA12, RQ06, RNF03', async (r) => {
    await clicar('unidade-u1');
    await clicar('add-p1');
    await clicar('btn-finalizar');
    const marcado = await (await visivel('consentimento')).isSelected();
    r.detalhes.push(`Checkbox "Aceito receber promoções" marcado ao abrir: ${marcado}`);
    verificar(marcado === false, 'Consentimento veio pré-marcado');
    r.prints.push(await print('E2E-03-consentimento-desmarcado'));
    await clicar('btn-pagar');
    await esperarTexto('status-pedido', 'Pago');
    r.detalhes.push('Pedido concluído sem aceitar marketing');
  });

  await cenario('E2E-04', 'Quiosque de Caruaru não exibe produtos que exigem cozinha completa', 'CA02, RF02', async (r) => {
    await clicar('unidade-u2');
    await visivel('add-p1');
    const cuscuz = await driver.findElements(sel('produto-p2'));
    const cafe = await driver.findElements(sel('produto-p7'));
    const bolo = await driver.findElements(sel('produto-p3'));
    r.detalhes.push(`Cuscuz visível: ${cuscuz.length > 0} · Café da manhã completo visível: ${cafe.length > 0} · Bolo (sem estoque) visível: ${bolo.length > 0}`);
    verificar(cuscuz.length === 0 && cafe.length === 0 && bolo.length === 0, 'Produto indevido exibido');
    r.prints.push(await print('E2E-04-cardapio-caruaru'));
  });

  await cenario('E2E-05', 'Login com senha inválida exibe mensagem de erro', 'CTS02', async (r) => {
    await clicar('btn-entrar');
    await (await visivel('input-email')).sendKeys('ana@teste.com');
    await (await visivel('input-senha')).sendKeys('senhaErrada');
    await clicar('btn-login');
    await esperarTexto('mensagem-login', 'E-mail ou senha incorretos');
    r.detalhes.push('Mensagem: ' + (await texto('mensagem-login')));
    r.prints.push(await print('E2E-05-login-invalido'));
  });

  await cenario('E2E-06', 'Cliente logado usa 200 pontos como desconto', 'CA05, RF04', async (r) => {
    await clicar('btn-entrar');
    await (await visivel('input-email')).sendKeys('ana@teste.com');
    await (await visivel('input-senha')).sendKeys('Teste@123');
    await clicar('btn-login');
    await esperarTexto('saudacao', 'Ana');
    await clicar('unidade-u3');
    await clicar('add-p2');
    await clicar('add-p2');
    await clicar('btn-finalizar');
    await esperarTexto('saldo-pontos', '300');
    const campo = await visivel('input-pontos');
    await campo.clear();
    await campo.sendKeys('200');
    await esperarTexto('desconto', '10,00');
    await esperarTexto('total', '32,00');
    r.detalhes.push(`Subtotal ${await texto('subtotal')} · Desconto ${await texto('desconto')} · Total ${await texto('total')}`);
    r.prints.push(await print('E2E-06a-resgate-pontos'));
    await clicar('btn-pagar');
    await esperarTexto('status-pedido', 'Pago');
    await esperarTexto('total-pago', 'ganhou 32 pontos');
    r.detalhes.push(await texto('total-pago'));
    r.prints.push(await print('E2E-06b-pedido-com-pontos'));
  });

  await cenario('E2E-07', 'Botão "Finalizar" desabilitado com pedido vazio', 'CA15', async (r) => {
    await clicar('unidade-u1');
    const btn = await visivel('btn-finalizar');
    const habilitado = await btn.isEnabled();
    r.detalhes.push(`Finalizar habilitado com carrinho vazio: ${habilitado} · Barra: "${await texto('resumo-carrinho')}"`);
    verificar(!habilitado, 'Botão deveria estar desabilitado');
    r.prints.push(await print('E2E-07-carrinho-vazio'));
  });

  await cenario('E2E-08', 'Serviço de pagamento fora do ar: mensagem clara e nova tentativa com sucesso', 'CA09, RQ04', async (r) => {
    await clicar('unidade-u1');
    await clicar('add-p4');
    await clicar('btn-finalizar');
    await post(`${PAG}/admin/modo`, { modo: 'fora_do_ar' });
    await clicar('btn-pagar');
    await esperarTexto('mensagem', 'Nenhum valor foi cobrado');
    r.detalhes.push('Mensagem: ' + (await texto('mensagem')));
    r.prints.push(await print('E2E-08a-pagamento-fora-do-ar'));
    await post(`${PAG}/admin/modo`, { modo: 'normal' });
    await clicar('btn-pagar');
    await esperarTexto('status-pedido', 'Pago');
    r.detalhes.push('Após o serviço voltar, a nova tentativa foi aprovada (mesmo pedido)');
    r.prints.push(await print('E2E-08b-recuperacao'));
  });
}

// ======================== RESPONSIVIDADE ========================
const DISPOSITIVOS = [
  { nome: 'Android pequeno (Galaxy S8)', width: 360, height: 740, mobile: true },
  { nome: 'iPhone 13 mini', width: 375, height: 812, mobile: true },
  { nome: 'iPhone 14', width: 390, height: 844, mobile: true },
  { nome: 'iPhone 14 Pro Max', width: 430, height: 932, mobile: true },
  { nome: 'Tablet (iPad)', width: 768, height: 1024, mobile: true },
  { nome: 'Totem vertical (Full HD)', width: 1080, height: 1920, mobile: false },
  { nome: 'Desktop', width: 1366, height: 768, mobile: false },
];

async function responsividade() {
  for (const [i, d] of DISPOSITIVOS.entries()) {
    const id = `RESP-${String(i + 1).padStart(2, '0')}`;
    const inicio = Date.now();
    const r = { id, titulo: `Responsividade – ${d.nome} (${d.width}×${d.height})`, requisitos: 'RNF01', status: 'APROVADO', detalhes: [], prints: [] };
    try {
      await reiniciar();
      await emular(d);
      await driver.navigate().refresh();
      await clicar('unidade-u1');
      await visivel('add-p1');
      await clicar('add-p1');
      const m = await driver.executeScript(`
        const doc = document.documentElement;
        const alvos = [...document.querySelectorAll('button, select, input')].filter(e => e.offsetParent !== null);
        const pequenos = alvos.filter(e => { const b = e.getBoundingClientRect(); return e.type !== 'checkbox' && (b.height < 44 || b.width < 44); })
          .map(e => (e.dataset.testid || e.id || e.tagName) + ' ' + Math.round(e.getBoundingClientRect().width) + 'x' + Math.round(e.getBoundingClientRect().height));
        return { larguraTela: doc.clientWidth, larguraConteudo: doc.scrollWidth, alvos: alvos.length, pequenos };`);
      r.detalhes.push(`Largura da tela ${m.larguraTela}px · largura do conteúdo ${m.larguraConteudo}px · ${m.alvos} elementos de toque`);
      verificar(m.larguraConteudo <= m.larguraTela, 'Há rolagem horizontal (conteúdo maior que a tela)');
      verificar(m.pequenos.length === 0, 'Alvos de toque menores que 44px: ' + m.pequenos.join(', '));
      r.detalhes.push('Sem rolagem horizontal · todos os alvos de toque ≥ 44px');
      r.prints.push(await print(`${id}-${d.width}x${d.height}-cardapio`));
      await clicar('btn-finalizar');
      r.prints.push(await print(`${id}-${d.width}x${d.height}-finalizacao`));
    } catch (e) {
      r.status = 'REPROVADO';
      r.detalhes.push('ERRO: ' + e.message.split('\n')[0]);
      try { r.prints.push(await print(`${id}-falha`)); } catch (_) { /* ignora */ }
    }
    r.duracaoMs = Date.now() - inicio;
    resultados.push(r);
    console.log(`${r.status === 'APROVADO' ? '✔' : '✘'} ${r.id} – ${r.titulo} (${r.duracaoMs} ms)`);
    r.detalhes.forEach((x) => console.log('     ' + x));
  }
}

// ============================ RELATÓRIO ============================
function escapar(s) {
  return String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
}
function gerarRelatorio(inicio, versaoChrome) {
  const aprovados = resultados.filter((r) => r.status === 'APROVADO').length;
  fs.writeFileSync(path.join(SAIDA, 'resultado.json'), JSON.stringify({ executadoEm: inicio, navegador: versaoChrome, total: resultados.length, aprovados, resultados }, null, 2));
  const linhas = resultados.map((r) => `
    <tr class="${r.status === 'APROVADO' ? 'ok' : 'falha'}">
      <td><strong>${escapar(r.id)}</strong></td><td>${escapar(r.titulo)}<ul>${r.detalhes.map((d) => `<li>${escapar(d)}</li>`).join('')}</ul></td>
      <td>${escapar(r.requisitos)}</td><td>${escapar(r.status)}</td><td>${r.duracaoMs} ms</td>
      <td>${r.prints.map((p) => `<a href="${escapar(p)}"><img src="${escapar(p)}" alt="${escapar(p)}"></a>`).join('')}</td>
    </tr>`).join('');
  fs.writeFileSync(path.join(SAIDA, 'relatorio.html'), `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8">
<title>Relatório E2E – Raízes do Nordeste</title>
<style>body{font-family:system-ui,sans-serif;margin:24px;color:#2b2118}table{border-collapse:collapse;width:100%}td,th{border:1px solid #ddd;padding:8px;vertical-align:top;font-size:14px}
th{background:#a8461f;color:#fff;text-align:left}tr.ok td:nth-child(4){color:#2f6b3a;font-weight:700}tr.falha td:nth-child(4){color:#b3261e;font-weight:700}
img{height:180px;margin:2px;border:1px solid #ccc}ul{margin:6px 0 0;padding-left:18px;color:#555}</style></head><body>
<h1>Relatório de Testes E2E e Responsividade</h1>
<p><strong>Sistema:</strong> Raízes do Nordeste – Pedido com Pagamento Simulado · <strong>Ferramenta:</strong> Selenium WebDriver ${escapar(require('selenium-webdriver/package.json').version)} + ${escapar(versaoChrome)}<br>
<strong>Executado em:</strong> ${escapar(new Date(inicio).toLocaleString('pt-BR'))} · <strong>Resultado:</strong> ${aprovados} de ${resultados.length} aprovados</p>
<table><thead><tr><th>ID</th><th>Cenário</th><th>Requisitos</th><th>Status</th><th>Tempo</th><th>Evidências</th></tr></thead><tbody>${linhas}</tbody></table></body></html>`);
  return aprovados;
}

(async () => {
  const inicio = new Date().toISOString();
  const opcoes = new chrome.Options().addArguments('--headless=new', '--window-size=1400,2000', '--disable-gpu', '--no-first-run', '--lang=pt-BR');
  const builder = new Builder().forBrowser('chrome').setChromeOptions(opcoes);
  // ChromeDriver oficial (Chrome for Testing). Pode ser trocado pela variável CHROMEDRIVER.
  const chromedriver = process.env.CHROMEDRIVER || path.join(require('os').homedir(), 'tools', 'chromedriver-win64', 'chromedriver.exe');
  if (fs.existsSync(chromedriver)) builder.setChromeService(new chrome.ServiceBuilder(chromedriver));
  driver = await builder.build();
  let versao = 'Chrome';
  try {
    versao = 'Chrome ' + (await driver.getCapabilities()).getBrowserVersion();
    await cenarios();
    await responsividade();
  } finally {
    await driver.quit();
  }
  const aprovados = gerarRelatorio(inicio, versao);
  console.log(`\nResultado: ${aprovados}/${resultados.length} aprovados · relatório em ${path.join(SAIDA, 'relatorio.html')}`);
  process.exitCode = aprovados === resultados.length ? 0 : 1;
})();
