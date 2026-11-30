// /validade: etiquetas das entregas de pães (pão, quantidade, código de barras e validade). Página aberta, sem login:
// tudo é calculado aqui no navegador, nenhum dado da loja é lido ou enviado.
import { useEffect, useRef, useState } from 'react';
import JsBarcode from 'jsbarcode';

const PAES = ['Pão caseiro', 'Pão de sal', 'Pão de milho', 'Pão de leite', 'Pão de cacau', 'Pão de cebola', 'Pão de cenoura', 'Pão de orégano', 'Pão delícia', 'Pão pizza', 'Mini esfirra', 'Mini enroladinho', 'Pão de hot dog', 'Pão de hambúrguer'];
const entrada = 'w-full rounded border border-slate-300 px-3 py-2 text-sm';
const hojeISO = () => { const d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 10); };
const somaDias = (iso, dias) => { const d = new Date(`${iso}T12:00:00`); d.setDate(d.getDate() + dias); return d.toISOString().slice(0, 10); };
const br = (iso) => (iso ? iso.split('-').reverse().join('/') : '');
const ddmmaa = (iso) => { const [a, m, d] = iso.split('-'); return d + m + a.slice(2); };

// código de barras (Code 128): item (2) + validade ddmmaa (6) + quantidade (4), só números: dá para ler em qualquer leitor
export const codigoEtiqueta = (indice, validadeISO, quantidade) =>
  `${String(indice % 100).padStart(2, '0')}${ddmmaa(validadeISO)}${String(Math.min(9999, Math.max(0, Number(quantidade) || 0))).padStart(4, '0')}`;

function Barras({ valor }) {
  const ref = useRef(null);
  useEffect(() => {
    if (!ref.current) return;
    try { JsBarcode(ref.current, valor, { format: 'CODE128', width: 2, height: 46, displayValue: true, fontSize: 14, margin: 0 }); } catch { /* valor inválido */ }
  }, [valor]);
  return <svg ref={ref} className="mx-auto max-w-full" />;
}

export default function Validade() {
  const [fab, setFab] = useState(hojeISO());
  const [dias, setDias] = useState('3');
  const [linhas, setLinhas] = useState([{ pao: 'Pão caseiro', qtd: '100', copias: '1' }]);
  const validade = somaDias(fab, Math.max(0, Number(dias) || 0));
  const mudar = (i, campo, v) => setLinhas((ls) => ls.map((l, k) => (k === i ? { ...l, [campo]: v } : l)));
  const etiquetas = linhas.flatMap((l, i) => (l.pao.trim() && Number(l.qtd) > 0 ? Array.from({ length: Math.min(200, Math.max(1, Number(l.copias) || 1)) }, () => ({ ...l, indice: i + 1 })) : []));

  return (
    <div className="mx-auto max-w-3xl p-4">
      <style>{`@media print { .nao-imprimir { display: none !important; } body { background: #fff !important; } .folha { display: block !important; } .etiqueta { break-inside: avoid; page-break-inside: avoid; border: 1px solid #000 !important; } } @page { margin: 6mm; }`}</style>
      <div className="nao-imprimir">
        <img src="/logo.png" alt="MercadoPro" className="mb-4 h-10 w-auto" />
        <h1 className="mb-1 text-lg font-semibold">Etiquetas de validade</h1>
        <p className="mb-4 text-sm text-slate-500">Uma etiqueta por linha (ou mais, em “Etiquetas”) com o pão, a quantidade, o código de barras e a validade.</p>
        <div className="mb-4 grid gap-3 sm:grid-cols-2">
          <label className="block"><span className="text-xs text-slate-500">Data de fabricação</span>
            <input type="date" className={entrada} value={fab} onChange={(e) => setFab(e.target.value || hojeISO())} /></label>
          <label className="block"><span className="text-xs text-slate-500">Validade (dias depois da fabricação)</span>
            <input className={entrada} inputMode="numeric" value={dias} onChange={(e) => setDias(e.target.value.replace(/\D/g, ''))} /></label>
        </div>
        <p className="mb-3 text-sm">Validade: <b>{br(validade)}</b></p>
        <datalist id="paes">{PAES.map((p) => <option key={p} value={p} />)}</datalist>
        {linhas.map((l, i) => (
          <div key={i} className="mb-2 grid grid-cols-[1fr_5rem_5rem_auto] items-end gap-2">
            <label className="block"><span className="text-xs text-slate-500">Pão</span>
              <input list="paes" className={entrada} value={l.pao} onChange={(e) => mudar(i, 'pao', e.target.value)} /></label>
            <label className="block"><span className="text-xs text-slate-500">Quantidade</span>
              <input className={entrada} inputMode="numeric" value={l.qtd} onChange={(e) => mudar(i, 'qtd', e.target.value.replace(/\D/g, ''))} /></label>
            <label className="block"><span className="text-xs text-slate-500">Etiquetas</span>
              <input className={entrada} inputMode="numeric" value={l.copias} onChange={(e) => mudar(i, 'copias', e.target.value.replace(/\D/g, ''))} /></label>
            <button type="button" className="rounded border border-slate-300 px-3 py-2 text-sm" onClick={() => setLinhas((ls) => (ls.length > 1 ? ls.filter((_, k) => k !== i) : ls))}>×</button>
          </div>
        ))}
        <div className="mt-3 flex gap-2">
          <button type="button" className="rounded border border-slate-300 px-3 py-2 text-sm" onClick={() => setLinhas((ls) => [...ls, { pao: '', qtd: '', copias: '1' }])}>+ Adicionar pão</button>
          <button type="button" disabled={!etiquetas.length} className="rounded bg-emerald-600 px-4 py-2 text-sm font-medium text-white disabled:opacity-50" onClick={() => window.print()}>Imprimir {etiquetas.length} etiqueta(s)</button>
        </div>
        <h2 className="mb-2 mt-6 text-sm font-semibold">Prévia</h2>
      </div>
      <div className="folha flex flex-wrap gap-2">
        {etiquetas.map((e, k) => (
          <div key={k} className="etiqueta w-[62mm] rounded border border-slate-400 p-2 text-center" style={{ fontFamily: 'Arial, Helvetica, sans-serif' }}>
            <div className="text-[13px] font-bold uppercase leading-tight">{e.pao}</div>
            <div className="text-[12px]">Quantidade: <b>{e.qtd} un</b></div>
            <Barras valor={codigoEtiqueta(e.indice, validade, e.qtd)} />
            <div className="text-[12px]">Fab.: {br(fab)} · <b>Val.: {br(validade)}</b></div>
          </div>
        ))}
      </div>
    </div>
  );
}
