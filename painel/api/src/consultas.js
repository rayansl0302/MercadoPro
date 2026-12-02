import { z } from 'zod';
import { ErroHttp } from './ciclo.js';
import { taxaDaLoja, comTaxa } from './precotaxa.js';
import { candidatosEntrega, interpretarLista, lerLinha, tabelaRevenda } from './orcamento.js';

// Consultas do painel (somente leitura, sobre o espelho). A API é o contrato com a tela: se a loja mudar de
// estrutura, só o espelho e estas consultas se ajustam, a tela não percebe.

const dataIso = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const filtro = z.object({
  de: dataIso.optional(),
  ate: dataIso.optional(),
  empresa: z.coerce.number().int().positive().optional(),
});

const dinheiro = (v) => (v === null || v === undefined ? 0 : Math.round(Number(v) * 100) / 100);
const inteiro = (v) => (v === null || v === undefined ? 0 : Number(v));

async function hoje(pool, fuso) {
  const r = await pool.query("SELECT (now() AT TIME ZONE $1)::date::text AS d", [fuso || 'America/Sao_Paulo']);
  return r.rows[0].d;
}

async function periodo(pool, req, padraoDias = 30) {
  const f = filtro.parse(req.query ?? {});
  const fim = f.ate ?? (await hoje(pool, req.loja.fuso));
  const r = await pool.query("SELECT ($1::date - make_interval(days => $2))::date::text AS d", [fim, padraoDias]);
  return { de: f.de ?? r.rows[0].d, ate: fim, empresa: f.empresa ?? null };
}

// saldo em aberto de dívidas manuais e de vendas a prazo do PDV (mesma conta do programa da loja)
const SQL_ITENS_A_RECEBER = `
  SELECT d.id_cliente, painel.data_segura(d.data_compra) AS data, 'CADERNETA' AS origem, d.id_empresa,
         d.valor_total - COALESCE((SELECT sum(p.valor) FROM espelho.pagamentos_divida p
                                   WHERE p.loja_id = d.loja_id AND p.id_divida = d.id AND NOT COALESCE(p.cancelado, false)), 0) AS saldo
  FROM espelho.dividas d WHERE d.loja_id = $1 AND d.status = 'ABERTA' AND ($2::int IS NULL OR d.id_empresa = $2)
  UNION ALL
  SELECT v.id_cliente, painel.ts_seguro(v.data_hora)::date, 'PDV', v.id_empresa,
         v.valor_final - COALESCE((SELECT sum(e.total) FROM espelho.entradas_vendas e WHERE e.loja_id = v.loja_id AND e.id_venda = v.id), 0)
  FROM espelho.vendas2 v WHERE v.loja_id = $1 AND v.forma_pagamento = 'Prazo' AND ($2::int IS NULL OR v.id_empresa = $2)`;

export function registrarRotasConsulta(app, { pool, config, exigirSessao, lojaUnica }) {
  const comLoja = async (req) => {
    await exigirSessao(req);
    await lojaUnica(req);
  };

  app.get('/api/painel/empresas', async (req) => {
    await comLoja(req);
    const r = await pool.query('SELECT id, apelido, cnpj, razao_social, ativa FROM espelho.empresas WHERE loja_id = $1 ORDER BY id', [req.loja.id]);
    return { empresas: r.rows };
  });

  // ------------------------------------------------------------------ visão geral
  app.get('/api/painel/resumo', async (req) => {
    await comLoja(req);
    const L = req.loja.id;
    const { empresa } = filtro.parse(req.query ?? {});
    const dia = await hoje(pool, req.loja.fuso);
    const emp = 'AND ($2::int IS NULL OR id_empresa = $2)';

    const vendas = async (desde) => {
      const r = await pool.query(
        `SELECT count(*)::int AS qtd, coalesce(sum(valor_final), 0) AS total,
                coalesce(sum(valor_final) FILTER (WHERE forma_pagamento = 'Prazo'), 0) AS a_prazo
         FROM espelho.vendas2 WHERE loja_id = $1 ${emp} AND painel.ts_seguro(data_hora)::date >= $3::date AND painel.ts_seguro(data_hora)::date <= $4::date`,
        [L, empresa ?? null, desde, dia],
      );
      const x = r.rows[0];
      return { qtd: x.qtd, total: dinheiro(x.total), aPrazo: dinheiro(x.a_prazo), ticketMedio: x.qtd ? dinheiro(x.total / x.qtd) : 0 };
    };
    const inicioMes = `${dia.slice(0, 8)}01`;
    const vendasMes = await vendas(inicioMes);

    const recebidoHoje = await pool.query(
      `SELECT
         (SELECT coalesce(sum(valor_final), 0) FROM espelho.vendas2 WHERE loja_id = $1 ${emp} AND forma_pagamento <> 'Prazo' AND painel.ts_seguro(data_hora)::date = $3::date)
       + (SELECT coalesce(sum(e.total), 0) FROM espelho.entradas_vendas e JOIN espelho.vendas2 v ON v.loja_id = e.loja_id AND v.id = e.id_venda
          WHERE e.loja_id = $1 AND ($2::int IS NULL OR v.id_empresa = $2) AND painel.ts_seguro(e.data_hora)::date = $3::date)
       + (SELECT coalesce(sum(p.valor), 0) FROM espelho.pagamentos_divida p JOIN espelho.dividas d ON d.loja_id = p.loja_id AND d.id = p.id_divida
          WHERE p.loja_id = $1 ${'AND ($2::int IS NULL OR d.id_empresa = $2)'} AND NOT COALESCE(p.cancelado, false) AND painel.ts_seguro(p.data_pagamento)::date = $3::date) AS total`,
      [L, empresa ?? null, dia],
    );

    const receber = await pool.query(
      `SELECT coalesce(sum(saldo) FILTER (WHERE saldo > 0.004), 0) AS total, count(DISTINCT id_cliente) FILTER (WHERE saldo > 0.004)::int AS clientes
       FROM (${SQL_ITENS_A_RECEBER}) t`,
      [L, empresa ?? null],
    );

    const pagar = await pool.query(
      `SELECT
         count(*) FILTER (WHERE painel.data_segura(vencimento) < $3::date)::int AS venc_qtd,
         coalesce(sum(valor) FILTER (WHERE painel.data_segura(vencimento) < $3::date), 0) AS venc_valor,
         count(*) FILTER (WHERE painel.data_segura(vencimento) = $3::date)::int AS hoje_qtd,
         coalesce(sum(valor) FILTER (WHERE painel.data_segura(vencimento) = $3::date), 0) AS hoje_valor,
         count(*) FILTER (WHERE painel.data_segura(vencimento) > $3::date AND painel.data_segura(vencimento) <= ($3::date + 7))::int AS sete_qtd,
         coalesce(sum(valor) FILTER (WHERE painel.data_segura(vencimento) > $3::date AND painel.data_segura(vencimento) <= ($3::date + 7)), 0) AS sete_valor,
         count(*)::int AS abertas_qtd, coalesce(sum(valor), 0) AS abertas_valor
       FROM espelho.contas_pagar WHERE loja_id = $1 AND status = 'ABERTA' ${emp}`,
      [L, empresa ?? null, dia],
    );

    const caixas = await pool.query(
      `SELECT c.id, c.terminal, c.aberto_em, o.nome AS operador FROM espelho.caixas c
       LEFT JOIN espelho.operadores o ON o.loja_id = c.loja_id AND o.id = c.id_operador
       WHERE c.loja_id = $1 AND c.status = 'ABERTO' ORDER BY c.id`,
      [L],
    );
    // diferença de caixa = contado − esperado. Sangria/suprimento em Pix ou cartão não mexem no dinheiro da gaveta; os
    // fechamentos antigos descontavam isso do esperado e geravam sobra falsa, então o valor é corrigido aqui (mesma regra do PDV novo).
    const dif = await pool.query(
      `SELECT coalesce(sum(x.dif - x.aj), 0) AS total, count(*)::int AS caixas FROM (
         SELECT (SELECT sum(f.diferenca) FROM espelho.fechamentos_caixa f WHERE f.loja_id = c.loja_id AND f.id_caixa = c.id) AS dif,
                (SELECT coalesce(sum(CASE WHEN m.tipo = 'SANGRIA' THEN m.valor ELSE -m.valor END), 0) FROM espelho.movimentacoes_caixa m
                 WHERE m.loja_id = c.loja_id AND m.id_caixa = c.id AND m.tipo IN ('SANGRIA', 'SUPRIMENTO') AND NOT coalesce(m.estornado, false)
                   AND coalesce(nullif(m.forma_pagamento, ''), 'Dinheiro') <> 'Dinheiro') AS aj
         FROM espelho.caixas c
         WHERE c.loja_id = $1 AND painel.ts_seguro(c.fechado_em)::date >= $2::date
           AND EXISTS (SELECT 1 FROM espelho.fechamentos_caixa f WHERE f.loja_id = c.loja_id AND f.id_caixa = c.id)) x`,
      [L, inicioMes],
    );
    const semEstoque = await pool.query('SELECT count(*)::int AS n FROM espelho.produtos WHERE loja_id = $1 AND coalesce(quantidade, 0) <= 0 AND NOT painel.sem_estoque(codigo_barras, (coalesce(sem_controle_estoque, false) OR coalesce(uso_loja, false)), $2, $3)', [L, config.lancheMin, config.lancheMax]);

    // lucro líquido do mês: o que entrou menos o que custou (mercadoria vendida, taxa da maquininha, uso da loja,
    // despesas fixas) e a diferença de caixa. O custo da mercadoria usa o custo cadastrado hoje no produto.
    const mt = (await pool.query('SELECT margem_percentual, despesa_diaria, diaria_domingo FROM painel.metas WHERE loja_id = $1', [L])).rows[0];
    const margemEst = mt ? Number(mt.margem_percentual) : 30;
    const diaria = mt ? Number(mt.despesa_diaria) : 23.6;
    const diasCorridos = Number(dia.slice(8, 10));
    const diariaDom = mt ? Number(mt.diaria_domingo) : 100;
    let domingos = 0;
    for (let d = 1; d <= diasCorridos; d++) if (new Date(Date.UTC(Number(dia.slice(0, 4)), Number(dia.slice(5, 7)) - 1, d)).getUTCDay() === 0) domingos++;
    const custos = await pool.query(
      `SELECT
         (SELECT coalesce(sum(pv.quantidade * coalesce(nullif(p.preco_fornecedor, 0), pv.preco_vendido * (1 - $5::numeric / 100))), 0) FROM espelho.produtos_vendidos pv
            JOIN espelho.vendas2 v ON v.loja_id = pv.loja_id AND v.id = pv.id_venda
            JOIN espelho.produtos p ON p.loja_id = pv.loja_id AND p.id = pv.id_produto
            WHERE pv.loja_id = $1 ${emp.replace(/id_empresa/g, 'v.id_empresa')} AND painel.ts_seguro(v.data_hora)::date >= $3::date AND painel.ts_seguro(v.data_hora)::date <= $4::date) AS cmv,
         (SELECT count(DISTINCT pv.id_produto)::int FROM espelho.produtos_vendidos pv
            JOIN espelho.vendas2 v ON v.loja_id = pv.loja_id AND v.id = pv.id_venda
            JOIN espelho.produtos p ON p.loja_id = pv.loja_id AND p.id = pv.id_produto
            WHERE pv.loja_id = $1 ${emp.replace(/id_empresa/g, 'v.id_empresa')} AND painel.ts_seguro(v.data_hora)::date >= $3::date AND painel.ts_seguro(v.data_hora)::date <= $4::date
              AND coalesce(p.preco_fornecedor, 0) <= 0) AS sem_custo,
         (SELECT coalesce(sum(valor_final * taxa_maquina / 100.0), 0) FROM espelho.vendas2
            WHERE loja_id = $1 ${emp} AND forma_pagamento IN ('Crédito', 'Débito') AND taxa_maquina IS NOT NULL
              AND painel.ts_seguro(data_hora)::date >= $3::date AND painel.ts_seguro(data_hora)::date <= $4::date) AS taxas,
         (SELECT coalesce(sum(quantidade * coalesce(nullif(custo_unitario, 0), preco_venda * (1 - $5::numeric / 100), 0)), 0) FROM espelho.saidas_uso_proprio
            WHERE loja_id = $1 AND painel.ts_seguro(data_hora)::date >= $3::date AND painel.ts_seguro(data_hora)::date <= $4::date) AS uso,
         (SELECT coalesce(sum(valor), 0) FROM painel.despesas_fixas WHERE loja_id = $1) AS fixas,
         (SELECT coalesce(sum(coalesce(valor_pago, valor)) FILTER (WHERE coalesce(categoria, '') NOT ILIKE 'Fornecedor%'), 0) FROM espelho.contas_pagar
            WHERE loja_id = $1 ${emp} AND status = 'PAGA' AND painel.ts_seguro(pago_em)::date >= $3::date AND painel.ts_seguro(pago_em)::date <= $4::date) AS contas_pagas,
         (SELECT coalesce(sum(coalesce(valor_pago, valor)) FILTER (WHERE coalesce(categoria, '') ILIKE 'Fornecedor%'), 0) FROM espelho.contas_pagar
            WHERE loja_id = $1 ${emp} AND status = 'PAGA' AND painel.ts_seguro(pago_em)::date >= $3::date AND painel.ts_seguro(pago_em)::date <= $4::date) AS pagas_fornecedor,
         (SELECT coalesce(sum(valor), 0) FROM espelho.movimentacoes_caixa
            WHERE loja_id = $1 AND tipo = 'SANGRIA' AND NOT coalesce(estornado, false) AND painel.ts_seguro(data_hora)::date >= $3::date AND painel.ts_seguro(data_hora)::date <= $4::date) AS sangrias`,
      [L, empresa ?? null, inicioMes, dia, margemEst],
    );
    const cu = custos.rows[0];
    const receitaMes = vendasMes.total;
    const lucro = {
      receita: receitaMes,
      custoMercadoria: dinheiro(cu.cmv),
      produtosSemCusto: cu.sem_custo,
      taxasMaquininha: dinheiro(cu.taxas),
      usoDaLoja: dinheiro(cu.uso),
      despesasFixas: dinheiro(cu.fixas),
      contasPagas: dinheiro(cu.contas_pagas),
      sangrias: dinheiro(cu.sangrias),
      pagasFornecedor: dinheiro(cu.pagas_fornecedor),
      despesaDiaria: dinheiro(diaria),
      despesaDiariaDias: diasCorridos,
      despesaDiariaTotal: dinheiro(diaria * diasCorridos),
      diariaDomingo: dinheiro(diariaDom),
      domingos,
      diariaDomingoTotal: dinheiro(diariaDom * domingos),
      margemEstimada: margemEst,
      diferencaCaixa: dinheiro(dif.rows[0].total),
    };
    lucro.lucroBruto = dinheiro(lucro.receita - lucro.custoMercadoria);
    lucro.lucroLiquido = dinheiro(lucro.receita - lucro.custoMercadoria - lucro.taxasMaquininha - lucro.usoDaLoja - lucro.despesasFixas - lucro.contasPagas - lucro.sangrias - lucro.despesaDiariaTotal - lucro.diariaDomingoTotal + lucro.diferencaCaixa);

    const p = pagar.rows[0];
    return {
      hoje: dia,
      vendasHoje: await vendas(dia),
      vendasMes,
      lucroMes: lucro,
      recebidoHoje: dinheiro(recebidoHoje.rows[0].total),
      aReceber: { total: dinheiro(receber.rows[0].total), clientes: receber.rows[0].clientes },
      aPagar: {
        vencidas: { qtd: p.venc_qtd, valor: dinheiro(p.venc_valor) },
        hoje: { qtd: p.hoje_qtd, valor: dinheiro(p.hoje_valor) },
        proximos7Dias: { qtd: p.sete_qtd, valor: dinheiro(p.sete_valor) },
        abertas: { qtd: p.abertas_qtd, valor: dinheiro(p.abertas_valor) },
      },
      caixasAbertos: caixas.rows,
      diferencaCaixaMes: dinheiro(dif.rows[0].total),
      diferencaCaixaMesCaixas: dif.rows[0].caixas,
      produtosSemEstoque: semEstoque.rows[0].n,
    };
  });

  // ------------------------------------------------------------------ vendas
  app.get('/api/painel/vendas', async (req) => {
    await comLoja(req);
    const per = await periodo(pool, req);
    const agrupar = z.enum(['dia', 'mes', 'hora', 'forma', 'operador', 'tipo']).default('dia').parse(req.query?.agrupar);
    if (agrupar === 'tipo') {
      const t = await pool.query(
        `SELECT CASE WHEN painel.eh_lanche(p.codigo_barras, $5, $6) THEN 'Lanches' ELSE 'Mercadorias' END AS chave,
                count(DISTINCT v.id)::int AS qtd, coalesce(sum(pv.quantidade * pv.preco_vendido), 0) AS total
         FROM espelho.produtos_vendidos pv JOIN espelho.vendas2 v ON v.loja_id = pv.loja_id AND v.id = pv.id_venda
         LEFT JOIN espelho.produtos p ON p.loja_id = pv.loja_id AND p.id = pv.id_produto
         WHERE v.loja_id = $1 AND ($4::int IS NULL OR v.id_empresa = $4) AND painel.ts_seguro(v.data_hora)::date BETWEEN $2::date AND $3::date
         GROUP BY 1 ORDER BY 1`,
        [req.loja.id, per.de, per.ate, per.empresa, config.lancheMin, config.lancheMax],
      );
      return { periodo: per, agrupar, serie: t.rows.map((x) => ({ chave: x.chave, qtd: x.qtd, total: dinheiro(x.total), aPrazo: 0 })) };
    }
    const chave = {
      dia: "to_char(painel.ts_seguro(v.data_hora), 'YYYY-MM-DD')",
      mes: "to_char(painel.ts_seguro(v.data_hora), 'YYYY-MM')",
      hora: "lpad(extract(hour FROM painel.ts_seguro(v.data_hora))::int::text, 2, '0')",
      forma: "coalesce(v.forma_pagamento, 'Sem forma')",
      operador: "coalesce(o.nome, CASE WHEN v.id_operador_sessao = 0 THEN 'Gerente (PIN geral)' ELSE 'Sem operador' END)",
    }[agrupar];
    const r = await pool.query(
      `SELECT ${chave} AS chave, count(*)::int AS qtd, coalesce(sum(v.valor_final), 0) AS total,
              coalesce(sum(v.valor_final) FILTER (WHERE v.forma_pagamento = 'Prazo'), 0) AS a_prazo
       FROM espelho.vendas2 v LEFT JOIN espelho.operadores o ON o.loja_id = v.loja_id AND o.id = v.id_operador_sessao
       WHERE v.loja_id = $1 AND ($4::int IS NULL OR v.id_empresa = $4)
         AND painel.ts_seguro(v.data_hora)::date BETWEEN $2::date AND $3::date
       GROUP BY 1 ORDER BY 1`,
      [req.loja.id, per.de, per.ate, per.empresa],
    );
    return { periodo: per, agrupar, serie: r.rows.map((x) => ({ chave: x.chave, qtd: x.qtd, total: dinheiro(x.total), aPrazo: dinheiro(x.a_prazo) })) };
  });

  app.get('/api/painel/vendas/lista', async (req) => {
    await comLoja(req);
    const per = await periodo(pool, req, 7);
    const r = await pool.query(
      `SELECT v.id, v.cliente, v.data_hora, v.forma_pagamento, v.valor_final, v.esta_pago, v.id_empresa,
              coalesce(o.nome, CASE WHEN v.id_operador_sessao = 0 THEN 'Gerente (PIN geral)' ELSE NULL END) AS operador, v.id_caixa
       FROM espelho.vendas2 v LEFT JOIN espelho.operadores o ON o.loja_id = v.loja_id AND o.id = v.id_operador_sessao
       WHERE v.loja_id = $1 AND ($4::int IS NULL OR v.id_empresa = $4) AND painel.ts_seguro(v.data_hora)::date BETWEEN $2::date AND $3::date
       ORDER BY painel.ts_seguro(v.data_hora) DESC, v.id DESC LIMIT 300`,
      [req.loja.id, per.de, per.ate, per.empresa],
    );
    return { periodo: per, vendas: r.rows.map((x) => ({ ...x, valor_final: dinheiro(x.valor_final) })) };
  });

  // detalhe de uma venda: dados, itens vendidos e entradas (parcelas) — só do que está no espelho (venda cancelada não existe mais)
  app.get('/api/painel/vendas/:id', async (req) => {
    await comLoja(req);
    const id = z.coerce.number().int().positive().parse(req.params.id);
    const L = req.loja.id;
    const v = await pool.query(
      `SELECT v.id, v.cliente, v.data_hora, v.forma_pagamento, v.total, v.valor_final, v.desconto, v.taxa, v.valor_recebido, v.troco, v.esta_pago, v.id_empresa, v.id_caixa, v.taxa_maquina, m.nome AS maquina,
              coalesce(o.nome, CASE WHEN v.id_operador_sessao = 0 THEN 'Gerente (PIN geral)' ELSE NULL END) AS operador
       FROM espelho.vendas2 v LEFT JOIN espelho.operadores o ON o.loja_id = v.loja_id AND o.id = v.id_operador_sessao
       LEFT JOIN espelho.maquinas_cartao m ON m.loja_id = v.loja_id AND m.id = v.id_maquina
       WHERE v.loja_id = $1 AND v.id = $2`,
      [L, id],
    );
    if (!v.rowCount) throw new ErroHttp(404, 'Venda não encontrada (talvez tenha sido cancelada).');
    const itens = await pool.query(
      `SELECT pv.id, pv.id_produto, p.descricao, p.codigo_barras, pv.quantidade, pv.preco_vendido,
              (pv.quantidade * pv.preco_vendido) AS total, painel.eh_lanche(p.codigo_barras, $3, $4) AS lanche
       FROM espelho.produtos_vendidos pv LEFT JOIN espelho.produtos p ON p.loja_id = pv.loja_id AND p.id = pv.id_produto
       WHERE pv.loja_id = $1 AND pv.id_venda = $2 ORDER BY pv.id`,
      [L, id, config.lancheMin, config.lancheMax],
    );
    const x = v.rows[0];
    return {
      venda: { ...x, total: dinheiro(x.total), valor_final: dinheiro(x.valor_final), desconto: dinheiro(x.desconto), taxa: dinheiro(x.taxa), valor_recebido: dinheiro(x.valor_recebido), troco: dinheiro(x.troco),
        // cartão: o cliente paga o preço de gôndola; a taxa da maquininha é custo da loja
        taxa_maquina: x.taxa_maquina === null ? null : dinheiro(x.taxa_maquina),
        custo_taxa: x.taxa_maquina === null ? null : dinheiro(Number(x.valor_final) * Number(x.taxa_maquina) / 100) },
      itens: itens.rows.map((i) => ({
        id: i.id, produto: i.descricao ?? 'Produto removido do cadastro', codigoBarras: i.codigo_barras, lanche: Boolean(i.lanche),
        quantidade: inteiro(i.quantidade), precoVendido: dinheiro(i.preco_vendido), total: dinheiro(i.total),
      })),
    };
  });

  // ------------------------------------------------------------------ operadores
  app.get('/api/painel/operadores', async (req) => {
    await comLoja(req);
    const per = await periodo(pool, req);
    const L = req.loja.id;
    const vendas = await pool.query(
      `SELECT v.id_operador_sessao AS id, count(*)::int AS qtd, coalesce(sum(v.valor_final), 0) AS total
       FROM espelho.vendas2 v WHERE v.loja_id = $1 AND ($4::int IS NULL OR v.id_empresa = $4)
         AND painel.ts_seguro(v.data_hora)::date BETWEEN $2::date AND $3::date GROUP BY 1`,
      [L, per.de, per.ate, per.empresa],
    );
    const cancel = await pool.query(
      `SELECT m.id_operador_sessao AS id, count(*)::int AS qtd, coalesce(sum(m.valor), 0) AS total
       FROM espelho.movimentacoes_caixa m WHERE m.loja_id = $1 AND m.tipo = 'CANCELAMENTO'
         AND painel.ts_seguro(m.data_hora)::date BETWEEN $2::date AND $3::date GROUP BY 1`,
      [L, per.de, per.ate],
    );
    const sessoes = await pool.query(
      `SELECT s.id_operador AS id, count(*)::int AS entradas,
              coalesce(sum(extract(epoch FROM (coalesce(painel.ts_seguro(s.saida_em), painel.ts_seguro(s.entrada_em)) - painel.ts_seguro(s.entrada_em)))), 0) AS segundos
       FROM espelho.sessoes_operador s WHERE s.loja_id = $1 AND painel.ts_seguro(s.entrada_em)::date BETWEEN $2::date AND $3::date GROUP BY 1`,
      [L, per.de, per.ate],
    );
    const difs = await pool.query(
      `SELECT c.id_operador AS id, coalesce(sum(f.diferenca), 0) AS total, count(DISTINCT c.id)::int AS caixas
       FROM espelho.caixas c JOIN espelho.fechamentos_caixa f ON f.loja_id = c.loja_id AND f.id_caixa = c.id
       WHERE c.loja_id = $1 AND painel.ts_seguro(c.fechado_em)::date BETWEEN $2::date AND $3::date GROUP BY 1`,
      [L, per.de, per.ate],
    );
    const ops = await pool.query('SELECT id, nome, ativo, gerente FROM espelho.operadores WHERE loja_id = $1', [L]);

    const mapa = new Map();
    const pega = (id) => {
      const k = id === null ? -1 : Number(id);
      if (!mapa.has(k)) mapa.set(k, { id: k, nome: k === 0 ? 'Gerente (PIN geral)' : k === -1 ? 'Sem operador' : `Operador ${k}`, gerente: false, ativo: true, vendas: 0, total: 0, ticketMedio: 0, cancelamentos: 0, valorCancelado: 0, entradas: 0, horasLogado: 0, diferencaCaixas: 0, caixasFechados: 0 });
      return mapa.get(k);
    };
    for (const o of ops.rows) Object.assign(pega(o.id), { nome: o.nome, ativo: o.ativo, gerente: o.gerente });
    for (const x of vendas.rows) Object.assign(pega(x.id), { vendas: x.qtd, total: dinheiro(x.total), ticketMedio: x.qtd ? dinheiro(x.total / x.qtd) : 0 });
    for (const x of cancel.rows) Object.assign(pega(x.id), { cancelamentos: x.qtd, valorCancelado: dinheiro(x.total) });
    for (const x of sessoes.rows) Object.assign(pega(x.id), { entradas: x.entradas, horasLogado: Math.round((Number(x.segundos) / 3600) * 10) / 10 });
    for (const x of difs.rows) Object.assign(pega(x.id), { diferencaCaixas: dinheiro(x.total), caixasFechados: x.caixas });
    const lista = [...mapa.values()].filter((o) => o.vendas || o.cancelamentos || o.entradas || o.caixasFechados || o.ativo).sort((a, b) => b.total - a.total);
    return { periodo: per, operadores: lista };
  });

  // ------------------------------------------------------------------ caixas
  // detalhe de um caixa: esperado x contado em cada forma de pagamento, vendas por forma e todas as movimentações
  app.get('/api/painel/caixa-detalhe', async (req) => {
    await comLoja(req);
    const q = z.object({ id: z.coerce.number().int().positive() }).parse(req.query ?? {});
    const L = req.loja.id;
    const c = await pool.query(
      `SELECT c.id, c.terminal, c.status, c.aberto_em, c.fechado_em, c.troco_inicial, c.observacao_fechamento AS justificativa, o.nome AS operador
       FROM espelho.caixas c LEFT JOIN espelho.operadores o ON o.loja_id = c.loja_id AND o.id = c.id_operador WHERE c.loja_id = $1 AND c.id = $2`, [L, q.id]);
    if (!c.rowCount) throw new ErroHttp(404, 'Caixa não encontrado.');
    const fech = await pool.query('SELECT forma_pagamento AS forma, valor_esperado, valor_informado, diferenca FROM espelho.fechamentos_caixa WHERE loja_id = $1 AND id_caixa = $2 ORDER BY id', [L, q.id]);
    const vend = await pool.query(
      `SELECT coalesce(nullif(forma_pagamento, ''), '—') AS forma, count(*)::int AS n, sum(valor_final) AS total FROM espelho.vendas2 WHERE loja_id = $1 AND id_caixa = $2 GROUP BY 1`, [L, q.id]);
    const mov = await pool.query(
      `SELECT m.id, m.tipo, m.valor, m.forma_pagamento AS forma, m.motivo, m.estornado, painel.ts_seguro(m.data_hora) AS quando, o.nome AS operador
       FROM espelho.movimentacoes_caixa m LEFT JOIN espelho.operadores o ON o.loja_id = m.loja_id AND o.id = m.id_operador
       WHERE m.loja_id = $1 AND m.id_caixa = $2 AND m.tipo IN ('SANGRIA', 'SUPRIMENTO', 'RECOLHIMENTO', 'CANCELAMENTO') ORDER BY painel.ts_seguro(m.data_hora), m.id`, [L, q.id]);
    const porVenda = new Map(vend.rows.map((x) => [x.forma, x]));
    const formas = [...new Set([...fech.rows.map((x) => x.forma), ...vend.rows.map((x) => x.forma)])];
    const porForma = formas.map((f) => {
      const fe = fech.rows.find((x) => x.forma === f);
      const ve = porVenda.get(f);
      // sangria/suprimento em Pix ou cartão não altera o esperado (corrige fechamentos antigos que descontavam)
      const aj = f === 'Dinheiro' ? 0 : mov.rows.filter((m) => !m.estornado && (m.forma || 'Dinheiro') === f && (m.tipo === 'SANGRIA' || m.tipo === 'SUPRIMENTO')).reduce((t, m) => t + (m.tipo === 'SANGRIA' ? 1 : -1) * Number(m.valor), 0);
      return { forma: f, vendas: ve ? ve.n : 0, totalVendido: dinheiro(ve?.total), esperado: fe ? dinheiro(Number(fe.valor_esperado) + aj) : null, contado: fe ? dinheiro(fe.valor_informado) : null, diferenca: fe ? dinheiro(Number(fe.diferenca) - aj) : null, ajuste: dinheiro(aj) };
    });
    return {
      caixa: { ...c.rows[0], troco_inicial: dinheiro(c.rows[0].troco_inicial) },
      porForma,
      movimentos: mov.rows.map((x) => ({ id: x.id, tipo: x.tipo, valor: dinheiro(x.valor), forma: x.forma || 'Dinheiro', motivo: x.motivo ?? '', estornado: !!x.estornado, quando: x.quando, operador: x.operador ?? '' })),
    };
  });

  app.get('/api/painel/caixas', async (req) => {
    await comLoja(req);
    const per = await periodo(pool, req, 14);
    const r = await pool.query(
      `SELECT c.id, c.terminal, c.status, c.aberto_em, c.fechado_em, c.troco_inicial, c.observacao_fechamento AS justificativa, o.nome AS operador,
              (SELECT coalesce(sum(v.valor_final), 0) FROM espelho.vendas2 v WHERE v.loja_id = c.loja_id AND v.id_caixa = c.id AND v.forma_pagamento <> 'Prazo') AS vendas,
              (SELECT count(*)::int FROM espelho.vendas2 v WHERE v.loja_id = c.loja_id AND v.id_caixa = c.id) AS qtd_vendas,
              (SELECT coalesce(sum(m.valor), 0) FROM espelho.movimentacoes_caixa m WHERE m.loja_id = c.loja_id AND m.id_caixa = c.id AND m.tipo = 'SANGRIA') AS sangrias,
              (SELECT coalesce(sum(m.valor), 0) FROM espelho.movimentacoes_caixa m WHERE m.loja_id = c.loja_id AND m.id_caixa = c.id AND m.tipo = 'SUPRIMENTO') AS suprimentos,
              (SELECT coalesce(sum(f.valor_esperado), 0) FROM espelho.fechamentos_caixa f WHERE f.loja_id = c.loja_id AND f.id_caixa = c.id) AS esperado,
              (SELECT coalesce(sum(f.valor_informado), 0) FROM espelho.fechamentos_caixa f WHERE f.loja_id = c.loja_id AND f.id_caixa = c.id) AS contado,
              (SELECT coalesce(sum(f.diferenca), 0) FROM espelho.fechamentos_caixa f WHERE f.loja_id = c.loja_id AND f.id_caixa = c.id) AS diferenca_bruta,
              (SELECT coalesce(sum(CASE WHEN m.tipo = 'SANGRIA' THEN m.valor ELSE -m.valor END), 0) FROM espelho.movimentacoes_caixa m
                 WHERE m.loja_id = c.loja_id AND m.id_caixa = c.id AND m.tipo IN ('SANGRIA', 'SUPRIMENTO') AND NOT coalesce(m.estornado, false)
                   AND coalesce(nullif(m.forma_pagamento, ''), 'Dinheiro') <> 'Dinheiro') AS ajuste_nao_dinheiro,
              round(extract(epoch FROM (coalesce(painel.ts_seguro(c.fechado_em), now() AT TIME ZONE $4) - painel.ts_seguro(c.aberto_em))) / 60)::int AS minutos
       FROM espelho.caixas c LEFT JOIN espelho.operadores o ON o.loja_id = c.loja_id AND o.id = c.id_operador
       WHERE c.loja_id = $1 AND painel.ts_seguro(c.aberto_em)::date BETWEEN $2::date AND $3::date
       ORDER BY painel.ts_seguro(c.aberto_em) DESC, c.id DESC LIMIT 300`,
      [req.loja.id, per.de, per.ate, req.loja.fuso || 'America/Sao_Paulo'],
    );
    const num = (x) => dinheiro(x);
    return {
      periodo: per,
      caixas: r.rows.map((x) => ({ ...x, troco_inicial: num(x.troco_inicial), vendas: num(x.vendas), sangrias: num(x.sangrias), suprimentos: num(x.suprimentos), esperado: num(Number(x.esperado) + Number(x.ajuste_nao_dinheiro)), contado: num(x.contado), diferenca: num(Number(x.diferenca_bruta) - Number(x.ajuste_nao_dinheiro)), diferencaOriginal: num(x.diferenca_bruta), ajusteNaoDinheiro: num(x.ajuste_nao_dinheiro) })),
    };
  });

  // ------------------------------------------------------------------ devedores (fiado)
  app.get('/api/painel/devedores', async (req) => {
    await comLoja(req);
    const { empresa } = filtro.parse(req.query ?? {});
    const dia = await hoje(pool, req.loja.fuso);
    const r = await pool.query(
      `SELECT t.id_cliente, c.nome, c.telefone, c.whatsapp, c.ativo, c.limite_credito,
              sum(t.saldo) AS total, min(t.data) AS mais_antiga, max(t.data) AS ultima_compra,
              sum(t.saldo) FILTER (WHERE $3::date - t.data <= 30) AS ate30,
              sum(t.saldo) FILTER (WHERE $3::date - t.data BETWEEN 31 AND 60) AS de31a60,
              sum(t.saldo) FILTER (WHERE $3::date - t.data BETWEEN 61 AND 90) AS de61a90,
              sum(t.saldo) FILTER (WHERE $3::date - t.data > 90) AS mais90
       FROM (SELECT * FROM (${SQL_ITENS_A_RECEBER}) i WHERE i.saldo > 0.004) t
       LEFT JOIN espelho.clientes c ON c.loja_id = $1 AND c.id = t.id_cliente
       GROUP BY t.id_cliente, c.nome, c.telefone, c.whatsapp, c.ativo, c.limite_credito
       ORDER BY total DESC`,
      [req.loja.id, empresa ?? null, dia],
    );
    const devedores = r.rows.map((x) => ({
      idCliente: x.id_cliente, nome: x.nome ?? 'Cliente removido', telefone: x.whatsapp || x.telefone || null, ativo: x.ativo ?? true,
      total: dinheiro(x.total), maisAntiga: x.mais_antiga, ultimaCompra: x.ultima_compra,
      limite: x.limite_credito === null ? null : dinheiro(x.limite_credito),
      acimaDoLimite: x.limite_credito !== null && Number(x.total) > Number(x.limite_credito) + 0.004,
      idadeDias: x.mais_antiga ? Math.round((new Date(dia) - new Date(x.mais_antiga)) / 86400000) : 0,
      faixas: { ate30: dinheiro(x.ate30), de31a60: dinheiro(x.de31a60), de61a90: dinheiro(x.de61a90), mais90: dinheiro(x.mais90) },
    }));
    const soma = (f) => dinheiro(devedores.reduce((s, d) => s + d.faixas[f], 0));
    return {
      total: dinheiro(devedores.reduce((s, d) => s + d.total, 0)),
      faixas: { ate30: soma('ate30'), de31a60: soma('de31a60'), de61a90: soma('de61a90'), mais90: soma('mais90') },
      devedores,
    };
  });

  // ------------------------------------------------------------------ contas a pagar
  app.get('/api/painel/contas-pagar', async (req) => {
    await comLoja(req);
    const q = z.object({
      status: z.enum(['ABERTA', 'PAGA', 'CANCELADA', 'VENCIDA', 'TODAS']).default('ABERTA'),
      empresa: z.coerce.number().int().positive().optional(),
      de: dataIso.optional(),
      ate: dataIso.optional(),
      categoria: z.string().trim().max(80).optional(),   // '__sem__' = sem categoria
      busca: z.string().trim().max(80).optional(),       // descrição, fornecedor ou documento
    }).parse(req.query ?? {});
    const dia = await hoje(pool, req.loja.fuso);
    const categoria = q.categoria || null;
    const busca = q.busca ? q.busca.toLowerCase() : null;
    const r = await pool.query(
      `SELECT id, id_empresa, descricao, fornecedor, categoria, documento, valor, vencimento, status, valor_pago,
              forma_pagamento, pago_em, parcela, total_parcelas, observacao, motivo_cancelamento
       FROM espelho.contas_pagar
       WHERE loja_id = $1 AND ($2::int IS NULL OR id_empresa = $2)
         AND ($3 = 'TODAS' OR ($3 = 'VENCIDA' AND status = 'ABERTA' AND painel.data_segura(vencimento) < $6::date) OR ($3 <> 'VENCIDA' AND status = $3))
         AND ($4::date IS NULL OR painel.data_segura(vencimento) >= $4::date) AND ($5::date IS NULL OR painel.data_segura(vencimento) <= $5::date)
         AND ($7::text IS NULL OR ($7 = '__sem__' AND coalesce(categoria, '') = '') OR categoria = $7)
         AND ($8::text IS NULL OR position($8 in lower(coalesce(descricao, '') || ' ' || coalesce(fornecedor, '') || ' ' || coalesce(documento, ''))) > 0)
       ORDER BY painel.data_segura(vencimento), id LIMIT 500`,
      [req.loja.id, q.empresa ?? null, q.status, q.de ?? null, q.ate ?? null, dia, categoria, busca],
    );
    const totalFiltrado = r.rows.reduce((s, x) => s + Number(x.valor), 0);
    const categorias = await pool.query(
      `SELECT DISTINCT coalesce(nullif(categoria, ''), '__sem__') AS categoria FROM espelho.contas_pagar
       WHERE loja_id = $1 AND ($2::int IS NULL OR id_empresa = $2) ORDER BY 1`,
      [req.loja.id, q.empresa ?? null],
    );
    const porCategoria = await pool.query(
      `SELECT coalesce(nullif(categoria, ''), 'Sem categoria') AS categoria, count(*)::int AS qtd, coalesce(sum(valor), 0) AS total
       FROM espelho.contas_pagar WHERE loja_id = $1 AND status = 'ABERTA' AND ($2::int IS NULL OR id_empresa = $2)
         AND ($3::date IS NULL OR painel.data_segura(vencimento) >= $3::date) AND ($4::date IS NULL OR painel.data_segura(vencimento) <= $4::date)
         AND ($5::text IS NULL OR position($5 in lower(coalesce(descricao, '') || ' ' || coalesce(fornecedor, '') || ' ' || coalesce(documento, ''))) > 0)
       GROUP BY 1 ORDER BY 3 DESC`,
      [req.loja.id, q.empresa ?? null, q.de ?? null, q.ate ?? null, busca],
    );
    return {
      hoje: dia,
      totalFiltrado: dinheiro(totalFiltrado),
      categorias: categorias.rows.map((x) => x.categoria),
      contas: r.rows.map((x) => ({ ...x, valor: dinheiro(x.valor), valor_pago: x.valor_pago === null ? null : dinheiro(x.valor_pago) })),
      porCategoria: porCategoria.rows.map((x) => ({ categoria: x.categoria, qtd: x.qtd, total: dinheiro(x.total) })),
    };
  });

  // ------------------------------------------------------------------ fluxo (a pagar por dia x a receber)
  app.get('/api/painel/fluxo', async (req) => {
    await comLoja(req);
    const { empresa } = filtro.parse(req.query ?? {});
    const dias = z.coerce.number().int().min(7).max(120).default(30).parse(req.query?.dias);
    const dia = await hoje(pool, req.loja.fuso);
    const pagar = await pool.query(
      `SELECT painel.data_segura(vencimento)::text AS dia, coalesce(sum(valor), 0) AS total, count(*)::int AS qtd
       FROM espelho.contas_pagar WHERE loja_id = $1 AND status = 'ABERTA' AND ($2::int IS NULL OR id_empresa = $2)
         AND painel.data_segura(vencimento) <= ($3::date + $4::int) GROUP BY 1 ORDER BY 1`,
      [req.loja.id, empresa ?? null, dia, dias],
    );
    const receber = await pool.query(`SELECT coalesce(sum(saldo) FILTER (WHERE saldo > 0.004), 0) AS total FROM (${SQL_ITENS_A_RECEBER}) t`, [req.loja.id, empresa ?? null]);
    const recebidoMedio = await pool.query(
      `SELECT coalesce(sum(valor_final), 0) / 30.0 AS media FROM espelho.vendas2
       WHERE loja_id = $1 AND ($2::int IS NULL OR id_empresa = $2) AND forma_pagamento <> 'Prazo'
         AND painel.ts_seguro(data_hora)::date > ($3::date - 30) AND painel.ts_seguro(data_hora)::date <= $3::date`,
      [req.loja.id, empresa ?? null, dia],
    );
    const porDia = pagar.rows.map((x) => ({ dia: x.dia, total: dinheiro(x.total), qtd: x.qtd }));
    return {
      hoje: dia,
      dias,
      aPagarPorDia: porDia,
      aPagarNoPeriodo: dinheiro(porDia.reduce((s, x) => s + x.total, 0)),
      aReceberTotal: dinheiro(receber.rows[0].total),
      vendaMediaDiaria: dinheiro(recebidoMedio.rows[0].media),
    };
  });

  // ranking de mais vendidos em qualquer período (dias=0: desde sempre), por quantidade ou por valor
  app.get('/api/painel/mais-vendidos', async (req) => {
    await comLoja(req);
    const q = z.object({ dias: z.coerce.number().int().min(0).max(3650).default(0), limite: z.coerce.number().int().min(1).max(100).default(30), ordem: z.enum(['qtd', 'valor']).default('qtd') }).parse(req.query ?? {});
    const dia = await hoje(pool, req.loja.fuso);
    const r = await pool.query(
      `SELECT p.id, p.descricao, sum(pv.quantidade) AS qtd, sum(pv.quantidade * pv.preco_vendido) AS total, min(painel.ts_seguro(v.data_hora)) AS desde
       FROM espelho.produtos_vendidos pv JOIN espelho.vendas2 v ON v.loja_id = pv.loja_id AND v.id = pv.id_venda
       JOIN espelho.produtos p ON p.loja_id = pv.loja_id AND p.id = pv.id_produto
       WHERE pv.loja_id = $1 AND ($2::int = 0 OR painel.ts_seguro(v.data_hora)::date > ($3::date - $2::int))
       GROUP BY p.id, p.descricao ORDER BY CASE WHEN $4 = 'qtd' THEN sum(pv.quantidade) ELSE sum(pv.quantidade * pv.preco_vendido) END DESC, p.descricao LIMIT $5`,
      [req.loja.id, q.dias, dia, q.ordem, q.limite],
    );
    return { dias: q.dias, ordem: q.ordem, itens: r.rows.map((x) => ({ id: x.id, descricao: x.descricao, quantidade: Math.round(Number(x.qtd) * 1000) / 1000, total: dinheiro(x.total), primeiraVenda: x.desde })) };
  });

  // ------------------------------------------------------------------ estoque
  app.get('/api/painel/estoque', async (req) => {
    await comLoja(req);
    const limite = z.coerce.number().min(0).max(100000).default(5).parse(req.query?.limite);
    const dia = await hoje(pool, req.loja.fuso);
    const L = req.loja.id;
    const baixo = await pool.query(
      `SELECT id, descricao, quantidade, un_comercial, preco, preco_fornecedor FROM espelho.produtos
       WHERE loja_id = $1 AND coalesce(quantidade, 0) <= $2 AND NOT painel.sem_estoque(codigo_barras, (coalesce(sem_controle_estoque, false) OR coalesce(uso_loja, false)), $3, $4)
       ORDER BY quantidade NULLS FIRST, descricao LIMIT 500`,
      [L, limite, config.lancheMin, config.lancheMax],
    );
    const parados = await pool.query(
      `SELECT p.id, p.descricao, p.quantidade, p.preco FROM espelho.produtos p
       WHERE p.loja_id = $1 AND p.quantidade > 0 AND NOT painel.sem_estoque(p.codigo_barras, (coalesce(p.sem_controle_estoque, false) OR coalesce(p.uso_loja, false)), $3, $4) AND NOT EXISTS (
         SELECT 1 FROM espelho.produtos_vendidos pv JOIN espelho.vendas2 v ON v.loja_id = pv.loja_id AND v.id = pv.id_venda
         WHERE pv.loja_id = p.loja_id AND pv.id_produto = p.id AND painel.ts_seguro(v.data_hora)::date > ($2::date - 60))
       ORDER BY p.quantidade * p.preco DESC NULLS LAST LIMIT 50`,
      [L, dia, config.lancheMin, config.lancheMax],
    );
    const maisVendidos = await pool.query(
      `SELECT p.id, p.descricao, sum(pv.quantidade) AS qtd, sum(pv.quantidade * pv.preco_vendido) AS total
       FROM espelho.produtos_vendidos pv JOIN espelho.vendas2 v ON v.loja_id = pv.loja_id AND v.id = pv.id_venda
       JOIN espelho.produtos p ON p.loja_id = pv.loja_id AND p.id = pv.id_produto
       WHERE pv.loja_id = $1 AND painel.ts_seguro(v.data_hora)::date > ($2::date - 30) AND NOT painel.sem_estoque(p.codigo_barras, (coalesce(p.sem_controle_estoque, false) OR coalesce(p.uso_loja, false)), $3, $4)
       GROUP BY p.id, p.descricao ORDER BY total DESC LIMIT 20`,
      [L, dia, config.lancheMin, config.lancheMax],
    );
    // lanches: vendidos nos últimos 30 dias, separados da mercadoria
    const lanches = await pool.query(
      `SELECT p.id, p.descricao, p.codigo_barras, sum(pv.quantidade) AS qtd, sum(pv.quantidade * pv.preco_vendido) AS total
       FROM espelho.produtos_vendidos pv JOIN espelho.vendas2 v ON v.loja_id = pv.loja_id AND v.id = pv.id_venda
       JOIN espelho.produtos p ON p.loja_id = pv.loja_id AND p.id = pv.id_produto
       WHERE pv.loja_id = $1 AND painel.ts_seguro(v.data_hora)::date > ($2::date - 30) AND painel.eh_lanche(p.codigo_barras, $3, $4)
       GROUP BY p.id, p.descricao, p.codigo_barras ORDER BY total DESC LIMIT 30`,
      [L, dia, config.lancheMin, config.lancheMax],
    );
    // produtos marcados "sem controle de estoque" na loja (ovos, a granel...), fora os lanches (que têm seção própria)
    const semControle = await pool.query(
      `SELECT p.id, p.descricao, p.codigo_barras,
              coalesce(sum(pv.quantidade) FILTER (WHERE v.id IS NOT NULL AND painel.ts_seguro(v.data_hora)::date > ($2::date - 30)), 0) AS qtd,
              coalesce(sum(pv.quantidade * pv.preco_vendido) FILTER (WHERE v.id IS NOT NULL AND painel.ts_seguro(v.data_hora)::date > ($2::date - 30)), 0) AS total
       FROM espelho.produtos p
       LEFT JOIN espelho.produtos_vendidos pv ON pv.loja_id = p.loja_id AND pv.id_produto = p.id
       LEFT JOIN espelho.vendas2 v ON v.loja_id = pv.loja_id AND v.id = pv.id_venda
       WHERE p.loja_id = $1 AND coalesce(p.sem_controle_estoque, false) AND NOT coalesce(p.uso_loja, false) AND NOT painel.eh_lanche(p.codigo_barras, $3, $4)
       GROUP BY p.id, p.descricao, p.codigo_barras ORDER BY total DESC, p.descricao LIMIT 100`,
      [L, dia, config.lancheMin, config.lancheMax],
    );
    // produtos de uso da loja (limpeza, sacolas...): fora dos números de estoque, com o que sobrou em estoque
    const usoLoja = await pool.query(
      `SELECT p.id, p.descricao, p.codigo_barras, p.quantidade, p.preco, p.preco_fornecedor
       FROM espelho.produtos p
       WHERE p.loja_id = $1 AND coalesce(p.uso_loja, false) AND NOT painel.eh_lanche(p.codigo_barras, $2, $3)
       ORDER BY p.descricao LIMIT 200`,
      [L, config.lancheMin, config.lancheMax],
    );
    // saídas de estoque para uso próprio (consumo, limpeza, quebra...) nos últimos 30 dias, a custo do momento da saída
    const usoProprioMotivos = await pool.query(
      `SELECT motivo, count(*)::int AS saidas, coalesce(sum(quantidade * coalesce(custo_unitario, 0)), 0) AS custo
       FROM espelho.saidas_uso_proprio
       WHERE loja_id = $1 AND painel.ts_seguro(data_hora)::date > ($2::date - 30)
       GROUP BY motivo ORDER BY custo DESC, motivo`,
      [L, dia],
    );
    const usoProprioItens = await pool.query(
      `SELECT id, data_hora, descricao_produto, quantidade, motivo, observacao, nome_operador, quantidade * coalesce(custo_unitario, 0) AS custo
       FROM espelho.saidas_uso_proprio
       WHERE loja_id = $1 AND painel.ts_seguro(data_hora)::date > ($2::date - 30)
       ORDER BY painel.ts_seguro(data_hora) DESC, id DESC LIMIT 100`,
      [L, dia],
    );
    const qtdLanches = await pool.query('SELECT count(*)::int AS n FROM espelho.produtos WHERE loja_id = $1 AND painel.eh_lanche(codigo_barras, $2, $3)', [L, config.lancheMin, config.lancheMax]);
    const valores = await pool.query(
      `SELECT coalesce(sum(quantidade * preco) FILTER (WHERE quantidade > 0), 0) AS a_preco_de_venda,
              coalesce(sum(quantidade * preco_fornecedor) FILTER (WHERE quantidade > 0 AND preco_fornecedor > 0), 0) AS a_custo,
              count(*)::int AS produtos FROM espelho.produtos WHERE loja_id = $1 AND NOT painel.sem_estoque(codigo_barras, (coalesce(sem_controle_estoque, false) OR coalesce(uso_loja, false)), $2, $3)`,
      [L, config.lancheMin, config.lancheMax],
    );
    // os produtos que mais pesam no valor de estoque (ajuda a achar quantidade ou preço digitado errado)
    const maiores = await pool.query(
      `SELECT id, descricao, quantidade, preco, preco_fornecedor, quantidade * preco AS valor FROM espelho.produtos
       WHERE loja_id = $1 AND quantidade > 0 AND NOT painel.sem_estoque(codigo_barras, (coalesce(sem_controle_estoque, false) OR coalesce(uso_loja, false)), $2, $3)
       ORDER BY quantidade * preco DESC NULLS LAST LIMIT 15`,
      [L, config.lancheMin, config.lancheMax],
    );
    const v = valores.rows[0];
    return {
      limite,
      maioresValores: maiores.rows.map((x) => ({ id: x.id, descricao: x.descricao, quantidade: inteiro(x.quantidade), preco: dinheiro(x.preco), custo: x.preco_fornecedor === null ? null : dinheiro(x.preco_fornecedor), valor: dinheiro(x.valor) })),
      resumo: { produtos: v.produtos, valorAPrecoDeVenda: dinheiro(v.a_preco_de_venda), valorACusto: dinheiro(v.a_custo) },
      baixoEstoque: baixo.rows.map((x) => ({ ...x, quantidade: inteiro(x.quantidade), preco: dinheiro(x.preco), preco_fornecedor: x.preco_fornecedor === null ? null : dinheiro(x.preco_fornecedor) })),
      parados60Dias: parados.rows.map((x) => ({ ...x, quantidade: inteiro(x.quantidade), preco: dinheiro(x.preco) })),
      maisVendidos30Dias: maisVendidos.rows.map((x) => ({ id: x.id, descricao: x.descricao, quantidade: inteiro(x.qtd), total: dinheiro(x.total) })),
      usoLoja: {
        produtos: usoLoja.rowCount,
        itens: usoLoja.rows.map((x) => ({ id: x.id, descricao: x.descricao, codigoBarras: x.codigo_barras, quantidade: inteiro(x.quantidade), preco: dinheiro(x.preco), custo: x.preco_fornecedor === null ? null : dinheiro(x.preco_fornecedor) })),
      },
      usoProprio: {
        saidas30Dias: usoProprioMotivos.rows.reduce((s, x) => s + x.saidas, 0),
        custo30Dias: dinheiro(usoProprioMotivos.rows.reduce((s, x) => s + Number(x.custo), 0)),
        porMotivo: usoProprioMotivos.rows.map((x) => ({ motivo: x.motivo, saidas: x.saidas, custo: dinheiro(x.custo) })),
        itens: usoProprioItens.rows.map((x) => ({ id: x.id, dataHora: x.data_hora, descricao: x.descricao_produto, quantidade: inteiro(x.quantidade), motivo: x.motivo, observacao: x.observacao, operador: x.nome_operador, custo: dinheiro(x.custo) })),
      },
      semControle: {
        produtos: semControle.rowCount,
        itens: semControle.rows.map((x) => ({ id: x.id, descricao: x.descricao, codigoBarras: x.codigo_barras, quantidade30Dias: inteiro(x.qtd), total30Dias: dinheiro(x.total) })),
      },
      // lanches ficam de fora de todos os números de estoque acima (a quantidade deles é fixa, não é estoque real)
      lanches: {
        faixa: { de: config.lancheMin, ate: config.lancheMax },
        produtos: qtdLanches.rows[0].n,
        faturamento30Dias: dinheiro(lanches.rows.reduce((s, x) => s + Number(x.total), 0)),
        maisVendidos30Dias: lanches.rows.map((x) => ({ id: x.id, descricao: x.descricao, codigoBarras: x.codigo_barras, quantidade: inteiro(x.qtd), total: dinheiro(x.total) })),
      },
    };
  });

  // todos os produtos com quantidade, preço e valor em estoque (a tela filtra e ordena do lado do navegador)
  app.get('/api/painel/estoque-lista', async (req) => {
    await comLoja(req);
    const r = await pool.query(
      `SELECT id, descricao, codigo_barras, un_comercial, quantidade, preco, preco_fornecedor,
              coalesce(sem_controle_estoque, false) AS sem_controle, coalesce(uso_loja, false) AS uso_loja,
              painel.eh_lanche(codigo_barras, $2, $3) AS lanche
       FROM espelho.produtos WHERE loja_id = $1 ORDER BY descricao LIMIT 5000`,
      [req.loja.id, config.lancheMin, config.lancheMax],
    );
    const taxa = await taxaDaLoja(pool, req.loja.id);
    return {
      taxaMaquina: taxa,
      produtos: r.rows.map((x) => {
        const quantidade = inteiro(x.quantidade);
        const preco = dinheiro(x.preco);
        return {
          id: x.id, descricao: x.descricao, codigoBarras: x.codigo_barras, unidade: x.un_comercial, quantidade, preco, precoVenda: comTaxa(preco, taxa),
          custo: x.preco_fornecedor === null ? 0 : dinheiro(x.preco_fornecedor), // 0 = sem custo cadastrado
          // só quantidade positiva vale dinheiro em estoque (igual ao total da tela)
          valor: quantidade > 0 ? Math.round(quantidade * preco * 100) / 100 : 0,
          margemPercentual: x.preco_fornecedor && Number(x.preco_fornecedor) > 0 ? Math.round(((preco - Number(x.preco_fornecedor)) / Number(x.preco_fornecedor)) * 1000) / 10 : null,
          situacao: x.lanche ? 'Lanche' : x.sem_controle ? 'Sem controle de estoque' : x.uso_loja ? 'Uso da loja' : 'Estoque controlado',
        };
      }),
    };
  });

  // rastreabilidade das saídas de um produto: quanto saiu por venda (e em qual forma de pagamento) e por uso da loja
  // (por motivo), mais os últimos movimentos. dias=0 considera todo o histórico enviado pela loja.
  app.get('/api/painel/produto-saidas', async (req) => {
    await comLoja(req);
    const q = z.object({ id: z.coerce.number().int().positive(), dias: z.coerce.number().int().min(0).max(3650).default(90) }).parse(req.query ?? {});
    const L = req.loja.id;
    const dia = await hoje(pool, req.loja.fuso);
    const p = await pool.query('SELECT id, descricao, codigo_barras, un_comercial, quantidade FROM espelho.produtos WHERE loja_id = $1 AND id = $2', [L, q.id]);
    if (!p.rowCount) throw new ErroHttp(404, 'Produto não encontrado.');
    const qtd3 = (v) => Math.round(Number(v ?? 0) * 1000) / 1000;
    const vendas = await pool.query(
      `SELECT coalesce(nullif(v.forma_pagamento, ''), '—') AS forma, sum(pv.quantidade) AS qtd,
              sum(pv.quantidade * pv.preco_vendido) AS total, count(DISTINCT v.id)::int AS n
       FROM espelho.produtos_vendidos pv JOIN espelho.vendas2 v ON v.loja_id = pv.loja_id AND v.id = pv.id_venda
       WHERE pv.loja_id = $1 AND pv.id_produto = $2 AND ($3::int = 0 OR painel.ts_seguro(v.data_hora)::date > ($4::date - $3::int))
       GROUP BY 1 ORDER BY 3 DESC`,
      [L, q.id, q.dias, dia],
    );
    const uso = await pool.query(
      `SELECT coalesce(nullif(motivo, ''), '—') AS motivo, sum(quantidade) AS qtd, sum(quantidade * coalesce(custo_unitario, 0)) AS custo, count(*)::int AS n
       FROM espelho.saidas_uso_proprio
       WHERE loja_id = $1 AND id_produto = $2 AND ($3::int = 0 OR painel.ts_seguro(data_hora)::date > ($4::date - $3::int))
       GROUP BY 1 ORDER BY 3 DESC`,
      [L, q.id, q.dias, dia],
    );
    const recentes = await pool.query(
      `SELECT * FROM (
         SELECT painel.ts_seguro(v.data_hora) AS quando, 'Venda' AS tipo, 'Venda #' || v.id || ' · ' || coalesce(nullif(v.forma_pagamento, ''), '—') AS detalhe,
                pv.quantidade AS qtd, pv.quantidade * pv.preco_vendido AS valor, '' AS operador
         FROM espelho.produtos_vendidos pv JOIN espelho.vendas2 v ON v.loja_id = pv.loja_id AND v.id = pv.id_venda
         WHERE pv.loja_id = $1 AND pv.id_produto = $2
         UNION ALL
         SELECT painel.ts_seguro(data_hora), 'Uso da loja', coalesce(nullif(motivo, ''), '—') || CASE WHEN coalesce(observacao, '') <> '' THEN ' · ' || observacao ELSE '' END,
                quantidade, quantidade * coalesce(custo_unitario, 0), coalesce(nome_operador, '')
         FROM espelho.saidas_uso_proprio WHERE loja_id = $1 AND id_produto = $2
       ) m ORDER BY quando DESC NULLS LAST LIMIT 40`,
      [L, q.id],
    );
    const porForma = vendas.rows.map((x) => ({ forma: x.forma, quantidade: qtd3(x.qtd), total: dinheiro(x.total), vendas: x.n }));
    const porMotivo = uso.rows.map((x) => ({ motivo: x.motivo, quantidade: qtd3(x.qtd), custo: dinheiro(x.custo), registros: x.n }));
    const qVendas = qtd3(porForma.reduce((s, x) => s + x.quantidade, 0));
    const qUso = qtd3(porMotivo.reduce((s, x) => s + x.quantidade, 0));
    return {
      produto: { id: p.rows[0].id, descricao: p.rows[0].descricao, codigoBarras: p.rows[0].codigo_barras, unidade: p.rows[0].un_comercial, quantidade: qtd3(p.rows[0].quantidade) },
      dias: q.dias,
      vendas: { quantidade: qVendas, total: dinheiro(porForma.reduce((s, x) => s + x.total, 0)), porForma },
      usoProprio: { quantidade: qUso, custo: dinheiro(porMotivo.reduce((s, x) => s + x.custo, 0)), porMotivo },
      saidaTotal: qtd3(qVendas + qUso),
      movimentos: recentes.rows.map((x) => ({ quando: x.quando, tipo: x.tipo, detalhe: x.detalhe, quantidade: qtd3(x.qtd), valor: dinheiro(x.valor), operador: x.operador })),
    };
  });

  // busca por nome (qualquer parte, sem acento/caixa) ou código de barras; com ?id= devolve os detalhes do produto
  app.get('/api/painel/produtos', async (req) => {
    await comLoja(req);
    const q = z.object({ q: z.string().trim().max(100).optional(), id: z.coerce.number().int().positive().optional() }).parse(req.query ?? {});
    const L = req.loja.id;
    const dia = await hoje(pool, req.loja.fuso);
    if (q.id) {
      const p = await pool.query('SELECT * FROM espelho.produtos WHERE loja_id = $1 AND id = $2', [L, q.id]);
      if (!p.rowCount) throw new ErroHttp(404, 'Produto não encontrado.');
      const x = p.rows[0];
      const v = await pool.query(
        `SELECT coalesce(sum(pv.quantidade) FILTER (WHERE painel.ts_seguro(v.data_hora)::date > ($3::date - 30)), 0) AS qtd30,
                coalesce(sum(pv.quantidade) FILTER (WHERE painel.ts_seguro(v.data_hora)::date > ($3::date - 90)), 0) AS qtd90,
                coalesce(sum(pv.quantidade * pv.preco_vendido) FILTER (WHERE painel.ts_seguro(v.data_hora)::date > ($3::date - 30)), 0) AS total30,
                max(painel.ts_seguro(v.data_hora))::text AS ultima_venda
         FROM espelho.produtos_vendidos pv JOIN espelho.vendas2 v ON v.loja_id = pv.loja_id AND v.id = pv.id_venda
         WHERE pv.loja_id = $1 AND pv.id_produto = $2`,
        [L, q.id, dia],
      );
      const preco = dinheiro(x.preco);
      const precoVenda = comTaxa(preco, await taxaDaLoja(pool, L));
      const custo = x.preco_fornecedor === null ? null : dinheiro(x.preco_fornecedor);
      return {
        produto: {
          id: x.id, descricao: x.descricao, codigoBarras: x.codigo_barras, lanche: (await pool.query('SELECT painel.eh_lanche($1, $2, $3) AS e', [x.codigo_barras, config.lancheMin, config.lancheMax])).rows[0].e,
          semControleEstoque: Boolean(x.sem_controle_estoque), usoLoja: Boolean(x.uso_loja), unidade: x.un_comercial, local: x.local, fiscal: x.nf,
          quantidade: inteiro(x.quantidade), preco, precoVenda, custo, margemPercentual: custo && custo > 0 ? Math.round(((preco - custo) / custo) * 1000) / 10 : null,
          valorEmEstoque: dinheiro(inteiro(x.quantidade) * preco), adicionadoEm: x.adicionado_em, atualizadoEm: x.atualizado_em,
        },
        vendas: { qtd30: inteiro(v.rows[0].qtd30), qtd90: inteiro(v.rows[0].qtd90), total30: dinheiro(v.rows[0].total30), ultimaVenda: v.rows[0].ultima_venda },
      };
    }
    const termo = q.q ?? '';
    if (termo.length < 2) return { produtos: [] };
    const r = await pool.query(
      `SELECT id, descricao, codigo_barras, quantidade, preco, un_comercial FROM espelho.produtos
       WHERE loja_id = $1 AND (codigo_barras = $2 OR painel.sem_acento(descricao) ILIKE '%' || painel.sem_acento($2) || '%' OR codigo_barras ILIKE $2 || '%')
       ORDER BY (codigo_barras = $2) DESC, descricao LIMIT 30`,
      [L, termo],
    );
    const taxa = await taxaDaLoja(pool, L);
    return { produtos: r.rows.map((x) => ({ ...x, quantidade: inteiro(x.quantidade), preco: dinheiro(x.preco), precoVenda: comTaxa(x.preco, taxa) })) };
  });

  // ------------------------------------------------------------------ orçamento de entrega
  app.post('/api/painel/orcamento/interpretar', async (req) => {
    await comLoja(req);
    const q = z.object({ texto: z.string().max(8000) }).parse(req.body ?? {});
    return interpretarLista(q.texto);
  });
  app.get('/api/painel/revenda/tabela', async (req) => {
    await comLoja(req);
    const L = req.loja.id;
    // além da tabela de entrega, os produtos feitos na casa (sem controle de estoque) que NÃO são lanche de chapa: rocambole, bolo etc.,
    // com o preço de gôndola. Os lanches de chapa (faixa de código de lanche) não entram: não dá para revender.
    const r = await pool.query(
      `SELECT descricao, preco, un_comercial FROM espelho.produtos
       WHERE loja_id = $1 AND coalesce(sem_controle_estoque, false) AND NOT painel.eh_lanche(codigo_barras, $2, $3) AND NOT coalesce(uso_loja, false)
         AND coalesce(preco, 0) > 0 AND descricao IS NOT NULL
       ORDER BY descricao LIMIT 300`,
      [L, config.lancheMin, config.lancheMax],
    );
    const taxa = await taxaDaLoja(pool, L);
    return { ...tabelaRevenda(), cadastro: r.rows.map((x) => ({ descricao: x.descricao, unidade: x.un_comercial, preco: comTaxa(x.preco, taxa) })) };
  });
  app.get('/api/painel/orcamento/buscar', async (req) => {
    await comLoja(req);
    const q = z.object({ q: z.string().trim().min(2).max(60) }).parse(req.query ?? {});
    return { candidatos: candidatosEntrega(lerLinha(q.q)?.tokens ?? []).candidatos };
  });

  // ------------------------------------------------------------------ fiscal
  app.get('/api/painel/fiscal', async (req) => {
    await comLoja(req);
    const per = await periodo(pool, req);
    const r = await pool.query(
      `SELECT modelo, coalesce(finalidade, '—') AS finalidade, coalesce(cstat, '—') AS cstat, tp_amb, count(*)::int AS qtd, coalesce(sum(valor_total), 0) AS total
       FROM espelho.notas_fiscais WHERE loja_id = $1 AND painel.ts_seguro(dhemi)::date BETWEEN $2::date AND $3::date
       GROUP BY 1, 2, 3, 4 ORDER BY 1, 2, 3`,
      [req.loja.id, per.de, per.ate],
    );
    const cont = await pool.query("SELECT count(*)::int AS n FROM espelho.notas_fiscais WHERE loja_id = $1 AND cstat = 'CONTINGENCIA'", [req.loja.id]);
    return { periodo: per, emContingencia: cont.rows[0].n, grupos: r.rows.map((x) => ({ ...x, total: dinheiro(x.total) })) };
  });

  // ------------------------------------------------------------------ segurança (o que merece olhar)
  app.get('/api/painel/seguranca', async (req) => {
    await comLoja(req);
    const per = await periodo(pool, req);
    const eventos = await pool.query(
      `SELECT id, data_hora, nome_operador, terminal, acao, detalhe FROM espelho.auditoria_acesso
       WHERE loja_id = $1 AND painel.ts_seguro(data_hora)::date BETWEEN $2::date AND $3::date
       ORDER BY painel.ts_seguro(data_hora) DESC, id DESC LIMIT 200`,
      [req.loja.id, per.de, per.ate],
    );
    const resumo = await pool.query(
      `SELECT acao, count(*)::int AS qtd FROM espelho.auditoria_acesso
       WHERE loja_id = $1 AND painel.ts_seguro(data_hora)::date BETWEEN $2::date AND $3::date GROUP BY 1 ORDER BY 2 DESC`,
      [req.loja.id, per.de, per.ate],
    );
    const cancel = await pool.query(
      `SELECT count(*)::int AS qtd, coalesce(sum(valor), 0) AS total FROM espelho.movimentacoes_caixa
       WHERE loja_id = $1 AND tipo = 'CANCELAMENTO' AND painel.ts_seguro(data_hora)::date BETWEEN $2::date AND $3::date`,
      [req.loja.id, per.de, per.ate],
    );
    return { periodo: per, resumo: resumo.rows, cancelamentos: { qtd: cancel.rows[0].qtd, total: dinheiro(cancel.rows[0].total) }, eventos: eventos.rows };
  });

  // ------------------------------------------------------------------ histórico de sincronização
  app.get('/api/painel/sincronizacao', async (req) => {
    await comLoja(req);
    const r = await pool.query(
      `SELECT id, status, iniciado_em, concluido_em, terminal, linhas, erro FROM painel.ciclos WHERE loja_id = $1 ORDER BY iniciado_em DESC LIMIT 30`,
      [req.loja.id],
    );
    return { ciclos: r.rows };
  });
}
