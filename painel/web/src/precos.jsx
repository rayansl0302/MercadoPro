// Rota /precos: cartazes de preço para a gôndola. Busca o produto, monta a lista e imprime em papel A4
// (8 cartazes por folha, para recortar). A lista fica guardada no aparelho.
import { useEffect, useState } from 'react';
import { api } from './api.js';

const CHAVE = 'mp_cartazes_preco';
const lerLista = () => {
  try {
    const v = JSON.parse(localStorage.getItem(CHAVE) ?? '[]');
    return Array.isArray(v) ? v.filter((x) => x && x.id && x.descricao) : [];
  } catch { return []; }
};
const reais = (v) => Number(v).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const ESTILO_IMPRESSAO = `
@page { size: A4 portrait; margin: 8mm; }
.cartazes { display: none; }
@media print {
  .so-tela { display: none !important; }
  .cartazes { display: grid; grid-template-columns: 1fr 1fr; }
  .cartaz { height: 69mm; border: 1px dashed #888; display: flex; flex-direction: column; align-items: center;
    justify-content: center; text-align: center; padding: 3mm; overflow: hidden; break-inside: avoid;
    font-family: "Arial Black", Arial, sans-serif; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  .cartaz .nome { color: #c4161c; font-weight: 900; text-transform: uppercase; line-height: 1.1; }
  .cartaz .preco { color: #1a237e; font-weight: 900; font-size: 34pt; margin-top: 3mm; white-space: nowrap; }
  .cartaz .preco small { font-size: 16pt; }
}`;

export function Precos() {
  const [busca, setBusca] = useState('');
  const [achados, setAchados] = useState([]);
  const [lista, setLista] = useState(lerLista);
  const [erro, setErro] = useState('');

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

  return (
    <>
      <style>{ESTILO_IMPRESSAO}</style>
      <div className="so-tela mx-auto max-w-xl space-y-4 p-4">
        <img src="/logo.png" alt="MercadoPro" className="h-10 w-auto" />
        <h1 className="text-xl font-semibold">Preços para a gôndola</h1>
        <input autoFocus value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Nome ou código de barras do produto"
          className="w-full rounded-lg border border-slate-300 px-3 py-3 text-lg" />
        {erro && <p className="rounded bg-amber-50 p-2 text-sm text-amber-900">{erro}</p>}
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
          <button className="rounded-lg bg-marca px-4 py-2 font-semibold text-white disabled:opacity-40" disabled={!lista.length}
            onClick={() => window.print()}>Imprimir {lista.length} cartaz(es)</button>
          {lista.length > 0 && <button className="rounded-lg border border-slate-300 px-4 py-2" onClick={() => setLista([])}>Limpar lista</button>}
        </div>
        <ul className="space-y-1 text-sm">
          {lista.map((p) => (
            <li key={p.id} className="flex justify-between gap-3 rounded bg-slate-50 px-3 py-2">
              <span>{p.descricao} — R$ {reais(p.preco)}</span>
              <button className="text-red-700" onClick={() => setLista((l) => l.filter((x) => x.id !== p.id))}>Tirar</button>
            </li>
          ))}
        </ul>
      </div>
      <div className="cartazes">
        {lista.map((p) => (
          <div key={p.id} className="cartaz">
            <div className="nome" style={{ fontSize: p.descricao.length > 45 ? '15pt' : p.descricao.length > 28 ? '19pt' : '24pt' }}>{p.descricao}</div>
            <div className="preco">R$ {reais(p.preco)} <small>{(p.unidade || 'un').toLowerCase()}</small></div>
          </div>
        ))}
      </div>
    </>
  );
}
