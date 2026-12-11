// Página pública de pedidos da NSP Comercial de Alimentos (/pizza): sem login, pensada para o celular.
// O preço mostrado aqui é só informativo: o servidor recalcula tudo a partir do cadastro.
import { useEffect, useMemo, useRef, useState } from 'react';
import { api, moeda } from './api.js';

// ------------------------------------------------------------------ utilidades
// a loja vem do endereço: /pizza/<loja> (sem isso, vale a loja padrão). Sacola e dados salvos são separados por loja.
const LOJA = (window.location.pathname.match(/^\/pizza\/([a-z0-9-]+)/i) || [])[1]?.toLowerCase() ?? '';
const CAMINHO = LOJA ? `/pizza/${LOJA}` : '/pizza';
const chaveLoja = (k) => (LOJA ? `${k}:${LOJA}` : k);
const comLoja = (u) => (LOJA ? `${u}${u.includes('?') ? '&' : '?'}loja=${encodeURIComponent(LOJA)}` : u);
const guardar = (k, v) => { try { localStorage.setItem(chaveLoja(k), JSON.stringify(v)); } catch { /* sem armazenamento */ } };
const ler = (k, padrao) => { try { const v = localStorage.getItem(chaveLoja(k)); return v ? JSON.parse(v) : padrao; } catch { return padrao; } };
const limpar = (k) => { try { localStorage.removeItem(chaveLoja(k)); } catch { /* sem armazenamento */ } };
const apiLoja = { get: (u) => api.get(comLoja(u)), post: (u, b) => api.post(comLoja(u), b) };
const soNumeros = (v) => String(v).replace(/\D/g, '');
const mascaraTelefone = (v) => {
  const n = soNumeros(v).slice(0, 11);
  if (n.length <= 2) return n;
  if (n.length <= 6) return `(${n.slice(0, 2)}) ${n.slice(2)}`;
  if (n.length <= 10) return `(${n.slice(0, 2)}) ${n.slice(2, 6)}-${n.slice(6)}`;
  return `(${n.slice(0, 2)}) ${n.slice(2, 7)}-${n.slice(7)}`;
};
const semAcento = (t) => String(t).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

// ------------------------------------------------------------------ ícones (traço, herdam a cor do texto)
const CAMINHOS = {
  check: <path d="M20 6 9 17l-5-5" />,
  fechar: <><path d="M18 6 6 18" /><path d="m6 6 12 12" /></>,
  voltar: <><path d="m12 19-7-7 7-7" /><path d="M19 12H5" /></>,
  lixeira: <><path d="M3 6h18" /><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6" /><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2" /></>,
  relogio: <><circle cx="12" cy="12" r="10" /><path d="M12 6v6l4 2" /></>,
  entrega: <><circle cx="18.5" cy="17.5" r="3.5" /><circle cx="5.5" cy="17.5" r="3.5" /><circle cx="15" cy="5" r="1" /><path d="M12 17.5V14l-3-3 4-3 2 3h2" /></>,
  loja: <><path d="m2 7 4.41-4.41A2 2 0 0 1 7.83 2h8.34a2 2 0 0 1 1.42.59L22 7" /><path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8" /><path d="M15 22v-4a2 2 0 0 0-2-2h-2a2 2 0 0 0-2 2v4" /><path d="M2 7h20" /></>,
  pix: <><rect x="3" y="3" width="5" height="5" /><rect x="16" y="3" width="5" height="5" /><rect x="3" y="16" width="5" height="5" /><path d="M21 16h-3a2 2 0 0 0-2 2v3" /><path d="M12 7v3a2 2 0 0 1-2 2H7" /><path d="M12 3h.01" /><path d="M12 16v.01" /><path d="M16 12h1" /><path d="M21 12v.01" /></>,
  dinheiro: <><rect x="2" y="6" width="20" height="12" rx="2" /><circle cx="12" cy="12" r="2" /><path d="M6 12h.01" /><path d="M18 12h.01" /></>,
  cartao: <><rect x="2" y="5" width="20" height="14" rx="2" /><path d="M2 10h20" /></>,
  usuario: <><path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2" /><circle cx="12" cy="7" r="4" /></>,
  busca: <><circle cx="11" cy="11" r="8" /><path d="m21 21-4.3-4.3" /></>,
};
function Icone({ nome, className = 'h-5 w-5' }) {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">{CAMINHOS[nome]}</svg>;
}

// ------------------------------------------------------------------ ilustrações (provisórias, até entrarem as fotos reais)
const COBERTURAS = [
  [/calabresa/, ['#b3392f', '#8e2a22'], 'rodelas'],
  [/frango|catupiry/, ['#e9c98a', '#d9a95a'], 'tiras'],
  [/portuguesa|presunto/, ['#e58f8f', '#c96a6a'], 'rodelas'],
  [/margherita|manjeric/, ['#2f8f46', '#1f6b32'], 'folhas'],
  [/bacon/, ['#b5523b', '#8a3a28'], 'tiras'],
  [/mussarela|queijo/, ['#fff0b3', '#f4d36b'], 'pontos'],
  [/chocolate|brigadeiro/, ['#5b3a29', '#3d2418'], 'pontos'],
];
function hash(s) { let h = 0; for (let i = 0; i < s.length; i += 1) h = (h * 31 + s.charCodeAt(i)) >>> 0; return h; }

function Arte({ tipo, nome, className = '' }) {
  const id = useMemo(() => `a${hash(nome)}`, [nome]);
  if (tipo === 'pizza') {
    const n = semAcento(nome);
    const achado = COBERTURAS.find(([re]) => re.test(n));
    const cores = achado ? achado[1] : ['#d9533f', '#b53a2a'];
    const modo = achado ? achado[2] : 'rodelas';
    const h = hash(nome);
    const pecas = Array.from({ length: 11 }, (_, i) => {
      const ang = ((i * 137 + (h % 90)) % 360) * (Math.PI / 180);
      const r = 14 + ((i * 19 + (h % 13)) % 30);
      return { x: 60 + Math.cos(ang) * r, y: 60 + Math.sin(ang) * r, g: (i * 41 + h) % 360 };
    });
    return (
      <svg viewBox="0 0 120 120" className={className} role="img" aria-label={`Ilustração de pizza ${nome}`}>
        <defs><radialGradient id={`${id}m`}><stop offset="0" stopColor="#f6c453" /><stop offset="1" stopColor="#e0962a" /></radialGradient></defs>
        <circle cx="60" cy="60" r="56" fill="#c98a3f" /><circle cx="60" cy="60" r="50" fill="#e9b25c" />
        <circle cx="60" cy="60" r="45" fill="#d4402b" /><circle cx="60" cy="60" r="42" fill={`url(#${id}m)`} />
        {pecas.map((p, i) => {
          if (modo === 'tiras') return <rect key={i} x={p.x - 6} y={p.y - 2} width="12" height="4.5" rx="2" fill={cores[i % 2]} transform={`rotate(${p.g} ${p.x} ${p.y})`} />;
          if (modo === 'folhas') return <ellipse key={i} cx={p.x} cy={p.y} rx="5.5" ry="3" fill={cores[i % 2]} transform={`rotate(${p.g} ${p.x} ${p.y})`} />;
          if (modo === 'pontos') return <circle key={i} cx={p.x} cy={p.y} r="3.4" fill={cores[i % 2]} opacity="0.9" />;
          return <circle key={i} cx={p.x} cy={p.y} r="6" fill={cores[0]} stroke={cores[1]} strokeWidth="1.2" />;
        })}
      </svg>
    );
  }
  if (tipo === 'bebida') {
    return (
      <svg viewBox="0 0 120 120" className={className} role="img" aria-label={`Ilustração de ${nome}`}>
        <rect x="44" y="14" width="32" height="10" rx="3" fill="#7a4b2a" />
        <path d="M46 24h28v14c10 8 13 18 13 30v36a8 8 0 0 1-8 8H41a8 8 0 0 1-8-8V68c0-12 3-22 13-30z" fill="#e8f1f7" stroke="#b6c9d6" strokeWidth="2" />
        <path d="M37 66h46v38a4 4 0 0 1-4 4H41a4 4 0 0 1-4-4z" fill="#c8102e" /><rect x="37" y="76" width="46" height="14" fill="#fff" opacity="0.9" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 120 120" className={className} role="img" aria-label={`Ilustração de ${nome}`}>
      <circle cx="60" cy="60" r="52" fill="#fde7c4" /><path d="M30 52h60l-6 38a6 6 0 0 1-6 5H42a6 6 0 0 1-6-5z" fill="#e9b25c" /><rect x="26" y="44" width="68" height="10" rx="5" fill="#c98a3f" />
    </svg>
  );
}

function Marca({ pequeno = false }) {
  return (
    <div className="flex items-center gap-3">
      <div className={`flex shrink-0 items-center justify-center rounded-full bg-white font-black tracking-tight text-nsp ${pequeno ? 'h-9 w-9 text-sm' : 'h-14 w-14 text-xl'}`}>NSP</div>
      <div className="leading-tight">
        <p className={`font-extrabold ${pequeno ? 'text-sm' : 'text-lg'}`}>NSP</p>
        <p className={`${pequeno ? 'text-[11px]' : 'text-xs'} opacity-90`}>Comercial de Alimentos</p>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ acompanhamento do pedido
const ETAPAS = {
  ENTREGA: [['NOVO', 'Pedido recebido'], ['EM_PREPARO', 'Preparando'], ['SAIU', 'Saiu para entrega'], ['ENTREGUE', 'Entregue']],
  RETIRADA: [['NOVO', 'Pedido recebido'], ['EM_PREPARO', 'Preparando'], ['SAIU', 'Pronto para retirar'], ['ENTREGUE', 'Retirado']],
};

function Acompanhar({ resposta, tipo, aoNovo }) {
  const [st, setSt] = useState(null);
  const [copiado, setCopiado] = useState(false);
  useEffect(() => {
    const buscar = () => apiLoja.get(`/api/publico/pizza/pedido/${resposta.codigo}`).then(setSt).catch(() => {});
    buscar();
    const t = setInterval(buscar, 8000);
    return () => clearInterval(t);
  }, [resposta.codigo]);
  const etapas = ETAPAS[tipo] ?? ETAPAS.ENTREGA;
  const concluido = st?.status === 'ENTREGUE';
  // pedido concluído: todas as etapas ficam com o visto
  const atual = concluido ? etapas.length : Math.max(0, etapas.findIndex(([s]) => s === (st?.status ?? 'NOVO')));
  const cancelado = st?.status === 'CANCELADO';
  const final = cancelado || concluido;
  useEffect(() => { if (final) limpar('nsp_pedido'); }, [final]);
  const pagoPix = resposta.pagamento === 'PIX' && st?.pago;
  const [erroPg, setErroPg] = useState('');
  const recusado = ['rejected', 'cancelled'].includes(st?.mpStatus);
  const emAnalise = ['pending', 'in_process', 'in_mediation', 'authorized'].includes(st?.mpStatus);
  // abre a página de pagamento do Mercado Pago (link novo se o anterior foi recusado ou venceu)
  const pagar = async () => {
    setErroPg('');
    try {
      let url = st?.checkoutUrl ?? resposta.checkoutUrl;
      if (recusado || !url) url = (await apiLoja.post(`/api/publico/pizza/pedido/${resposta.codigo}/pagar`)).checkoutUrl;
      window.location.href = url;
    } catch (e) { setErroPg(e.message); }
  };
  const copiar = async () => { try { await navigator.clipboard.writeText(resposta.pix.copiaECola); setCopiado(true); setTimeout(() => setCopiado(false), 2500); } catch { /* copie manualmente */ } };
  return (
    <div className="mx-auto min-h-screen max-w-md bg-nsp-creme">
      <header className="bg-nsp px-4 py-4 text-white"><Marca pequeno /></header>
      <div className="space-y-4 p-4">
        <div className="rounded-2xl bg-white p-5 text-center shadow-sm ring-1 ring-black/5">
          <p className="text-sm text-slate-500">Código do seu pedido</p>
          <p className="text-4xl font-black tracking-[0.3em] text-nsp">{resposta.codigo}</p>
          <p className="mt-1 text-sm text-slate-500">Total {moeda(resposta.total)} · {tipo === 'ENTREGA' ? 'entrega' : 'retirada na loja'}</p>
        </div>

        {concluido && (
          <div className="rounded-2xl bg-emerald-50 p-5 text-center ring-1 ring-emerald-200">
            <Icone nome="check" className="mx-auto h-9 w-9 rounded-full bg-emerald-500 p-1.5 text-white" />
            <p className="mt-2 text-lg font-bold text-emerald-900">Pedido finalizado!</p>
            <p className="mt-1 text-sm text-emerald-800">{tipo === 'ENTREGA' ? 'Seu pedido foi entregue.' : 'Seu pedido foi retirado.'} Obrigado por pedir na NSP. Bom apetite!</p>
          </div>
        )}
        {cancelado ? (
          <div className="rounded-2xl bg-red-50 p-4 text-center text-red-800">Este pedido foi cancelado. Se foi engano, faça um novo pedido ou fale com a loja.</div>
        ) : (
          <ol className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-black/5" aria-label="Andamento do pedido">
            {etapas.map(([s, nome], i) => (
              <li key={s} className="flex gap-3">
                <div className="flex flex-col items-center">
                  <span className={`flex h-7 w-7 items-center justify-center rounded-full text-xs font-bold ${i < atual ? 'bg-emerald-500 text-white' : i === atual ? 'bg-nsp text-white ring-4 ring-nsp-claro' : 'bg-slate-200 text-slate-500'}`}>{i < atual ? <Icone nome="check" className="h-4 w-4" /> : i + 1}</span>
                  {i < etapas.length - 1 && <span className={`my-1 w-0.5 flex-1 ${i < atual ? 'bg-emerald-400' : 'bg-slate-200'}`} style={{ minHeight: 22 }} />}
                </div>
                <p className={`pb-4 pt-0.5 text-sm ${i === atual ? 'font-semibold text-slate-900' : i < atual ? 'text-slate-600' : 'text-slate-400'}`}>{nome}</p>
              </li>
            ))}
          </ol>
        )}

        {resposta.pagamento === 'MP' && !cancelado && (
          <div className="rounded-2xl bg-white p-5 text-center shadow-sm ring-1 ring-black/5">
            {st?.pago ? <p className="flex items-center justify-center gap-2 font-semibold text-emerald-700"><Icone nome="check" /> Pagamento aprovado. Obrigado!</p> : (
              <>
                <Icone nome="cartao" className="mx-auto h-8 w-8 text-nsp" />
                <p className="mt-1 font-semibold">{recusado ? 'Pagamento não aprovado' : emAnalise ? 'Pagamento em análise' : 'Falta pagar'}</p>
                <p className="mt-1 text-sm text-slate-500">
                  {recusado ? 'O Mercado Pago não aprovou. Você pode tentar de novo com outro cartão ou pelo Pix.' : emAnalise ? 'Assim que o Mercado Pago confirmar, esta tela atualiza sozinha.' : 'Pague com cartão, Pix ou saldo do Mercado Pago, em ambiente seguro.'}
                </p>
                <button type="button" onClick={pagar} className="mt-3 w-full rounded-xl bg-nsp py-3 font-semibold text-white active:scale-[0.99]">{recusado ? 'Tentar de novo' : emAnalise ? 'Ver pagamento' : 'Pagar agora'}</button>
                {erroPg && <p role="alert" className="mt-2 text-sm text-red-700">{erroPg}</p>}
              </>
            )}
          </div>
        )}
        {resposta.pagamento === 'PIX' && !cancelado && (
          <div className="rounded-2xl bg-white p-5 text-center shadow-sm ring-1 ring-black/5">
            {pagoPix ? <p className="flex items-center justify-center gap-2 font-semibold text-emerald-700"><Icone nome="check" /> Pix recebido. Obrigado!</p> : (
              <>
                <p className="font-semibold">Pague com Pix para confirmar</p>
                {resposta.pix?.qrBase64 && <img alt="QR Code do Pix" className="mx-auto my-3 h-48 w-48" src={`data:image/png;base64,${resposta.pix.qrBase64}`} />}
                <p className="break-all rounded-lg bg-slate-50 p-2 text-[11px] text-slate-600">{resposta.pix?.copiaECola}</p>
                <button type="button" onClick={copiar} className="mt-3 w-full rounded-xl bg-nsp py-3 font-semibold text-white active:scale-[0.99]">{copiado ? 'Código copiado!' : 'Copiar código Pix'}</button>
                <p className="mt-2 text-xs text-slate-500">Abra o app do seu banco, escolha Pix copia e cola. O Pix vale por 30 minutos e esta tela confirma sozinha.</p>
              </>
            )}
          </div>
        )}
        {!['PIX', 'MP'].includes(resposta.pagamento) && !cancelado && (
          <p className="rounded-2xl bg-white p-4 text-center text-sm text-slate-600 shadow-sm ring-1 ring-black/5">
            Pagamento {resposta.pagamento === 'DINHEIRO' ? 'em dinheiro' : 'no cartão'} {tipo === 'ENTREGA' ? 'na entrega' : 'na retirada'}.
          </p>
        )}
        {!final && <p className="text-center text-xs text-slate-500">Esta tela atualiza sozinha. Guarde o código.</p>}
        <button type="button" onClick={aoNovo} className={final ? 'w-full rounded-xl bg-nsp py-3.5 font-bold text-white active:scale-[0.99]' : 'w-full rounded-xl border border-nsp py-3 font-semibold text-nsp'}>{final ? 'Pedir novamente' : 'Voltar ao cardápio'}</button>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ preço da pizza com vários sabores
// o maior preço entre os sabores (ou a média, se a loja configurou assim): o servidor recalcula do mesmo jeito
function precoPizza(c, tamanhoId, ids) {
  const valores = ids.map((id) => c.itens.find((i) => i.id === id)?.precos.find((p) => p.tamanhoId === tamanhoId)?.preco).filter((v) => v !== undefined);
  if (!valores.length) return 0;
  if (c.precoSabores === 'MEDIA') return Math.round((valores.reduce((x, y) => x + y, 0) / valores.length) * 100) / 100;
  return Math.max(...valores);
}

// ------------------------------------------------------------------ escolha do item (folha de baixo)
function Folha({ item, c, aoAdicionar, aoFechar }) {
  const ehPizza = item.tipo === 'pizza';
  const tamanhosDoItem = ehPizza ? c.tamanhos.filter((t) => item.precos.some((p) => p.tamanhoId === t.id)) : [];
  const [tam, setTam] = useState(ehPizza ? tamanhosDoItem[Math.floor((tamanhosDoItem.length - 1) / 2)]?.id ?? null : null);
  const [sabores, setSabores] = useState([item.id]);
  const [qtd, setQtd] = useState(1);
  const [obs, setObs] = useState('');
  useEffect(() => {
    document.body.style.overflow = 'hidden';
    const esc = (e) => { if (e.key === 'Escape') aoFechar(); };
    window.addEventListener('keydown', esc);
    return () => { document.body.style.overflow = ''; window.removeEventListener('keydown', esc); };
  }, [aoFechar]);

  const tamanho = c.tamanhos.find((t) => t.id === tam);
  const maximo = tamanho?.maxSabores ?? 1;
  const disponiveis = ehPizza ? c.itens.filter((i) => i.tipo === 'pizza' && i.precos.some((p) => p.tamanhoId === tam)) : [];
  const trocarTamanho = (id) => {
    const t = c.tamanhos.find((x) => x.id === id);
    setTam(id);
    // ao mudar de tamanho, fica só o que o tamanho aceita e tem preço
    setSabores((atual) => {
      const ok = atual.filter((sid) => c.itens.find((i) => i.id === sid)?.precos.some((p) => p.tamanhoId === id)).slice(0, t?.maxSabores ?? 1);
      return ok.length ? ok : [item.id];
    });
  };
  const alternar = (id) => setSabores((atual) => {
    if (atual.includes(id)) return atual.length > 1 ? atual.filter((x) => x !== id) : atual;
    if (maximo === 1) return [id];
    return atual.length < maximo ? [...atual, id] : atual;
  });
  const preco = ehPizza ? precoPizza(c, tam, sabores) : item.precos[0].preco;
  const nomesSabores = sabores.map((id) => c.itens.find((i) => i.id === id)?.nome).filter(Boolean);
  const adicionar = () => {
    if (ehPizza) aoAdicionar({ tipo: 'pizza', sabores: sabores.map((id, k) => ({ id, nome: nomesSabores[k] })), tamanhoId: tam, tamanho: tamanho?.nome ?? '', preco, qtd, obs: obs.trim() });
    else aoAdicionar({ tipo: item.tipo, itemId: item.id, nome: item.nome, tamanhoId: null, tamanho: '', preco, qtd, obs: obs.trim() });
  };
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 sm:items-center" onClick={aoFechar} role="dialog" aria-modal="true" aria-label={item.nome}>
      <div className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-t-3xl bg-white sm:rounded-3xl" onClick={(e) => e.stopPropagation()}>
        <div className="relative bg-nsp-creme p-4">
          <button type="button" onClick={aoFechar} aria-label="Fechar" className="absolute right-3 top-3 flex h-9 w-9 items-center justify-center rounded-full bg-white shadow"><Icone nome="fechar" /></button>
          <Arte tipo={item.tipo} nome={ehPizza ? nomesSabores.join(' ') || item.nome : item.nome} className="mx-auto h-36 w-36" />
        </div>
        <div className="space-y-4 p-4">
          <div>
            <h2 className="text-xl font-extrabold">{ehPizza && nomesSabores.length > 1 ? nomesSabores.join(' + ') : item.nome}</h2>
            {item.descricao && sabores.length === 1 && <p className="mt-1 text-sm text-slate-600">{item.descricao}</p>}
          </div>
          {ehPizza && (
            <>
              <fieldset>
                <legend className="mb-2 text-sm font-semibold">1. Escolha o tamanho</legend>
                <div className="grid gap-2">
                  {tamanhosDoItem.map((t) => (
                    <label key={t.id} className={`flex cursor-pointer items-center justify-between rounded-xl border-2 px-4 py-3 ${tam === t.id ? 'border-nsp bg-nsp-claro' : 'border-slate-200'}`}>
                      <span className="flex items-center gap-3">
                        <input type="radio" name="tam" className="accent-[#c8102e]" checked={tam === t.id} onChange={() => trocarTamanho(t.id)} />
                        <span><span className="block font-medium">{t.nome}</span><span className="text-xs text-slate-500">até {t.maxSabores} sabor{t.maxSabores > 1 ? 'es' : ''}</span></span>
                      </span>
                      <span className="font-semibold">{moeda(precoPizza(c, t.id, tam === t.id ? sabores : [item.id]))}</span>
                    </label>
                  ))}
                </div>
              </fieldset>
              <fieldset>
                <legend className="mb-1 flex w-full items-center justify-between text-sm font-semibold">
                  <span>2. Escolha {maximo > 1 ? `até ${maximo} sabores` : 'o sabor'}</span>
                  <span className={`rounded-full px-2 py-0.5 text-xs ${sabores.length === maximo ? 'bg-nsp text-white' : 'bg-slate-100 text-slate-600'}`}>{sabores.length}/{maximo}</span>
                </legend>
                {maximo > 1 && <p className="mb-2 text-xs text-slate-500">{c.precoSabores === 'MEDIA' ? 'O preço é a média dos sabores escolhidos.' : 'O preço é o do sabor mais caro entre os escolhidos.'}</p>}
                <ul className="space-y-2">
                  {disponiveis.map((i) => {
                    const marcado = sabores.includes(i.id);
                    const cheio = !marcado && maximo > 1 && sabores.length >= maximo;
                    return (
                      <li key={i.id}>
                        <button type="button" disabled={cheio} onClick={() => alternar(i.id)} aria-pressed={marcado}
                          className={`flex w-full items-center gap-3 rounded-xl border-2 p-2 text-left ${marcado ? 'border-nsp bg-nsp-claro' : 'border-slate-200'} ${cheio ? 'opacity-40' : ''}`}>
                          <Arte tipo="pizza" nome={i.nome} className="h-11 w-11 shrink-0" />
                          <span className="min-w-0 flex-1"><span className="block text-sm font-semibold">{i.nome}</span>{i.descricao && <span className="line-clamp-1 text-xs text-slate-500">{i.descricao}</span>}</span>
                          <span className="text-xs text-slate-600">{moeda(i.precos.find((p) => p.tamanhoId === tam)?.preco ?? 0)}</span>
                          <span className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-md border-2 ${marcado ? 'border-nsp bg-nsp text-white' : 'border-slate-300'}`}>{marcado && <Icone nome="check" className="h-4 w-4" />}</span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </fieldset>
            </>
          )}
          <label className="block text-sm font-semibold">{ehPizza ? '3. ' : ''}Alguma observação?
            <textarea className="mt-1 w-full rounded-xl border border-slate-300 p-3 text-sm font-normal" rows={2} maxLength={150} placeholder="Ex.: sem cebola, bem passada…" value={obs} onChange={(e) => setObs(e.target.value)} />
          </label>
        </div>
        <div className="sticky bottom-0 flex items-center gap-3 border-t border-slate-100 bg-white p-4">
          <div className="flex items-center rounded-xl border border-slate-300">
            <button type="button" className="h-11 w-11 text-xl" aria-label="Diminuir" onClick={() => setQtd((q) => Math.max(1, q - 1))}>−</button>
            <span className="w-8 text-center font-semibold" aria-live="polite">{qtd}</span>
            <button type="button" className="h-11 w-11 text-xl" aria-label="Aumentar" onClick={() => setQtd((q) => Math.min(20, q + 1))}>+</button>
          </div>
          <button type="button" disabled={!c.aberta || (ehPizza && (!tam || !sabores.length))} onClick={adicionar}
            className="h-11 flex-1 rounded-xl bg-nsp font-semibold text-white disabled:opacity-50 active:scale-[0.99]">
            {c.aberta ? `Adicionar · ${moeda(preco * qtd)}` : 'Loja fechada'}
          </button>
        </div>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ página
const FORMAS = { MP: ['Pagamento online', 'Pague agora com cartão, Pix ou saldo, em ambiente seguro', 'cartao'], PIX: ['Pix', 'Pague agora, confirmação na hora', 'pix'], DINHEIRO: ['Dinheiro', 'Pague quando receber', 'dinheiro'], CARTAO: ['Cartão', 'Débito ou crédito na máquina', 'cartao'] };

// ------------------------------------------------------------------ conta do cliente
const STATUS_PEDIDO = { NOVO: 'Recebido', EM_PREPARO: 'Preparando', SAIU: 'A caminho / pronto', ENTREGUE: 'Concluído', CANCELADO: 'Cancelado' };
const dataCurta = (iso) => new Date(iso).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

function Conta({ c, conta, pedidos, aoAutenticar, aoSair, aoVoltar, aoRepetir, aoAcompanhar, aoAtualizar }) {
  const [modo, setModo] = useState('entrar');
  const [d, setD] = useState({ nome: '', email: '', telefone: '', senha: '' });
  const [dados, setDados] = useState(() => ({ nome: conta?.nome ?? '', telefone: mascaraTelefone(conta?.telefone ?? ''), endereco: conta?.endereco ?? '', bairroId: conta?.bairroId ? String(conta.bairroId) : '' }));
  const [erro, setErro] = useState('');
  const [msg, setMsg] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const campo = 'w-full rounded-xl border border-slate-300 px-3 py-3 text-base';

  const enviar = async (e) => {
    e.preventDefault();
    setErro(''); setMsg(''); setOcupado(true);
    try {
      if (modo === 'esqueci') {
        await apiLoja.post('/api/publico/pizza/conta/esqueci', { email: d.email });
        setMsg('Se este e-mail tiver conta, enviamos um link para criar uma nova senha. Confira também o spam. O link vale por 1 hora.');
        return;
      }
      const r = modo === 'criar'
        ? await apiLoja.post('/api/publico/pizza/conta/criar', { nome: d.nome, email: d.email, telefone: d.telefone, senha: d.senha })
        : await apiLoja.post('/api/publico/pizza/conta/entrar', { email: d.email, senha: d.senha });
      aoAutenticar(r.cliente);
    } catch (x) { setErro(x.message); } finally { setOcupado(false); }
  };
  const salvar = async (e) => {
    e.preventDefault();
    setErro(''); setMsg(''); setOcupado(true);
    try {
      const r = await apiLoja.post('/api/publico/pizza/conta/dados', { nome: dados.nome, telefone: dados.telefone, endereco: dados.endereco, bairroId: dados.bairroId ? Number(dados.bairroId) : null });
      aoAtualizar(r.cliente); setMsg('Dados salvos.');
    } catch (x) { setErro(x.message); } finally { setOcupado(false); }
  };

  return (
    <div className="mx-auto min-h-screen max-w-lg bg-nsp-creme pb-10">
      <header className="sticky top-0 z-20 flex items-center gap-2 bg-nsp px-3 py-3 text-white">
        <button type="button" onClick={aoVoltar} aria-label="Voltar" className="flex h-9 w-9 items-center justify-center rounded-full bg-white/15"><Icone nome="voltar" /></button>
        <h1 className="font-bold">{conta ? 'Minha conta' : 'Entrar ou criar conta'}</h1>
      </header>
      <div className="space-y-4 p-4">
        {erro && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-800">{erro}</p>}

        {!conta ? (
          <form onSubmit={enviar} className="space-y-3 rounded-2xl bg-white p-4 shadow-sm ring-1 ring-black/5">
            {modo === 'esqueci' && <h2 className="font-bold">Esqueci minha senha</h2>}
            <div className={modo === 'esqueci' ? 'hidden' : 'grid grid-cols-2 gap-2'} role="tablist">
              {[['entrar', 'Já tenho conta'], ['criar', 'Criar conta']].map(([k, t]) => (
                <button key={k} type="button" role="tab" aria-selected={modo === k} onClick={() => { setModo(k); setErro(''); }} className={`rounded-xl border-2 py-2.5 text-sm font-semibold ${modo === k ? 'border-nsp bg-nsp-claro text-nsp-escuro' : 'border-slate-200'}`}>{t}</button>
              ))}
            </div>
            {modo === 'criar' && (
              <>
                <label className="block text-sm font-medium">Nome<input className={`${campo} mt-1`} autoComplete="name" value={d.nome} onChange={(e) => setD({ ...d, nome: e.target.value })} required /></label>
                <label className="block text-sm font-medium">WhatsApp<input className={`${campo} mt-1`} inputMode="tel" autoComplete="tel" placeholder="(00) 00000-0000" value={d.telefone} onChange={(e) => setD({ ...d, telefone: mascaraTelefone(e.target.value) })} required /></label>
              </>
            )}
            <label className="block text-sm font-medium">E-mail<input type="email" className={`${campo} mt-1`} autoComplete="email" value={d.email} onChange={(e) => setD({ ...d, email: e.target.value })} required /></label>
            {modo !== 'esqueci' && <label className="block text-sm font-medium">Senha<input type="password" className={`${campo} mt-1`} autoComplete={modo === 'criar' ? 'new-password' : 'current-password'} value={d.senha} onChange={(e) => setD({ ...d, senha: e.target.value })} required /></label>}
            {modo === 'criar' && <p className="text-xs text-slate-500">Mínimo de 8 caracteres, com letras e números.</p>}
            {modo === 'esqueci' && <p className="text-sm text-slate-600">Informe o e-mail da sua conta e enviaremos um link para criar uma nova senha.</p>}
            {msg && modo === 'esqueci' && <p className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-900">{msg}</p>}
            <button disabled={ocupado} className="h-12 w-full rounded-xl bg-nsp font-bold text-white disabled:opacity-50">{ocupado ? 'Aguarde…' : modo === 'criar' ? 'Criar minha conta' : modo === 'esqueci' ? 'Enviar link' : 'Entrar'}</button>
            {modo === 'entrar' && c.recuperarSenha && <button type="button" onClick={() => { setModo('esqueci'); setErro(''); setMsg(''); }} className="w-full text-center text-sm font-semibold text-nsp-escuro underline">Esqueci minha senha</button>}
            {modo === 'esqueci' && <button type="button" onClick={() => { setModo('entrar'); setErro(''); setMsg(''); }} className="w-full text-center text-sm font-semibold text-nsp-escuro underline">Voltar para o login</button>}
            <p className="text-center text-xs text-slate-500">Com a conta, seus dados e endereço ficam salvos e você vê seus pedidos anteriores.</p>
          </form>
        ) : (
          <>
            <form onSubmit={salvar} className="space-y-3 rounded-2xl bg-white p-4 shadow-sm ring-1 ring-black/5">
              <h2 className="font-bold">Meus dados</h2>
              <p className="text-sm text-slate-500">{conta.email}</p>
              <label className="block text-sm font-medium">Nome<input className={`${campo} mt-1`} value={dados.nome} onChange={(e) => setDados({ ...dados, nome: e.target.value })} /></label>
              <label className="block text-sm font-medium">WhatsApp<input className={`${campo} mt-1`} inputMode="tel" value={dados.telefone} onChange={(e) => setDados({ ...dados, telefone: mascaraTelefone(e.target.value) })} /></label>
              <label className="block text-sm font-medium">Bairro
                <select className={`${campo} mt-1`} value={dados.bairroId} onChange={(e) => setDados({ ...dados, bairroId: e.target.value })}>
                  <option value="">Selecione</option>
                  {c.bairros.map((b) => <option key={b.id} value={b.id}>{b.nome}</option>)}
                </select>
              </label>
              <label className="block text-sm font-medium">Rua, número e complemento<input className={`${campo} mt-1`} value={dados.endereco} onChange={(e) => setDados({ ...dados, endereco: e.target.value })} /></label>
              {msg && <p className="text-sm font-semibold text-emerald-700">{msg}</p>}
              <button disabled={ocupado} className="h-11 w-full rounded-xl border border-nsp font-semibold text-nsp disabled:opacity-50">Salvar dados</button>
            </form>

            <section className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-black/5">
              <h2 className="mb-2 font-bold">Meus pedidos</h2>
              {pedidos.length === 0 && <p className="text-sm text-slate-500">Você ainda não fez pedidos com esta conta.</p>}
              <ul className="divide-y divide-slate-100">
                {pedidos.map((p) => (
                  <li key={p.codigo} className="py-3">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-sm font-bold">#{p.codigo} <span className="font-normal text-slate-500">· {dataCurta(p.criadoEm)}</span></p>
                      <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${p.status === 'CANCELADO' ? 'bg-red-100 text-red-800' : p.status === 'ENTREGUE' ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-900'}`}>{STATUS_PEDIDO[p.status]}</span>
                    </div>
                    <p className="mt-1 text-sm text-slate-600">{p.itens.map((i) => `${i.qtd}× ${i.nome}${i.tamanho ? ` (${i.tamanho})` : ''}`).join(', ')}</p>
                    <p className="text-sm font-semibold">{moeda(p.total)}</p>
                    <div className="mt-2 flex gap-2">
                      {!['ENTREGUE', 'CANCELADO'].includes(p.status) && <button type="button" onClick={() => aoAcompanhar(p)} className="rounded-lg border border-nsp px-3 py-1.5 text-sm font-semibold text-nsp">Acompanhar</button>}
                      {p.repetivel && <button type="button" onClick={() => aoRepetir(p)} className="rounded-lg bg-nsp px-3 py-1.5 text-sm font-semibold text-white">Pedir novamente</button>}
                    </div>
                  </li>
                ))}
              </ul>
            </section>
            <button type="button" onClick={aoSair} className="w-full rounded-xl border border-slate-300 py-3 font-semibold text-slate-700">Sair da conta</button>
          </>
        )}
      </div>
    </div>
  );
}

function Redefinir({ token, aoConcluir }) {
  const [senha, setSenha] = useState('');
  const [repetir, setRepetir] = useState('');
  const [erro, setErro] = useState('');
  const [feito, setFeito] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const campo = 'w-full rounded-xl border border-slate-300 px-3 py-3 text-base';
  const enviar = async (e) => {
    e.preventDefault();
    if (senha !== repetir) { setErro('As senhas não são iguais.'); return; }
    setErro(''); setOcupado(true);
    try { await apiLoja.post('/api/publico/pizza/conta/redefinir', { token, senha }); setFeito(true); } catch (x) { setErro(x.message); } finally { setOcupado(false); }
  };
  return (
    <div className="mx-auto min-h-screen max-w-lg bg-nsp-creme">
      <header className="bg-nsp px-4 py-4 text-white"><Marca pequeno /></header>
      <div className="p-4">
        {feito ? (
          <div className="space-y-3 rounded-2xl bg-white p-5 text-center shadow-sm ring-1 ring-black/5">
            <Icone nome="check" className="mx-auto h-9 w-9 rounded-full bg-emerald-500 p-1.5 text-white" />
            <p className="text-lg font-bold">Senha alterada!</p>
            <p className="text-sm text-slate-600">Agora é só entrar com a nova senha.</p>
            <button type="button" onClick={aoConcluir} className="h-12 w-full rounded-xl bg-nsp font-bold text-white">Entrar</button>
          </div>
        ) : (
          <form onSubmit={enviar} className="space-y-3 rounded-2xl bg-white p-4 shadow-sm ring-1 ring-black/5">
            <h1 className="text-lg font-bold">Criar nova senha</h1>
            {erro && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-800">{erro}</p>}
            <label className="block text-sm font-medium">Nova senha<input type="password" autoComplete="new-password" className={`${campo} mt-1`} value={senha} onChange={(e) => setSenha(e.target.value)} required /></label>
            <label className="block text-sm font-medium">Repita a nova senha<input type="password" autoComplete="new-password" className={`${campo} mt-1`} value={repetir} onChange={(e) => setRepetir(e.target.value)} required /></label>
            <p className="text-xs text-slate-500">Mínimo de 8 caracteres, com letras e números.</p>
            <button disabled={ocupado} className="h-12 w-full rounded-xl bg-nsp font-bold text-white disabled:opacity-50">{ocupado ? 'Aguarde…' : 'Salvar nova senha'}</button>
          </form>
        )}
      </div>
    </div>
  );
}

export default function Pedido() {
  const [c, setC] = useState(null);
  const [erroCarga, setErroCarga] = useState('');
  const [carrinho, setCarrinho] = useState(() => ler('nsp_carrinho2', []));
  const [tela, setTela] = useState('cardapio');
  const [aberto, setAberto] = useState(null);
  const [busca, setBusca] = useState('');
  const [catAtiva, setCatAtiva] = useState('pizza');
  const [f, setF] = useState(() => ({ nome: '', telefone: '', endereco: '', bairroId: '', ...ler('nsp_cliente', {}), tipo: 'ENTREGA', pagamento: '', trocoPara: '', observacao: '' }));
  const [erro, setErro] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [resposta, setResposta] = useState(() => ler('nsp_pedido', null));
  const [tentou, setTentou] = useState(false);
  const [conta, setConta] = useState(null);
  const [pedidosConta, setPedidosConta] = useState([]);
  const [voltarPara, setVoltarPara] = useState('cardapio');
  const [tokenSenha, setTokenSenha] = useState(() => new URLSearchParams(window.location.search).get('redefinir') ?? '');
  const refs = useRef({});

  // dados da conta preenchem o formulário do pedido
  const aplicarConta = (cli) => setF((x) => ({ ...x, nome: cli.nome || x.nome, telefone: cli.telefone ? mascaraTelefone(cli.telefone) : x.telefone, endereco: cli.endereco || x.endereco, bairroId: cli.bairroId ? String(cli.bairroId) : x.bairroId }));
  const carregarConta = () => apiLoja.get('/api/publico/pizza/conta').then((r) => { setConta(r.cliente); setPedidosConta(r.pedidos); if (r.cliente) aplicarConta(r.cliente); }).catch(() => {});
  useEffect(() => { carregarConta(); }, []);
  const abrirConta = (origem) => { setVoltarPara(origem); setTela('conta'); };
  const sairDaConta = async () => { try { await apiLoja.post('/api/publico/pizza/conta/sair', {}); } catch { /* segue */ } setConta(null); setPedidosConta([]); setTela('cardapio'); };

  useEffect(() => { document.title = 'NSP Comercial de Alimentos — Peça online'; }, []);
  useEffect(() => {
    const codigo = new URLSearchParams(window.location.search).get('pedido');
    if (!codigo) return;
    apiLoja.get(`/api/publico/pizza/pedido/${encodeURIComponent(codigo)}`).then((st) => {
      const salvo = ler('nsp_pedido', null);
      const r = { ...(salvo?.codigo === st.codigo ? salvo : {}), codigo: st.codigo, total: st.total, pagamento: st.pagamento, tipo: st.tipo };
      guardar('nsp_pedido', r);
      setResposta(r);
    }).catch(() => {}).finally(() => window.history.replaceState(null, '', CAMINHO));
  }, []);
  useEffect(() => { apiLoja.get('/api/publico/pizza/cardapio').then(setC).catch((e) => setErroCarga(e.message)); }, []);
  useEffect(() => { guardar('nsp_carrinho2', carrinho); }, [carrinho]);
  useEffect(() => {
    if (!c) return;
    setF((x) => ({
      ...x,
      tipo: x.tipo === 'ENTREGA' && !c.entrega ? 'RETIRADA' : x.tipo === 'RETIRADA' && !c.retirada ? 'ENTREGA' : x.tipo,
      pagamento: x.pagamento || (c.pagamentos.mp ? 'MP' : c.pagamentos.pix ? 'PIX' : c.pagamentos.dinheiro ? 'DINHEIRO' : 'CARTAO'),
    }));
    // tira da sacola o que saiu do cardápio ou não cabe mais no tamanho, e atualiza os preços
    setCarrinho((cs) => cs.filter((i) => (i.tipo === 'pizza'
      ? i.sabores?.length > 0 && i.sabores.length <= (c.tamanhos.find((t) => t.id === i.tamanhoId)?.maxSabores ?? 0)
        && i.sabores.every((sb) => c.itens.find((it) => it.id === sb.id)?.precos.some((p) => p.tamanhoId === i.tamanhoId))
      : c.itens.some((it) => it.id === i.itemId))).map((i) => (i.tipo === 'pizza' ? { ...i, preco: precoPizza(c, i.tamanhoId, i.sabores.map((sb) => sb.id)) } : i)));
  }, [c]);

  const subtotal = carrinho.reduce((s, i) => s + i.preco * i.qtd, 0);
  const qtdTotal = carrinho.reduce((s, i) => s + i.qtd, 0);
  const bairro = c?.bairros.find((b) => String(b.id) === String(f.bairroId));
  const taxa = f.tipo === 'ENTREGA' && bairro ? bairro.taxa : 0;
  const total = subtotal + taxa;
  const faltaMinimo = c ? Math.max(0, c.pedidoMinimo - subtotal) : 0;

  const grupos = useMemo(() => {
    if (!c) return [];
    const q = semAcento(busca.trim());
    return [['pizza', 'Pizzas'], ['bebida', 'Bebidas'], ['outro', 'Outros']]
      .map(([tipo, titulo]) => [tipo, titulo, c.itens.filter((i) => i.tipo === tipo && (!q || semAcento(`${i.nome} ${i.descricao}`).includes(q)))])
      .filter(([, , l]) => l.length);
  }, [c, busca]);

  const irPara = (tipo) => { setCatAtiva(tipo); refs.current[tipo]?.scrollIntoView({ behavior: 'smooth', block: 'start' }); };
  const adicionar = (linha) => {
    const nome = linha.tipo === 'pizza' ? linha.sabores.map((sb) => sb.nome).join(' + ') : linha.nome;
    const chave = linha.tipo === 'pizza' ? `p|${linha.tamanhoId}|${linha.sabores.map((sb) => sb.id).sort().join(',')}|${linha.obs}` : `i|${linha.itemId}|${linha.obs}`;
    setCarrinho((cs) => {
      const i = cs.findIndex((x) => x.chave === chave);
      if (i >= 0) return cs.map((x, k) => (k === i ? { ...x, qtd: Math.min(20, x.qtd + linha.qtd) } : x));
      return [...cs, { ...linha, chave, nome }];
    });
    setAberto(null);
  };
  const repetir = (p) => {
    const linhas = [];
    for (const i of p.itens) {
      if (i.saborIds?.length) {
        const sabores = i.saborIds.map((id) => c.itens.find((it) => it.id === id)).filter(Boolean).map((it) => ({ id: it.id, nome: it.nome }));
        const tam = c.tamanhos.find((t) => t.id === i.tamanhoId);
        if (!tam || sabores.length !== i.saborIds.length) continue;
        linhas.push({ tipo: 'pizza', tamanhoId: tam.id, tamanho: tam.nome, sabores, qtd: i.qtd, obs: i.obs ?? '', preco: precoPizza(c, tam.id, sabores.map((sb) => sb.id)), chave: `p|${tam.id}|${sabores.map((sb) => sb.id).sort().join(',')}|${i.obs ?? ''}`, nome: sabores.map((sb) => sb.nome).join(' + ') });
      } else if (i.itemId) {
        const it = c.itens.find((x) => x.id === i.itemId);
        const pr = it?.precos.find((q) => q.tamanhoId === null);
        if (it && pr) linhas.push({ tipo: it.tipo, itemId: it.id, nome: it.nome, qtd: i.qtd, obs: i.obs ?? '', preco: pr.preco, chave: `i|${it.id}|${i.obs ?? ''}` });
      }
    }
    if (!linhas.length) { setErro('Esses itens não estão mais no cardápio.'); return; }
    setCarrinho(linhas);
    setErro('');
    setTela('finalizar');
  };
  const mudarQtd = (k, d) => setCarrinho((cs) => cs.map((x, i) => (i === k ? { ...x, qtd: Math.min(20, x.qtd + d) } : x)).filter((x) => x.qtd > 0));

  const problemas = [];
  if (!carrinho.length) problemas.push('Sua sacola está vazia.');
  if (f.nome.trim().length < 2) problemas.push('Informe seu nome.');
  if (soNumeros(f.telefone).length < 10) problemas.push('Informe o WhatsApp com DDD.');
  if (f.tipo === 'ENTREGA' && !f.bairroId) problemas.push('Escolha o bairro.');
  if (f.tipo === 'ENTREGA' && f.endereco.trim().length < 5) problemas.push('Informe rua e número.');
  if (faltaMinimo > 0) problemas.push(`Faltam ${moeda(faltaMinimo)} para o pedido mínimo.`);
  const trocoNum = Number(String(f.trocoPara).replace(',', '.')) || 0;
  if (f.pagamento === 'DINHEIRO' && trocoNum > 0 && trocoNum < total) problemas.push('O valor para troco é menor que o total.');

  const enviar = async (e) => {
    e.preventDefault();
    setTentou(true);
    if (problemas.length) { setErro(problemas[0]); return; }
    setEnviando(true); setErro('');
    try {
      const r = await apiLoja.post('/api/publico/pizza/pedido', {
        nome: f.nome, telefone: f.telefone, tipo: f.tipo, endereco: f.endereco, bairroId: f.tipo === 'ENTREGA' ? Number(f.bairroId) : undefined,
        pagamento: f.pagamento, trocoPara: f.pagamento === 'DINHEIRO' && trocoNum > 0 ? trocoNum : undefined, observacao: f.observacao,
        itens: carrinho.map((i) => (i.tipo === 'pizza'
          ? { sabores: i.sabores.map((sb) => sb.id), tamanhoId: i.tamanhoId, qtd: i.qtd, obs: i.obs }
          : { itemId: i.itemId, qtd: i.qtd, obs: i.obs })),
      });
      guardar('nsp_cliente', { nome: f.nome, telefone: f.telefone, endereco: f.endereco, bairroId: f.bairroId });
      const completo = { ...r, tipo: f.tipo };
      guardar('nsp_pedido', completo);
      setCarrinho([]);
      if (conta) carregarConta();
      if (r.checkoutUrl) { window.location.href = r.checkoutUrl; return; }
      setResposta(completo); setTela('cardapio');
    } catch (x) { setErro(x.message); } finally { setEnviando(false); }
  };

  if (erroCarga && !c) return <div className="p-8 text-center"><p className="text-red-700">{erroCarga}</p><button type="button" className="mt-3 underline" onClick={() => window.location.reload()}>Tentar de novo</button></div>;
  if (!c) {
    return (
      <div className="mx-auto max-w-2xl animate-pulse">
        <div className="h-36 bg-nsp" />
        <div className="space-y-3 p-4">{[1, 2, 3].map((n) => <div key={n} className="h-28 rounded-2xl bg-slate-200" />)}</div>
      </div>
    );
  }
  if (resposta) return <Acompanhar resposta={resposta} tipo={resposta.tipo ?? 'ENTREGA'} aoNovo={() => { limpar('nsp_pedido'); setResposta(null); }} />;

  if (tokenSenha) {
    return <Redefinir token={tokenSenha} aoConcluir={() => { setTokenSenha(''); window.history.replaceState(null, '', CAMINHO); abrirConta('cardapio'); }} />;
  }
  if (tela === 'conta') {
    return <Conta c={c} conta={conta} pedidos={pedidosConta} aoVoltar={() => setTela(voltarPara)} aoSair={sairDaConta}
      aoAutenticar={async (cli) => { setConta(cli); aplicarConta(cli); await carregarConta(); setTela(voltarPara); }}
      aoAtualizar={(cli) => { setConta(cli); aplicarConta(cli); }}
      aoRepetir={repetir}
      aoAcompanhar={(p) => { const r = { codigo: p.codigo, total: p.total, pagamento: p.pagamento, tipo: p.tipo }; guardar('nsp_pedido', r); setResposta(r); }} />;
  }

  const campo = (invalido) => `w-full rounded-xl border px-3 py-3 text-base ${invalido ? 'border-red-400 bg-red-50' : 'border-slate-300'}`;

  // ---------------------------------------------------------------- finalizar
  if (tela === 'finalizar') {
    return (
      <form onSubmit={enviar} className="mx-auto min-h-screen max-w-lg bg-nsp-creme pb-32" noValidate>
        <header className="sticky top-0 z-20 flex items-center gap-2 bg-nsp px-3 py-3 text-white">
          <button type="button" onClick={() => setTela('cardapio')} aria-label="Voltar ao cardápio" className="flex h-9 w-9 items-center justify-center rounded-full bg-white/15"><Icone nome="voltar" /></button>
          <h1 className="font-bold">Finalizar pedido</h1>
        </header>
        <div className="space-y-4 p-4">
          <section className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-black/5">
            <h2 className="mb-2 font-bold">Sua sacola</h2>
            {carrinho.length === 0 && <p className="text-sm text-slate-500">Vazia. <button type="button" className="underline" onClick={() => setTela('cardapio')}>Ver cardápio</button></p>}
            <ul className="divide-y divide-slate-100">
              {carrinho.map((i, k) => (
                <li key={i.chave} className="flex items-center gap-3 py-3">
                  <Arte tipo={i.tipo} nome={i.nome} className="h-12 w-12 shrink-0" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold">{i.nome}{i.tamanho ? ` · ${i.tamanho}` : ''}</p>
                    {i.obs && <p className="truncate text-xs text-slate-500">{i.obs}</p>}
                    <p className="text-sm text-slate-600">{moeda(i.preco * i.qtd)}</p>
                  </div>
                  <div className="flex items-center rounded-lg border border-slate-300">
                    <button type="button" className="flex h-9 w-9 items-center justify-center" aria-label={i.qtd === 1 ? `Remover ${i.nome}` : `Diminuir ${i.nome}`} onClick={() => mudarQtd(k, -1)}>{i.qtd === 1 ? <Icone nome="lixeira" className="h-4 w-4 text-nsp" /> : '−'}</button>
                    <span className="w-6 text-center text-sm font-semibold">{i.qtd}</span>
                    <button type="button" className="h-9 w-9" aria-label={`Aumentar ${i.nome}`} onClick={() => mudarQtd(k, 1)}>+</button>
                  </div>
                </li>
              ))}
            </ul>
            {faltaMinimo > 0 && (
              <div className="mt-2 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
                Pedido mínimo {moeda(c.pedidoMinimo)}: faltam {moeda(faltaMinimo)}.
                <div className="mt-2 h-1.5 rounded bg-amber-200"><div className="h-1.5 rounded bg-amber-500" style={{ width: `${Math.min(100, (subtotal / c.pedidoMinimo) * 100)}%` }} /></div>
              </div>
            )}
          </section>

          <section className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-black/5">
            <h2 className="mb-3 font-bold">Como você quer receber?</h2>
            <div className="grid grid-cols-2 gap-2" role="radiogroup">
              {c.entrega && <button type="button" role="radio" aria-checked={f.tipo === 'ENTREGA'} onClick={() => setF({ ...f, tipo: 'ENTREGA' })} className={`flex items-center justify-center gap-2 rounded-xl border-2 py-3 text-sm font-semibold ${f.tipo === 'ENTREGA' ? 'border-nsp bg-nsp-claro text-nsp-escuro' : 'border-slate-200'}`}><Icone nome="entrega" /> Entrega</button>}
              {c.retirada && <button type="button" role="radio" aria-checked={f.tipo === 'RETIRADA'} onClick={() => setF({ ...f, tipo: 'RETIRADA' })} className={`flex items-center justify-center gap-2 rounded-xl border-2 py-3 text-sm font-semibold ${f.tipo === 'RETIRADA' ? 'border-nsp bg-nsp-claro text-nsp-escuro' : 'border-slate-200'}`}><Icone nome="loja" /> Retirar na loja</button>}
            </div>
            {f.tipo === 'ENTREGA' ? (
              <div className="mt-3 space-y-3">
                <label className="block text-sm font-medium">Bairro
                  <select className={`${campo(tentou && !f.bairroId)} mt-1`} value={f.bairroId} onChange={(e) => setF({ ...f, bairroId: e.target.value })}>
                    <option value="">Selecione</option>
                    {c.bairros.map((b) => <option key={b.id} value={b.id}>{b.nome} — entrega {moeda(b.taxa)}</option>)}
                  </select>
                </label>
                <label className="block text-sm font-medium">Rua, número e complemento
                  <input className={`${campo(tentou && f.endereco.trim().length < 5)} mt-1`} autoComplete="street-address" value={f.endereco} onChange={(e) => setF({ ...f, endereco: e.target.value })} />
                </label>
              </div>
            ) : <p className="mt-3 rounded-lg bg-slate-50 p-3 text-sm text-slate-600">Você retira o pedido na loja. {c.tempoEstimado && `Previsão: ${c.tempoEstimado}.`}</p>}
          </section>

          <section className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-black/5">
            <h2 className="mb-3 font-bold">Seus dados</h2>
            {conta ? (
              <p className="mb-3 flex items-center justify-between rounded-lg bg-emerald-50 p-3 text-sm text-emerald-900"><span>Conta: <b>{conta.email}</b></span><button type="button" className="font-semibold underline" onClick={() => abrirConta('finalizar')}>Minha conta</button></p>
            ) : (
              <button type="button" onClick={() => abrirConta('finalizar')} className="mb-3 w-full rounded-xl border-2 border-dashed border-nsp bg-nsp-claro py-3 text-sm font-semibold text-nsp-escuro">Entre ou crie sua conta para salvar seus dados</button>
            )}
            <div className="space-y-3">
              <label className="block text-sm font-medium">Nome
                <input className={`${campo(tentou && f.nome.trim().length < 2)} mt-1`} autoComplete="name" value={f.nome} onChange={(e) => setF({ ...f, nome: e.target.value })} />
              </label>
              <label className="block text-sm font-medium">WhatsApp
                <input className={`${campo(tentou && soNumeros(f.telefone).length < 10)} mt-1`} inputMode="tel" autoComplete="tel" placeholder="(00) 00000-0000" value={f.telefone} onChange={(e) => setF({ ...f, telefone: mascaraTelefone(e.target.value) })} />
              </label>
              <p className="text-xs text-slate-500">{conta ? 'Seu endereço e contato ficam salvos na sua conta.' : 'Seus dados ficam salvos neste aparelho para o próximo pedido ser mais rápido.'}</p>
            </div>
          </section>

          <section className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-black/5">
            <h2 className="mb-3 font-bold">Pagamento</h2>
            <div className="space-y-2" role="radiogroup">
              {Object.entries(FORMAS).filter(([k]) => c.pagamentos[k.toLowerCase()]).map(([k, [nome, dica, icone]]) => (
                <button key={k} type="button" role="radio" aria-checked={f.pagamento === k} onClick={() => setF({ ...f, pagamento: k })}
                  className={`flex w-full items-center justify-between rounded-xl border-2 px-4 py-3 text-left ${f.pagamento === k ? 'border-nsp bg-nsp-claro' : 'border-slate-200'}`}>
                  <span className="flex items-center gap-3"><Icone nome={icone} className="h-6 w-6 text-nsp" /><span><span className="block font-semibold">{nome}{!['PIX', 'MP'].includes(k) ? (f.tipo === 'ENTREGA' ? ' na entrega' : ' na retirada') : ''}</span><span className="text-xs text-slate-500">{dica}</span></span></span>
                  <span className={`h-5 w-5 rounded-full border-2 ${f.pagamento === k ? 'border-nsp bg-nsp' : 'border-slate-300'}`} />
                </button>
              ))}
            </div>
            {f.pagamento === 'DINHEIRO' && (
              <div className="mt-3">
                <p className="mb-2 text-sm font-medium">Precisa de troco?</p>
                <div className="flex flex-wrap gap-2">
                  <button type="button" onClick={() => setF({ ...f, trocoPara: '' })} className={`rounded-full border px-3 py-1.5 text-sm ${!f.trocoPara ? 'border-nsp bg-nsp-claro font-semibold' : 'border-slate-300'}`}>Não preciso</button>
                  {[50, 100, 200].filter((v) => v >= total).map((v) => (
                    <button key={v} type="button" onClick={() => setF({ ...f, trocoPara: String(v) })} className={`rounded-full border px-3 py-1.5 text-sm ${Number(f.trocoPara) === v ? 'border-nsp bg-nsp-claro font-semibold' : 'border-slate-300'}`}>Para {moeda(v)}</button>
                  ))}
                </div>
                <input className={`${campo(false)} mt-2`} inputMode="decimal" placeholder="Outro valor (R$)" value={f.trocoPara} onChange={(e) => setF({ ...f, trocoPara: e.target.value })} />
              </div>
            )}
          </section>

          <section className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-black/5">
            <label className="block text-sm font-bold">Observações do pedido (opcional)
              <textarea className={`${campo(false)} mt-2 font-normal`} rows={2} maxLength={300} value={f.observacao} onChange={(e) => setF({ ...f, observacao: e.target.value })} />
            </label>
          </section>

          <section className="rounded-2xl bg-white p-4 text-sm shadow-sm ring-1 ring-black/5">
            <div className="flex justify-between"><span>Itens</span><span>{moeda(subtotal)}</span></div>
            {f.tipo === 'ENTREGA' && <div className="mt-1 flex justify-between"><span>Entrega</span><span>{bairro ? moeda(taxa) : 'escolha o bairro'}</span></div>}
            <div className="mt-2 flex justify-between border-t border-slate-100 pt-2 text-lg font-extrabold"><span>Total</span><span>{moeda(total)}</span></div>
          </section>
          {erro && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-800">{erro}</p>}
        </div>
        <div className="fixed inset-x-0 bottom-0 border-t border-slate-200 bg-white p-3">
          <button disabled={enviando || !c.aberta} className="mx-auto block h-12 w-full max-w-lg rounded-xl bg-nsp text-base font-bold text-white disabled:opacity-50 active:scale-[0.99]">
            {!c.aberta ? 'Loja fechada' : enviando ? 'Enviando…' : f.pagamento === 'MP' ? `Ir para o pagamento · ${moeda(total)}` : f.pagamento === 'PIX' ? `Confirmar e gerar Pix · ${moeda(total)}` : `Confirmar pedido · ${moeda(total)}`}
          </button>
        </div>
      </form>
    );
  }

  // ---------------------------------------------------------------- cardápio
  return (
    <div className="mx-auto min-h-screen max-w-2xl bg-nsp-creme pb-28">
      <header className="bg-nsp px-4 pb-8 pt-4 text-white">
        <div className="flex items-center justify-between gap-3">
          <Marca />
          <button type="button" onClick={() => abrirConta('cardapio')} className="flex items-center gap-1.5 rounded-full bg-white/15 px-3.5 py-1.5 text-sm font-semibold">
            <Icone nome="usuario" className="h-4 w-4" />{conta ? `Olá, ${conta.nome.split(' ')[0]}` : 'Entrar'}
          </button>
        </div>
        <h1 className="mt-4 text-2xl font-extrabold leading-tight">{c.nome}</h1>
        <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
          <span className={`flex items-center gap-1.5 rounded-full px-3 py-1 font-semibold ${c.aberta ? 'bg-emerald-500' : 'bg-slate-700'}`}><span className="h-2 w-2 rounded-full bg-white" />{c.aberta ? 'Aberto agora' : 'Fechado no momento'}</span>
          {c.tempoEstimado && <span className="flex items-center gap-1.5 rounded-full bg-white/20 px-3 py-1"><Icone nome="relogio" className="h-3.5 w-3.5" />{c.tempoEstimado}</span>}
          {c.pedidoMinimo > 0 && <span className="rounded-full bg-white/20 px-3 py-1">Mínimo {moeda(c.pedidoMinimo)}</span>}
        </div>
        {c.aviso && <p className="mt-3 rounded-lg bg-white/15 p-2 text-sm">{c.aviso}</p>}
      </header>

      <div className="sticky top-0 z-20 -mt-4 rounded-t-3xl bg-nsp-creme px-4 pb-2 pt-3 shadow-sm">
        <input type="search" aria-label="Buscar no cardápio" placeholder="Buscar pizza ou bebida" value={busca} onChange={(e) => setBusca(e.target.value)} className="w-full rounded-full border border-slate-200 bg-white px-4 py-2.5 text-sm" />
        <nav className="mt-2 flex gap-2 overflow-x-auto pb-1" aria-label="Categorias">
          {grupos.map(([tipo, titulo]) => (
            <button key={tipo} type="button" onClick={() => irPara(tipo)} className={`shrink-0 rounded-full px-4 py-1.5 text-sm font-semibold ${catAtiva === tipo ? 'bg-nsp text-white' : 'bg-white text-slate-700 ring-1 ring-slate-200'}`}>{titulo}</button>
          ))}
        </nav>
      </div>

      {!c.aberta && <p className="mx-4 mt-3 rounded-xl bg-amber-50 p-3 text-sm text-amber-900">Estamos fechados agora. Dá para ver o cardápio e montar a sacola, mas só é possível confirmar quando abrirmos.</p>}

      <main className="space-y-6 px-4 pt-3">
        {grupos.map(([tipo, titulo, lista]) => (
          <section key={tipo} ref={(el) => { refs.current[tipo] = el; }} style={{ scrollMarginTop: 120 }}>
            <h2 className="text-lg font-extrabold">{titulo}</h2>
            {tipo === 'pizza' && c.tamanhos.length > 0 && <p className="mb-2 text-xs text-slate-500">{c.tamanhos.map((t) => `${t.nome}: ${t.maxSabores === 1 ? '1 sabor' : `até ${t.maxSabores} sabores`}`).join(' · ')}</p>}
            {tipo !== 'pizza' && <div className="mb-2" />}
            <ul className="space-y-3">
              {lista.map((i) => {
                const menor = Math.min(...i.precos.map((p) => p.preco));
                return (
                  <li key={i.id}>
                    <button type="button" onClick={() => setAberto(i)} className="flex w-full items-center gap-3 rounded-2xl bg-white p-3 text-left shadow-sm ring-1 ring-black/5 transition active:scale-[0.99]">
                      <div className="min-w-0 flex-1">
                        <p className="font-bold">{i.nome}</p>
                        {i.descricao && <p className="mt-0.5 line-clamp-2 text-sm text-slate-500">{i.descricao}</p>}
                        <p className="mt-2 text-sm font-semibold text-nsp">{i.precos.length > 1 ? 'a partir de ' : ''}{moeda(menor)}</p>
                      </div>
                      <Arte tipo={i.tipo} nome={i.nome} className="h-24 w-24 shrink-0" />
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
        {grupos.length === 0 && <p className="py-10 text-center text-slate-500">{busca ? `Nada encontrado para “${busca}”.` : 'Cardápio em preparação. Volte em instantes!'}</p>}
        <footer className="pb-6 pt-4 text-center text-xs text-slate-400">NSP Comercial de Alimentos · ilustrações meramente ilustrativas</footer>
      </main>

      {qtdTotal > 0 && (
        <div className="fixed inset-x-0 bottom-0 z-30 p-3">
          <button type="button" onClick={() => setTela('finalizar')} className="mx-auto flex h-14 w-full max-w-2xl items-center justify-between rounded-2xl bg-nsp px-5 font-bold text-white shadow-lg active:scale-[0.99]">
            <span className="flex items-center gap-2"><span className="flex h-7 min-w-7 items-center justify-center rounded-full bg-white px-2 text-sm text-nsp">{qtdTotal}</span>Ver sacola</span>
            <span>{moeda(subtotal)}</span>
          </button>
        </div>
      )}
      {aberto && <Folha item={aberto} c={c} aoAdicionar={adicionar} aoFechar={() => setAberto(null)} />}
    </div>
  );
}
