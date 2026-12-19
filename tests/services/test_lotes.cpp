#include <QtTest>
#include "test_lotes.h"
#include "services/Produto_service.h"
#include "services/lote_service.h"
#include "dto/Produto_dto.h"

namespace {
qlonglong novoProduto(Produto_Service &s, const QString &desc, const QString &codigo, double qtd, double custo,
                      bool semControle = false)
{
    ProdutoDTO p;
    p.quantidade = qtd;
    p.descricao = desc;
    p.preco = custo * 2;
    p.codigoBarras = codigo;
    p.nf = false;
    p.uCom = "UN";
    p.precoFornecedor = custo;
    p.percentLucro = 100;
    p.ncm = "19053100";
    p.csosn = "102";
    p.pis = "49";
    p.semControleEstoque = semControle;
    if (!s.inserir(p).ok)
        return -1;
    return s.getProdutoPeloCodBarras(codigo).id;
}

const QDate kHoje = QDate::currentDate();
}

void TestLotes::alocar_restante_gasta_o_lote_mais_velho_primeiro()
{
    // chegaram 10 (velho), 10 e 10 (novo); sobram 14 no estoque: o novo está inteiro, o do meio com 4, o velho acabou
    QList<LoteDTO> lotes(3);
    lotes[0].quantidade = 10;
    lotes[1].quantidade = 10;
    lotes[2].quantidade = 10;
    Lote_service::alocarRestante(lotes, 14);
    QCOMPARE(lotes[2].restante, 10.0);
    QCOMPARE(lotes[1].restante, 4.0);
    QCOMPARE(lotes[0].restante, 0.0);

    // estoque maior que a soma dos lotes (produto antigo, sem todos os lotes lançados): cada lote fica inteiro
    Lote_service::alocarRestante(lotes, 100);
    QCOMPARE(lotes[0].restante, 10.0);
    QCOMPARE(lotes[2].restante, 10.0);

    // estoque zerado ou negativo: nenhum lote tem saldo
    Lote_service::alocarRestante(lotes, -3);
    QCOMPARE(lotes[0].restante, 0.0);
    QCOMPARE(lotes[1].restante, 0.0);
    QCOMPARE(lotes[2].restante, 0.0);
}

void TestLotes::registrar_valida_data_quantidade_e_produto()
{
    Produto_Service produtos;
    Lote_service lotes;
    const qlonglong id = novoProduto(produtos, "BISCOITO RECHEADO MORANGO", "7898200000011", 20, 2.0);
    QVERIFY(id > 0);

    QVERIFY(!lotes.registrar(0, kHoje.addDays(10), 5, "").ok);                  // produto inválido
    QVERIFY(!lotes.registrar(id, QDate(), 5, "").ok);                           // sem validade
    QVERIFY(!lotes.registrar(id, kHoje.addDays(10), 0, "").ok);                 // quantidade zero
    QVERIFY(!lotes.registrar(id, kHoje.addYears(Lote_service::kMaxAnosFrente + 1), 5, "").ok);   // ano digitado errado
    const auto r = lotes.registrar(id, kHoje.addDays(40), 20, "  lote 123  ");
    QVERIFY2(r.ok, qPrintable(r.msg));
    QVERIFY(r.id > 0);
    // lote que já venceu pode ser registrado (produto antigo achado na prateleira)
    QVERIFY(lotes.registrar(id, kHoje.addDays(-5), 3, "achado no fundo").ok);
}

void TestLotes::lotes_do_produto_mostram_o_restante_estimado()
{
    Produto_Service produtos;
    Lote_service lotes;
    const qlonglong id = novoProduto(produtos, "BISCOITO AGUA E SAL", "7898200000028", 12, 1.5);
    QVERIFY(id > 0);
    QVERIFY(lotes.registrar(id, kHoje.addDays(5), 10, "velho").ok);     // chegou primeiro
    QVERIFY(lotes.registrar(id, kHoje.addDays(90), 10, "novo").ok);

    // estoque 12: o lote novo está inteiro (10) e o velho tem 2
    const QList<LoteDTO> l = lotes.lotesDoProduto(id);
    QCOMPARE(l.size(), 2);
    QCOMPARE(l[0].observacao, QString("velho"));
    QCOMPARE(l[0].restante, 2.0);
    QCOMPARE(l[1].restante, 10.0);
    QCOMPARE(l[0].dias(), 5);
}

void TestLotes::vencimentos_listam_vencidos_e_proximos_ordenados_pela_validade()
{
    Produto_Service produtos;
    Lote_service lotes;
    const qlonglong a = novoProduto(produtos, "BISCOITO MARIA", "7898200000035", 10, 2.0);
    const qlonglong b = novoProduto(produtos, "BISCOITO MAISENA", "7898200000042", 10, 2.5);
    QVERIFY(a > 0 && b > 0);
    QVERIFY(lotes.registrar(a, kHoje.addDays(20), 10, "").ok);
    QVERIFY(lotes.registrar(b, kHoje.addDays(-2), 10, "").ok);     // já venceu
    QVERIFY(lotes.registrar(b, kHoje.addDays(200), 0.5, "").ok);   // longe de vencer (e pouco)

    const QList<VencimentoDTO> v = lotes.vencimentos(30);
    // só os dois que vencem em até 30 dias, o vencido primeiro
    QList<VencimentoDTO> meus;
    for (const auto &x : v)
        if (x.lote.idProduto == a || x.lote.idProduto == b)
            meus.append(x);
    // b tem estoque 10: o lote novo (0.5) fica inteiro e o vencido tem 9.5
    QCOMPARE(meus.size(), 2);
    QCOMPARE(meus[0].lote.idProduto, b);
    QCOMPARE(meus[0].lote.dias(), -2);
    QCOMPARE(meus[0].lote.restante, 9.5);
    QCOMPARE(meus[1].lote.idProduto, a);
    QCOMPARE(meus[1].descricaoProduto, QString("BISCOITO MARIA"));
    QCOMPARE(meus[1].valorCusto(), 20.0);

    // sem limite de dias: traz o lote de 200 dias também
    int doB = 0;
    for (const auto &x : lotes.vencimentos(-1))
        if (x.lote.idProduto == b)
            ++doB;
    QCOMPARE(doB, 2);
}

void TestLotes::lote_sem_saldo_nao_entra_no_aviso()
{
    Produto_Service produtos;
    Lote_service lotes;
    const qlonglong id = novoProduto(produtos, "BISCOITO CREAM CRACKER", "7898200000059", 0, 2.0);
    QVERIFY(id > 0);
    QVERIFY(lotes.registrar(id, kHoje.addDays(-10), 10, "").ok);     // vendeu tudo: estoque 0
    for (const auto &x : lotes.vencimentos(30))
        QVERIFY(x.lote.idProduto != id);
}

void TestLotes::produto_sem_controle_de_estoque_usa_a_quantidade_do_lote()
{
    Produto_Service produtos;
    Lote_service lotes;
    const qlonglong id = novoProduto(produtos, "OVO BRANCO CARTELA", "7898200000066", 0, 12.0, true);
    QVERIFY(id > 0);
    QVERIFY(lotes.registrar(id, kHoje.addDays(3), 30, "").ok);
    const QList<LoteDTO> l = lotes.lotesDoProduto(id);
    QCOMPARE(l.size(), 1);
    QCOMPARE(l[0].restante, 30.0);       // sem estoque para estimar: vale o que chegou
    bool achou = false;
    for (const auto &x : lotes.vencimentos(7))
        achou = achou || x.lote.idProduto == id;
    QVERIFY(achou);
}

void TestLotes::remover_lote_tira_do_aviso()
{
    Produto_Service produtos;
    Lote_service lotes;
    const qlonglong id = novoProduto(produtos, "BISCOITO WAFER", "7898200000073", 5, 1.0);
    QVERIFY(id > 0);
    const auto r = lotes.registrar(id, kHoje.addDays(1), 5, "");
    QVERIFY(r.ok);
    QVERIFY(lotes.remover(r.id).ok);
    QVERIFY(!lotes.remover(r.id).ok);            // já removido
    QVERIFY(lotes.lotesDoProduto(id).isEmpty());
}

void TestLotes::resumo_conta_vencidos_proximos_e_custo()
{
    Produto_Service produtos;
    Lote_service lotes;
    const qlonglong id = novoProduto(produtos, "BISCOITO TRAKINAS", "7898200000080", 4, 3.0);
    QVERIFY(id > 0);
    QVERIFY(lotes.registrar(id, kHoje.addDays(-1), 2, "velho").ok);
    QVERIFY(lotes.registrar(id, kHoje.addDays(10), 2, "novo").ok);

    // estoque 4 = os dois lotes inteiros (2 vencido + 2 que vence em 10 dias)
    const ResumoVencimentosDTO r = lotes.resumo(30);
    QVERIFY(r.qtdVencidos >= 1);
    QVERIFY(r.qtdProximos >= 1);
    QVERIFY(r.qtdProdutos >= 1);
    QVERIFY(r.custoVencidos >= 6.0);
    QVERIFY(r.custoProximos >= 6.0);
}
