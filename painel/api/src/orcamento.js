// Orçamento de entrega: interpreta uma lista colada ("Sal 100", "Leite 50", "250 Paes"...).
// Tudo que é colado é pão ou lanche: "Sal", "Milho", "Leite" são sabores de pão caseiro (R$0,40; R$0,30 quando o
// total de pães passa de 150), nunca produtos do estoque. Os preços seguem a tabela de entrega do PDV (itensPadrao()).

export const ENTREGA = [
  { id: 'e1', descricao: 'PÃO CASEIRO', unidade: 'un', preco: 0.4, qtdFaixa: 150, precoFaixa: 0.3, termos: 'pao caseiro', padrao: true },
  { id: 'e2', descricao: 'PÃO DELÍCIA SEM RECHEIO - BANDEJA 4 UN', unidade: 'bandeja', preco: 4.08, termos: 'pao delicia sem recheio' },
  { id: 'e3', descricao: 'PÃO DELÍCIA COM RECHEIO - BANDEJA 4 UN', unidade: 'bandeja', preco: 4.8, termos: 'pao delicia com recheio' },
  { id: 'e4', descricao: 'MINI ESFIRRA - PRATO 3 UN', unidade: 'prato', preco: 4.5, termos: 'mini esfirra' },
  { id: 'e5', descricao: 'MINI ENROLADINHO - PRATO 3 UN', unidade: 'prato', preco: 4.5, termos: 'mini enroladinho' },
  { id: 'e6', descricao: 'PÃO PIZZA - PRATO', unidade: 'prato', preco: 6, termos: 'pao pizza' },
  { id: 'e7', descricao: 'PÃO DE HOT DOG - PACOTE (KG)', unidade: 'kg', preco: 14.99, termos: 'pao hot dog' },
  { id: 'e8', descricao: 'PÃO DE HAMBÚRGUER - PACOTE (KG)', unidade: 'kg', preco: 14.99, termos: 'pao hamburguer' },
  // sabores especiais: R$0,50 cada, sempre, sem faixa de desconto e sem entrar na conta dos 150 pães caseiros
  { id: 'e9', descricao: 'PÃO ESPECIAL', unidade: 'un', preco: 0.5, termos: 'pao especial' },
];
const ESPECIAIS = new Set(['cacau', 'cebola', 'cenoura', 'oregano']);

const UNIDADES = {
  kg: 'kg', kgs: 'kg', quilo: 'kg', quilos: 'kg',
  g: 'g', gr: 'g', grs: 'g', grama: 'g', gramas: 'g',
};
const LIGACAO = new Set(['de', 'do', 'da', 'dos', 'das', 'e', 'com', 'x']);

export const semAcento = (t) => String(t ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
// singular simples: paes → pao, cebolas → cebola
const singular = (p) => (/(aes|oes)$/.test(p) ? p.slice(0, -3) + 'ao' : p.length > 3 && p.endsWith('s') ? p.slice(0, -1) : p);
const fichas = (t) => semAcento(t).replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter((x) => x && !LIGACAO.has(x)).map(singular);

// "Sal.   100" | "250 Paes" | "2kg de pão de hot dog" | "- leite 50" | "Milho 1,5 kg"
export function lerLinha(bruta) {
  const original = String(bruta ?? '').trim();
  if (!original) return null;
  const limpa = original.replace(/^[\s\-–•*·]+/, '');
  let numero = null;
  let unidade = null;
  let nome = limpa;
  const rx = /(\d+(?:[.,]\d+)?)\s*(kg|kgs|quilos?|gramas?|grs?|g|unidades?|unid|und|un|pcs?|pç|pcte|pct|pacotes?|caixas?|cx|bandejas?|pratos?)?\b/i;
  const mm = limpa.match(rx);
  if (mm) {
    numero = Number(mm[1].replace(',', '.'));
    if (mm[2]) unidade = UNIDADES[mm[2].toLowerCase()] ?? null;
    nome = (limpa.slice(0, mm.index) + ' ' + limpa.slice(mm.index + mm[0].length)).trim();
  }
  const tokens = fichas(nome);
  return { original, numero, unidade, nome: nome.replace(/[.:;,]+\s*$/, '').replace(/\s+/g, ' ').trim(), tokens };
}

// melhor palpite da unidade da quantidade, quando o texto não diz (só importa nos itens vendidos por kg)
export function interpretarQuantidade(numero, unidadeTexto, unidadeProduto) {
  const kg = /^(kg|kgs|quilo|quilos)$/i.test(String(unidadeProduto ?? '').trim());
  if (!kg) return { quantidade: numero, unidade: 'un', adivinhado: false };
  if (unidadeTexto) return { quantidade: numero, unidade: unidadeTexto, adivinhado: false };
  return numero >= 50 ? { quantidade: numero, unidade: 'g', adivinhado: true } : { quantidade: numero, unidade: 'kg', adivinhado: true };
}

const paraCandidato = (e) => ({ origem: 'entrega', id: e.id, descricao: e.descricao, unidade: e.unidade, preco: e.preco, qtdFaixa: e.qtdFaixa ?? null, precoFaixa: e.precoFaixa ?? null });
const CASEIRO = ENTREGA[0];

// Acha o item da tabela de entrega pelo nome. Sem correspondência ("sal", "milho", "leite"...), é um sabor de pão caseiro.
export function candidatosEntrega(tokens) {
  const q = tokens.filter((t) => t !== 'pao' && t !== 'mini');
  if (!q.length) return { candidatos: [paraCandidato(CASEIRO)], sabor: false };
  if (q.some((t) => ESPECIAIS.has(t))) return { candidatos: [paraCandidato(ENTREGA[8]), paraCandidato(CASEIRO)], sabor: true };
  const achados = ENTREGA.filter((e) => {
    const alvo = fichas(e.descricao + ' ' + e.termos);
    return q.every((t) => alvo.some((a) => a === t || a.startsWith(t)));
  });
  if (achados.length) return { candidatos: achados.map(paraCandidato), sabor: false };
  return { candidatos: [paraCandidato(CASEIRO), ...ENTREGA.slice(1).map(paraCandidato)], sabor: true };
}

// tabela de revenda (a mesma da entrega) para a aba "Revenda": itens com preço, faixa e unidade
export function tabelaRevenda() {
  return { itens: ENTREGA.map(paraCandidato), especiais: ['cacau', 'cebola', 'cenoura', 'orégano'] };
}

export function interpretarLista(texto) {
  const linhas = [];
  for (const bruta of String(texto ?? '').split(/\r?\n/).slice(0, 200)) {
    const l = lerLinha(bruta);
    if (!l) continue;
    const { candidatos: cands, sabor } = candidatosEntrega(l.tokens);
    const q = interpretarQuantidade(l.numero ?? 1, l.unidade, cands[0].unidade);
    // o sabor volta como foi digitado ("Orégano"), sem a palavra "pão"
    const saborTexto = sabor ? l.nome.replace(/\b(p[aã]es|p[aã]o)\b/gi, '').replace(/\s+/g, ' ').trim().toLowerCase() : '';
    linhas.push({ original: l.original, nome: l.nome, sabor: saborTexto, quantidade: q.quantidade, unidadeQtd: q.unidade, adivinhado: q.adivinhado, semNumero: l.numero === null, candidatos: cands, escolhido: 0 });
  }
  return { linhas };
}
