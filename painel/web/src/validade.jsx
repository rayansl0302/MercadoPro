// /validade: etiquetas das entregas de pães (pão, quantidade, código de barras e validade), na mesma etiquetadora
// térmica da balança. Página aberta, sem login: tudo é calculado no navegador, nenhum dado da loja é lido ou enviado.
import { useEffect, useRef, useState } from 'react';
import { ALTURAS, desenharEtiquetaValidade } from './etiqueta.js';
import { lerAltura, useImpressora } from './balanca.jsx';

const PAES = ['Pão caseiro', 'Pão de sal', 'Pão de milho', 'Pão de leite', 'Pão de cacau', 'Pão de cebola', 'Pão de cenoura', 'Pão de orégano', 'Pão delícia', 'Pão pizza', 'Mini esfirra', 'Mini enroladinho', 'Pão de hot dog', 'Pão de hambúrguer'];
const entrada = 'w-full rounded border border-slate-300 px-3 py-2 text-sm';
const botao = 'rounded bg-marca px-5 py-2 font-medium text-white hover:bg-marca-escuro disabled:opacity-50';
const botaoClaro = 'rounded border border-slate-300 bg-white px-4 py-2 text-sm hover:bg-slate-50 disabled:opacity-50';
const br = (iso) => (iso ? iso.split('-').reverse().join('/') : '');
const ddmmaa = (iso) => { const [a, m, d] = iso.split('-'); return d + m + a.slice(2); };

// código de barras (Code 128): item (2) + validade ddmmaa (6) + quantidade (4), só números: qualquer leitor lê
export const codigoEtiqueta = (indice, validadeISO, quantidade) =>
  `${String(indice % 100).padStart(2, '0')}${ddmmaa(validadeISO)}${String(Math.min(9999, Math.max(0, Number(quantidade) || 0))).padStart(4, '0')}`;

function Previa({ dados, altura }) {
  const ref = useRef(null);
  useEffect(() => { if (ref.current) desenharEtiquetaValidade(dados, altura, ref.current); }, [dados, altura]);
  return <canvas ref={ref} className="max-w-full rounded border border-slate-300" style={{ width: 384, imageRendering: 'pixelated' }} />;
}

export default function Validade() {
  const imp = useImpressora();
  const [altura, setAltura] = useState(lerAltura());
  const [linhas, setLinhas] = useState([{ pao: 'Pão caseiro', qtd: '100', validade: '', copias: '1' }]);
  const [imprimindo, setImprimindo] = useState(false);
  const [msg, setMsg] = useState('');
  const mudar = (i, campo, v) => setLinhas((ls) => ls.map((l, k) => (k === i ? { ...l, [campo]: v } : l)));
  const mudarAltura = (v) => { setAltura(v); try { localStorage.setItem('mp_etiqueta_altura', String(v)); } catch { /* sem armazenamento */ } };

  const prontas = linhas
    .map((l, i) => ({ ...l, indice: i + 1 }))
    .filter((l) => l.pao.trim() && Number(l.qtd) > 0 && l.validade);
  const dadosDe = (l) => ({ nome: l.pao.trim(), quantidade: Number(l.qtd), validade: br(l.validade), codigo: codigoEtiqueta(l.indice, l.validade, l.qtd) });
  const copiasDe = (l) => Math.min(100, Math.max(1, Number(l.copias) || 1));
  const total = prontas.reduce((s, l) => s + copiasDe(l), 0);

  const imprimir = async () => {
    setImprimindo(true); setMsg(''); imp.setErro('');
    try {
      const canvas = document.createElement('canvas');
      let n = 0;
      for (const l of prontas) {
        desenharEtiquetaValidade(dadosDe(l), altura, canvas);
        for (let c = 0; c < copiasDe(l); c++) { await imp.imprimir(canvas); n++; }
      }
      setMsg(`${n} etiqueta(s) enviada(s) para a impressora.`);
    } catch (x) {
      if (!x?.jaTratado) setMsg(`Não foi possível imprimir: ${x?.message ?? x}`);
    } finally { setImprimindo(false); }
  };

  const semSuporte = !imp.temBluetooth && !imp.temUsb;
  return (
    <div className="mx-auto max-w-xl space-y-4 p-4">
      <img src="/logo.png" alt="MercadoPro" className="h-10 w-auto" />
      <section className="rounded-lg border border-slate-200 bg-white p-4">
        <h2 className="mb-2 text-sm font-semibold">Impressora</h2>
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs ${imp.estado.status === 'conectada' ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100 text-slate-600'}`}>
            <span className={`h-2 w-2 rounded-full ${imp.estado.status === 'conectada' ? 'bg-emerald-500' : 'bg-slate-400'}`} />
            {imp.estado.status === 'conectada' ? `Conectada${imp.estado.nome ? ` · ${imp.estado.nome}` : ''}` : imp.estado.status === 'conectando' ? 'Conectando…' : 'Desconectada'}
          </span>
          {imp.estado.status !== 'conectada' && imp.temBluetooth && <button className={botaoClaro} disabled={imp.estado.status === 'conectando'} onClick={() => imp.conectar('bluetooth').catch(() => {})}>Conectar por Bluetooth</button>}
          {imp.estado.status !== 'conectada' && imp.temUsb && <button className={botaoClaro} disabled={imp.estado.status === 'conectando'} onClick={() => imp.conectar('usb').catch(() => {})}>Conectar por USB</button>}
          {imp.estado.status === 'conectada' && <button className={botaoClaro} onClick={imp.desconectar}>Desconectar</button>}
          <label className="ml-auto flex items-center gap-1 text-xs text-slate-600">Etiqueta
            <select className="rounded border border-slate-300 bg-white px-1 py-0.5" value={altura} onChange={(e) => mudarAltura(Number(e.target.value))}>
              {ALTURAS.map(([nome, px]) => <option key={px} value={px}>50 × {nome.replace(' mm', '')} mm</option>)}
            </select>
          </label>
        </div>
        {semSuporte && <p className="mt-2 rounded bg-amber-50 p-2 text-sm text-amber-900">Este navegador não conecta em impressora. Use o Chrome ou o Edge (computador ou Android) em uma página https.</p>}
        {imp.erro && <p className="mt-2 rounded bg-red-50 p-2 text-sm text-red-800">{imp.erro}</p>}
      </section>

      <section className="rounded-lg border border-slate-200 bg-white p-4">
        <h2 className="mb-1 text-sm font-semibold">Etiquetas de validade</h2>
        <p className="mb-3 text-sm text-slate-500">Digite o pão, a quantidade e a validade de cada um (varia de pão para pão).</p>
        <datalist id="paes">{PAES.map((p) => <option key={p} value={p} />)}</datalist>
        {linhas.map((l, i) => (
          <div key={i} className="mb-3 grid grid-cols-2 items-end gap-2 sm:grid-cols-[1fr_5rem_9rem_4.5rem_auto]">
            <label className="col-span-2 block sm:col-span-1"><span className="text-xs text-slate-500">Pão</span>
              <input list="paes" className={entrada} value={l.pao} onChange={(e) => mudar(i, 'pao', e.target.value)} /></label>
            <label className="block"><span className="text-xs text-slate-500">Quantidade</span>
              <input className={entrada} inputMode="numeric" value={l.qtd} onChange={(e) => mudar(i, 'qtd', e.target.value.replace(/\D/g, ''))} /></label>
            <label className="block"><span className="text-xs text-slate-500">Validade</span>
              <input type="date" className={entrada} value={l.validade} onChange={(e) => mudar(i, 'validade', e.target.value)} /></label>
            <label className="block"><span className="text-xs text-slate-500">Etiquetas</span>
              <input className={entrada} inputMode="numeric" value={l.copias} onChange={(e) => mudar(i, 'copias', e.target.value.replace(/\D/g, ''))} /></label>
            <button type="button" className={botaoClaro} onClick={() => setLinhas((ls) => (ls.length > 1 ? ls.filter((_, k) => k !== i) : ls))}>×</button>
          </div>
        ))}
        <div className="flex flex-wrap gap-2">
          <button type="button" className={botaoClaro} onClick={() => setLinhas((ls) => [...ls, { pao: '', qtd: '', validade: ls[ls.length - 1]?.validade ?? '', copias: '1' }])}>+ Adicionar pão</button>
          <button type="button" className={botao} disabled={!prontas.length || imprimindo} onClick={imprimir}>{imprimindo ? 'Imprimindo…' : `Imprimir ${total} etiqueta(s)`}</button>
        </div>
        {prontas.length < linhas.length && <p className="mt-2 text-xs text-amber-700">Linhas sem pão, quantidade ou validade não são impressas.</p>}
        {msg && <p className="mt-2 text-sm">{msg}</p>}
      </section>

      {prontas.length > 0 && (
        <section className="rounded-lg border border-slate-200 bg-white p-4">
          <h2 className="mb-2 text-sm font-semibold">Prévia</h2>
          <div className="space-y-3">{prontas.map((l) => <Previa key={l.indice} dados={dadosDe(l)} altura={altura} />)}</div>
        </section>
      )}
    </div>
  );
}
