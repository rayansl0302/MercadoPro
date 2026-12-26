// Rota /precos: etiquetas de preço para a gôndola (nome e preço), na mesma Niimbot B1 da balança.
// Busca o produto, monta a lista e imprime uma etiqueta por produto. A lista fica guardada no aparelho.
import { useEffect, useRef, useState } from 'react';
import { api } from './api.js';
import { lerAltura, useImpressora } from './balanca.jsx';
import { ALTURAS, desenharEtiquetaPreco } from './etiqueta.js';

const CHAVE = 'mp_etiquetas_preco';
const lerLista = () => {
  try {
    const v = JSON.parse(localStorage.getItem(CHAVE) ?? '[]');
    return Array.isArray(v) ? v.filter((x) => x && x.id && x.descricao) : [];
  } catch { return []; }
};
const reais = (v) => Number(v).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

// prévia igual ao que sai na impressora
function Previa({ produto, altura }) {
  const ref = useRef(null);
  useEffect(() => { desenharEtiquetaPreco({ nome: produto.descricao, preco: produto.preco, unidade: produto.unidade }, altura, ref.current); }, [produto, altura]);
  return <canvas ref={ref} className="w-full rounded border border-slate-300 bg-white" />;
}

export function Precos() {
  const [busca, setBusca] = useState('');
  const [achados, setAchados] = useState([]);
  const [lista, setLista] = useState(lerLista);
  const [erro, setErro] = useState('');
  const [altura, setAltura] = useState(lerAltura);
  const [andamento, setAndamento] = useState('');
  const imp = useImpressora();

  const mudarAltura = (v) => {
    setAltura(v);
    try { localStorage.setItem('mp_etiqueta_altura', String(v)); } catch { /* sem armazenamento */ }
  };

  const imprimir = async (produtos) => {
    setErro(''); imp.setErro('');
    try {
      for (let i = 0; i < produtos.length; i += 1) {
        const p = produtos[i];
        setAndamento(`Imprimindo ${i + 1} de ${produtos.length}…`);
        await imp.imprimir(desenharEtiquetaPreco({ nome: p.descricao, preco: p.preco, unidade: p.unidade }, altura));
      }
    } catch (x) {
      if (!x?.jaTratado) setErro(`Não foi possível imprimir: ${x?.message ?? x}`);
    } finally { setAndamento(''); }
  };

  useEffect(() => { try { localStorage.setItem(CHAVE, JSON.stringify(lista)); } catch { /* sem armazenamento */ } }, [lista]);

  useEffect(() => {
    const t = busca.trim();
    setErro('');
    if (t.length < 2) { setAchados([]); return undefined; }
    let vivo = true;
    const id = setTimeout(async () => {
      try {
        const r = await api.get('/api/publico/precos/busca', { q: t });
        if (vivo) { setAchados(r.produtos); if (!r.produtos.length) setErro('Nenhum produto encontrado.'); }
      } catch (x) { if (vivo) setErro(x.message); }
    }, 350);
    return () => { vivo = false; clearTimeout(id); };
  }, [busca]);

  // escolher de novo um produto da lista atualiza o preço dele
  const incluir = (p) => setLista((l) => (l.some((x) => x.id === p.id) ? l.map((x) => (x.id === p.id ? p : x)) : [...l, p]));

  const botaoClaro = 'rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm disabled:opacity-40';
  const conectada = imp.estado.status === 'conectada';

  return (
    <div className="mx-auto max-w-xl space-y-4 p-4">
      <img src="/logo.png" alt="MercadoPro" className="h-10 w-auto" />
      <h1 className="text-xl font-semibold">Etiquetas de preço</h1>
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span>{conectada ? `Impressora conectada ${imp.estado.nome}` : imp.estado.status === 'conectando' ? 'Conectando…' : 'Impressora desconectada'}</span>
        {!conectada && imp.temBluetooth && <button className={botaoClaro} onClick={() => imp.conectar('bluetooth').catch(() => {})}>Conectar por Bluetooth</button>}
        {!conectada && imp.temUsb && <button className={botaoClaro} onClick={() => imp.conectar('usb').catch(() => {})}>Conectar por USB</button>}
        <label className="ml-auto">Etiqueta{' '}
          <select className="rounded border border-slate-300 bg-white px-1 py-1" value={altura} onChange={(e) => mudarAltura(Number(e.target.value))}>
            {ALTURAS.map(([nome, px]) => <option key={px} value={px}>50 × {nome.replace(' mm', '')} mm</option>)}
          </select>
        </label>
      </div>
      {!imp.temBluetooth && !imp.temUsb && <p className="rounded bg-amber-50 p-2 text-sm text-amber-900">Use o Chrome ou o Edge para conectar na impressora.</p>}
      <input autoFocus value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Nome ou código de barras do produto"
        className="w-full rounded-lg border border-slate-300 px-3 py-3 text-lg" />
      {(erro || imp.erro) && <p className="rounded bg-amber-50 p-2 text-sm text-amber-900">{erro || imp.erro}</p>}
      {achados.length > 0 && (
        <ul className="divide-y rounded-lg border border-slate-200 bg-white">
          {achados.map((p) => (
            <li key={p.id}>
              <button className="flex w-full justify-between gap-3 px-3 py-2 text-left hover:bg-slate-50" onClick={() => incluir(p)}>
                <span>{p.descricao}</span>
                <span className="whitespace-nowrap font-semibold">{lista.some((x) => x.id === p.id) ? '✓ ' : '+ '}R$ {reais(p.preco)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <button className="rounded-lg bg-marca px-4 py-2 font-semibold text-white disabled:opacity-40" disabled={!lista.length || !!andamento}
          onClick={() => imprimir(lista)}>{andamento || `Imprimir todas (${lista.length})`}</button>
        {lista.length > 0 && <button className={botaoClaro} disabled={!!andamento} onClick={() => setLista([])}>Limpar lista</button>}
      </div>
      <ul className="space-y-3">
        {lista.map((p) => (
          <li key={p.id} className="rounded-lg bg-slate-50 p-3">
            <Previa produto={p} altura={altura} />
            <div className="mt-2 flex justify-between">
              <button className={botaoClaro} disabled={!!andamento} onClick={() => imprimir([p])}>Imprimir esta</button>
              <button className="text-sm text-red-700" onClick={() => setLista((l) => l.filter((x) => x.id !== p.id))}>Tirar</button>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
