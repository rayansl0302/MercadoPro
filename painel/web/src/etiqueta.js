// Desenha a etiqueta da balança num <canvas>, na largura da cabeça de impressão da Niimbot B1 (384 px, 203 dpi).
// Preto no branco, sem meio-tom: é o que a térmica imprime bem.
import JsBarcode from 'jsbarcode';
import { moedaDeCentavos, pesoDeGramas } from './balanca.js';

export const LARGURA_PX = 384;
// altura (comprimento da etiqueta) em pixels a 203 dpi: 8 px por mm
export const ALTURAS = [['30 mm', 240], ['40 mm', 320], ['50 mm', 400]];

const FONTE = 'Arial, Helvetica, sans-serif';

// quebra o texto em no máximo `maxLinhas` linhas que caibam em `largura`; o que sobrar vira "…" no fim da última
export function quebrarTexto(ctx, texto, largura, maxLinhas) {
  const cabe = (t) => ctx.measureText(t).width <= largura;
  const cortar = (t, sufixo = '') => { let c = t; while (c.length > 1 && !cabe(c + sufixo)) c = c.slice(0, -1); return c + sufixo; };
  const todas = [];
  let atual = '';
  for (const p of String(texto).trim().split(/[ \t\r\n]+/).filter(Boolean)) {
    const teste = atual ? `${atual} ${p}` : p;
    if (!atual || cabe(teste)) atual = teste;
    else { todas.push(atual); atual = p; }
  }
  if (atual) todas.push(atual);
  const linhas = todas.slice(0, maxLinhas).map((l) => cortar(l));
  if (todas.length > maxLinhas) linhas[maxLinhas - 1] = cortar(linhas[maxLinhas - 1], '…');
  return linhas;
}

// dados: { nome, gramas, precoKgCentavos, totalCentavos, ean }
export function desenharEtiqueta(dados, alturaPx = 240, canvas = document.createElement('canvas')) {
  canvas.width = LARGURA_PX;
  canvas.height = alturaPx;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, LARGURA_PX, alturaPx);
  ctx.fillStyle = '#000';
  ctx.textBaseline = 'top';
  const margem = 10;
  const util = LARGURA_PX - 2 * margem;

  // código de barras EAN-13 (desenhado antes só para medir o espaço que ele ocupa embaixo)
  const barras = document.createElement('canvas');
  const formato = dados.formato ?? 'EAN13';
  JsBarcode(barras, dados.ean, {
    format: formato, width: formato === 'EAN13' ? 3 : 2, height: 54, displayValue: true, fontSize: 20, textMargin: 2, margin: 0,
    background: '#ffffff', lineColor: '#000000', font: 'Arial',
  });
  const escala = Math.min(1, util / barras.width);
  const bw = Math.round(barras.width * escala);
  const bh = Math.round(barras.height * escala);
  const yBarras = alturaPx - bh - 8;

  // nome do produto (até 2 linhas)
  let y = 8;
  ctx.font = `bold 26px ${FONTE}`;
  for (const linha of quebrarTexto(ctx, dados.nome, util, 2)) {
    ctx.fillText(linha, margem, y);
    y += 29;
  }

  // peso e preço por kg
  y += 2;
  ctx.font = `22px ${FONTE}`;
  ctx.fillText(`${pesoDeGramas(dados.gramas)}  ·  ${moedaDeCentavos(dados.precoKgCentavos)}/kg`, margem, y);
  y += 28;

  // valor total, grande, no espaço entre o texto e o código de barras
  const livre = yBarras - y;
  const tamanho = Math.max(28, Math.min(52, livre - 6));
  ctx.font = `bold ${tamanho}px ${FONTE}`;
  ctx.fillText(moedaDeCentavos(dados.totalCentavos), margem, y + Math.max(0, (livre - tamanho) / 2) - 2);

  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(barras, Math.round((LARGURA_PX - bw) / 2), yBarras, bw, bh);
  return canvas;
}

// Etiqueta com o QR de acesso rápido à tela da balança (o funcionário aponta a câmera e abre a tela certa).
// QR à esquerda, em módulos inteiros (nítido na térmica), e a instrução à direita.
export function desenharEtiquetaQr(modulos, tamanhoModulos, alturaPx = 240, canvas = document.createElement('canvas')) {
  canvas.width = LARGURA_PX;
  canvas.height = alturaPx;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, LARGURA_PX, alturaPx);
  ctx.fillStyle = '#000';
  const zonaQuieta = 4; // módulos de margem branca em volta do QR
  const total = tamanhoModulos + 2 * zonaQuieta;
  const lado = alturaPx - 16;
  const px = Math.max(1, Math.floor(lado / total)); // pixels por módulo, inteiro
  const ladoQr = px * total;
  const x0 = 8;
  const y0 = Math.round((alturaPx - ladoQr) / 2);
  for (let l = 0; l < tamanhoModulos; l++) {
    for (let c = 0; c < tamanhoModulos; c++) {
      if (modulos[l * tamanhoModulos + c]) ctx.fillRect(x0 + (c + zonaQuieta) * px, y0 + (l + zonaQuieta) * px, px, px);
    }
  }
  const xTexto = x0 + ladoQr + 6;
  const largura = LARGURA_PX - xTexto - 8;
  ctx.textBaseline = 'top';
  ctx.font = `bold 30px ${FONTE}`;
  let y = Math.max(10, Math.round(alturaPx / 2) - 70);
  for (const linha of quebrarTexto(ctx, 'ETIQUETA DE BALANÇA', largura, 3)) { ctx.fillText(linha, xTexto, y); y += 34; }
  ctx.font = `20px ${FONTE}`;
  y += 6;
  for (const linha of quebrarTexto(ctx, 'Aponte a câmera do celular', largura, 3)) { ctx.fillText(linha, xTexto, y); y += 24; }
  return canvas;
}

// Etiqueta de validade dos pães (mesma largura da balança): nome, quantidade, validade e código de barras.
// dados: { nome, quantidade, validade ('dd/mm/aaaa'), codigo (só números, Code 128) }
export function desenharEtiquetaValidade(dados, alturaPx = 240, canvas = document.createElement('canvas')) {
  canvas.width = LARGURA_PX;
  canvas.height = alturaPx;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, LARGURA_PX, alturaPx);
  ctx.fillStyle = '#000';
  ctx.textBaseline = 'top';
  const margem = 10;
  const util = LARGURA_PX - 2 * margem;

  const barras = document.createElement('canvas');
  JsBarcode(barras, dados.codigo, { format: 'CODE128', width: 2, height: 50, displayValue: true, fontSize: 18, textMargin: 2, margin: 0, background: '#ffffff', lineColor: '#000000', font: 'Arial' });
  const escala = Math.min(1, util / barras.width);
  const bw = Math.round(barras.width * escala);
  const bh = Math.round(barras.height * escala);
  const yBarras = alturaPx - bh - 8;

  let y = 8;
  ctx.font = `bold 26px ${FONTE}`;
  for (const linha of quebrarTexto(ctx, String(dados.nome).toUpperCase(), util, 2)) { ctx.fillText(linha, margem, y); y += 29; }
  y += 2;
  ctx.font = `22px ${FONTE}`;
  ctx.fillText(`Quantidade: ${dados.quantidade} un`, margem, y);
  y += 28;
  const livre = yBarras - y;
  const tamanho = Math.max(24, Math.min(40, livre - 6));
  ctx.font = `bold ${tamanho}px ${FONTE}`;
  ctx.fillText(`Val.: ${dados.validade}`, margem, y + Math.max(0, (livre - tamanho) / 2) - 2);

  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(barras, Math.round((LARGURA_PX - bw) / 2), yBarras, bw, bh);
  return canvas;
}

// Etiqueta de preço da gôndola: só o nome do produto e o preço, o maior que couber.
// dados: { nome, preco (reais), unidade }
export function desenharEtiquetaPreco(dados, alturaPx = 240, canvas = document.createElement('canvas')) {
  canvas.width = LARGURA_PX;
  canvas.height = alturaPx;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, LARGURA_PX, alturaPx);
  ctx.fillStyle = '#000';
  ctx.textBaseline = 'top';
  ctx.textAlign = 'center';
  const meio = LARGURA_PX / 2;
  const util = LARGURA_PX - 20;

  // nome: letra menor se não couber em 3 linhas
  const nome = String(dados.nome).toUpperCase();
  let letra = 34;
  let linhas;
  for (;;) {
    ctx.font = `bold ${letra}px ${FONTE}`;
    linhas = quebrarTexto(ctx, nome, util, 3);
    if (letra <= 22 || !linhas.some((l) => l.endsWith('…'))) break;
    letra -= 2;
  }
  let y = 10;
  for (const linha of linhas) { ctx.fillText(linha, meio, y); y += letra + 4; }

  // preço no espaço que sobra
  const preco = `R$ ${Number(dados.preco).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  const unidade = String(dados.unidade || 'un').toLowerCase();
  const livre = alturaPx - y - 8;
  let tamanho = Math.min(96, livre);
  ctx.font = `bold ${tamanho}px ${FONTE}`;
  while (tamanho > 28 && ctx.measureText(preco).width > util - 50) { tamanho -= 2; ctx.font = `bold ${tamanho}px ${FONTE}`; }
  const larguraPreco = ctx.measureText(preco).width;
  const yPreco = y + Math.max(0, (livre - tamanho) / 2);
  ctx.textAlign = 'left';
  const x = Math.round((LARGURA_PX - larguraPreco - 44) / 2);
  ctx.fillText(preco, x, yPreco);
  ctx.font = `bold 22px ${FONTE}`;
  ctx.fillText(unidade, x + larguraPreco + 8, yPreco + tamanho - 24);
  return canvas;
}
