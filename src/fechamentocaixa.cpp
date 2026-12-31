#include "fechamentocaixa.h"
#include "ui_fechamentocaixa.h"
#include "relatoriocaixajanela.h"
#include "services/relatoriocaixa_service.h"
#include "services/maquinacartao_service.h"
#include <QGridLayout>
#include <QGroupBox>
#include <QVBoxLayout>
#include <QMessageBox>
#include <QHBoxLayout>
#include <QScrollArea>
#include <QLabel>
#include <QLineEdit>
#include <QDoubleValidator>
#include <cmath>

FechamentoCaixa::FechamentoCaixa(QWidget *parent, qlonglong idCaixaAlvo, bool obrigatorio)
    : QDialog(parent)
    , ui(new Ui::FechamentoCaixa)
    , portugues(QLocale::Portuguese, QLocale::Brazil)
{
    ui->setupUi(this);
    setWindowModality(Qt::ApplicationModal);
    obrigatorio_ = obrigatorio;
    if (obrigatorio_) {
        ui->Btn_Cancelar->setVisible(false);
        setWindowFlag(Qt::WindowCloseButtonHint, false);
        setWindowTitle("Fechar o caixa anterior (obrigatório)");
    }

    const CaixaDTO caixa = idCaixaAlvo > 0 ? caixaServ.getCaixa(idCaixaAlvo) : caixaServ.caixaAtual();
    idCaixa = caixa.id;
    if (!caixa.aberto()) {
        ui->Lbl_Cabecalho->setText(idCaixaAlvo > 0 ? "Este caixa já está fechado."
                                                   : "Nenhum caixa aberto neste terminal.");
        ui->Btn_Fechar->setEnabled(false);
        return;
    }

    if (caixaServ.quemConfirmaFechamento(caixa) != caixa.idOperador)
        ui->Lbl_Pin->setText(QStringLiteral("Seu PIN (você assumiu este caixa):"));
    resumoAtual = caixaServ.resumo(idCaixa);
    ui->Lbl_Cabecalho->setText(QString("Caixa #%1 · %2 · aberto em %3 · terminal %4")
                                   .arg(caixa.id)
                                   .arg(caixa.nomeOperador)
                                   .arg(RelatorioCaixa_service::formatarDataHora(caixa.abertoEm),
                                        caixa.terminal));
    QString aviso = "Tolerância: " + caixaServ.descricaoTolerancia() +
                    ". Divergência em cartão/PIX é registrada como ocorrência técnica.";
    aviso += "\nRegistre antes as sangrias (dinheiro retirado para depósito) e conte só o que ficou na gaveta; "
             "sangria esquecida vira diferença no fechamento.";
    if (!resumoAtual.outrasFormas.isEmpty()) {
        QStringList itens;
        for (auto it = resumoAtual.outrasFormas.constBegin(); it != resumoAtual.outrasFormas.constEnd(); ++it)
            itens << QString("%1: R$ %2").arg(it.key(), portugues.toString(it.value(), 'f', 2));
        aviso += "\nAtenção: há valores em formas que não entram na conferência (" + itens.join("; ") + ").";
    }
    {
        auto r = [&](double v) { return portugues.toString(v, 'f', 2); };
        for (auto it = resumoAtual.sangriasPorForma.constBegin(); it != resumoAtual.sangriasPorForma.constEnd(); ++it)
            if (it.key() != "Dinheiro" && it.value() > 0.004)
                aviso += "\nSangria em " + it.key() + ": − " + r(it.value()) + " (só registrada: não altera o esperado em " + it.key() + ").";
    }
    ui->Lbl_Tolerancia->setText(aviso);
    ui->Lbl_Tolerancia->setWordWrap(true);

    auto aplicarEsperado = [&](QLabel *lbl, QLineEdit *edit, const QString &forma) {
        const double esp = resumoAtual.esperadoPorForma.value(forma, 0.0);
        lbl->setText(portugues.toString(esp, 'f', 2));
        // campo vazio: o operador precisa contar e digitar (preencher com o esperado anularia a conferência)
        edit->setPlaceholderText("valor contado");
        QDoubleValidator *val = new QDoubleValidator(0.0, 99999999.99, 2, this);
        val->setLocale(portugues);
        edit->setValidator(val);
        connect(edit, &QLineEdit::textChanged, this, &FechamentoCaixa::recalcularDiferencas);
    };
    aplicarEsperado(ui->Lbl_EspDinheiro, ui->Ledit_Dinheiro, "Dinheiro");
    aplicarEsperado(ui->Lbl_EspCredito, ui->Ledit_Credito, "Crédito");
    aplicarEsperado(ui->Lbl_EspDebito, ui->Ledit_Debito, "Débito");
    aplicarEsperado(ui->Lbl_EspPix, ui->Ledit_Pix, "Pix");
    aplicarEsperado(ui->Lbl_EspVoucher, ui->Ledit_Voucher, "Ticket Alimentação");
    // quanto do dinheiro contado fica na gaveta para o próximo caixa; o resto é levado para depósito
    {
        auto *linha = new QHBoxLayout;
        auto *rotulo = new QLabel("Dinheiro que fica na gaveta (troco do próximo caixa):", this);
        ledFica = new QLineEdit(this);
        ledFica->setPlaceholderText("0,00");
        ledFica->setMaximumWidth(120);
        auto *val = new QDoubleValidator(0.0, 99999999.99, 2, this);
        val->setLocale(portugues);
        ledFica->setValidator(val);
        lblDeposito = new QLabel(this);
        lblDeposito->setStyleSheet("color: rgb(21, 128, 61); font-weight: 700;");
        linha->addWidget(rotulo);
        linha->addWidget(ledFica);
        linha->addWidget(lblDeposito, 1);
        const int pos = ui->verticalLayout->indexOf(ui->hlPin);
        ui->verticalLayout->insertLayout(pos >= 0 ? pos : ui->verticalLayout->count(), linha);
        connect(ledFica, &QLineEdit::textChanged, this, &FechamentoCaixa::atualizarDeposito);
        connect(ui->Ledit_Dinheiro, &QLineEdit::textChanged, this, &FechamentoCaixa::atualizarDeposito);
        atualizarDeposito();
    }
    // a conta do dinheiro esperado, uma parcela por linha, logo acima da conferência
    {
        double vendasDinheiro = 0;
        for (const VendasFormaDTO &v : resumoAtual.vendasPorForma)
            if (v.formaPagamento == "Dinheiro")
                vendasDinheiro += v.total;
        const double esperado = resumoAtual.esperadoPorForma.value("Dinheiro", 0.0);
        QString html = QStringLiteral("<b>Como se chega no dinheiro esperado na gaveta</b><table cellpadding='2'>");
        auto parcela = [&](const QString &sinal, const QString &nome, double v) {
            html += QStringLiteral("<tr><td>%1</td><td>%2&nbsp;&nbsp;&nbsp;</td><td align='right'>%3</td></tr>")
                        .arg(sinal, nome, portugues.toString(v, 'f', 2));
        };
        parcela(QString(), QStringLiteral("Troco que tinha na abertura"), resumoAtual.caixa.trocoInicial);
        parcela(QStringLiteral("+"), QStringLiteral("Vendas em dinheiro"), vendasDinheiro);
        if (resumoAtual.recebimentosPorForma.value("Dinheiro") > 0.004)
            parcela(QStringLiteral("+"), QStringLiteral("Recebimentos em dinheiro"), resumoAtual.recebimentosPorForma.value("Dinheiro"));
        if (resumoAtual.suprimentosPorForma.value("Dinheiro") > 0.004)
            parcela(QStringLiteral("+"), QStringLiteral("Suprimentos"), resumoAtual.suprimentosPorForma.value("Dinheiro"));
        parcela(QStringLiteral("−"), QStringLiteral("Sangrias em dinheiro"), resumoAtual.sangriasPorForma.value("Dinheiro"));
        parcela(QStringLiteral("="), QStringLiteral("<b>Deve ter na gaveta</b>"), esperado);
        html += QStringLiteral("</table>");
        if (esperado < -0.004)
            html += QStringLiteral("<p style='color:#b91c1c'><b>ATENÇÃO: o esperado está negativo.</b> As sangrias passaram do "
                                  "dinheiro que entrou. Confira se alguma foi lançada duas vezes, se era Pix lançado como "
                                  "Dinheiro, ou se o troco da abertura era maior.</p>");
        auto *quadro = new QLabel(html, this);
        quadro->setTextFormat(Qt::RichText);
        quadro->setWordWrap(true);
        ui->verticalLayout->insertWidget(ui->verticalLayout->indexOf(ui->gridFormas), quadro);
    }
    // linha de total das formas
    {
        ui->Lbl_HDif->setText(QStringLiteral("Resultado"));
        double total = 0;
        for (const QString &forma : Caixa_service::FormasCaixa)
            total += resumoAtual.esperadoPorForma.value(forma, 0.0);
        auto *nome = new QLabel(QStringLiteral("TOTAL"), this);
        auto *esp = new QLabel(portugues.toString(total, 'f', 2), this);
        lblTotalContado = new QLabel(this);
        lblTotalResultado = new QLabel(this);
        for (QLabel *l : {nome, esp, lblTotalContado})
            l->setStyleSheet("font-weight: 700;");
        ui->gridFormas->addWidget(nome, 6, 0);
        ui->gridFormas->addWidget(esp, 6, 1);
        ui->gridFormas->addWidget(lblTotalContado, 6, 2);
        ui->gridFormas->addWidget(lblTotalResultado, 6, 3);
    }
    montarColunasMaquinas();
    recalcularDiferencas();
    organizarEmColunas();
    ui->Ledit_Dinheiro->setFocus();
}

FechamentoCaixa::~FechamentoCaixa()
{
    delete ui;
}

// Tela cheia em duas colunas, com rolagem: em monitor baixo os botões ficavam para fora da tela.
// Os botões ficam fora da rolagem, sempre visíveis no rodapé.
void FechamentoCaixa::organizarEmColunas()
{
    QVBoxLayout *principal = ui->verticalLayout;
    auto *conteudo = new QWidget;
    auto *colunas = new QHBoxLayout(conteudo);
    auto *esquerda = new QVBoxLayout;
    auto *direita = new QVBoxLayout;
    colunas->addLayout(esquerda, 1);
    colunas->addSpacing(24);
    colunas->addLayout(direita, 1);

    QList<QLayoutItem *> itens;
    while (principal->count() > 0)
        itens << principal->takeAt(0);

    QVBoxLayout *destino = esquerda;
    for (QLayoutItem *item : itens) {
        QWidget *w = item->widget();
        QLayout *l = item->layout();
        if (w == ui->Lbl_Titulo || w == ui->Lbl_Cabecalho) {
            principal->addWidget(w);
            delete item;
        } else if (l == ui->hlBotoes) {
            continue;   // entra depois da rolagem
        } else {
            if (w == ui->Lbl_Obs)
                destino = direita;
            if (w) {
                destino->addWidget(w);
                delete item;
            } else if (l) {
                l->setParent(nullptr);
                destino->addLayout(l);
            } else {
                destino->addItem(item);
            }
        }
    }
    esquerda->addStretch();
    direita->addStretch();

    auto *rolagem = new QScrollArea(this);
    rolagem->setWidgetResizable(true);
    rolagem->setFrameShape(QFrame::NoFrame);
    rolagem->setWidget(conteudo);
    principal->addWidget(rolagem, 1);
    ui->hlBotoes->setParent(nullptr);
    principal->addLayout(ui->hlBotoes);

    setWindowFlag(Qt::WindowMaximizeButtonHint, true);
    setWindowState(windowState() | Qt::WindowMaximized);
}

void FechamentoCaixa::montarColunasMaquinas()
{
    MaquinaCartao_service maquinaServ;
    const QList<MaquinaCartaoDTO> todas = maquinaServ.listar(true);
    const QList<CartaoMaquinaDTO> totais = caixaServ.cartaoPorMaquina(idCaixa);
    auto esperado = [&](const QString &forma, qlonglong idMaquina) {
        double v = 0;
        for (const CartaoMaquinaDTO &c : totais)
            if (c.formaPagamento == forma && c.idMaquina == idMaquina)
                v += c.total;
        return v;
    };
    const QStringList formas = {QStringLiteral("Crédito"), QStringLiteral("Débito")};

    // colunas: máquinas ativas, inativas que venderam neste caixa e o que ficou sem máquina escolhida
    QList<QPair<qlonglong, QString>> colunas;
    for (const MaquinaCartaoDTO &m : todas)
        if (m.ativa || esperado(formas[0], m.id) > 0.004 || esperado(formas[1], m.id) > 0.004)
            colunas << qMakePair(m.id, m.nome);
    if (colunas.size() < 2)
        return;   // uma máquina só: o fechamento continua como antes
    if (esperado(formas[0], 0) > 0.004 || esperado(formas[1], 0) > 0.004)
        colunas << qMakePair(qlonglong(0), QStringLiteral("Sem máquina"));

    auto *grupo = new QGroupBox(QStringLiteral("Cartão: conte o relatório de cada maquininha"), this);
    auto *grade = new QGridLayout(grupo);
    for (int c = 0; c < colunas.size(); ++c) {
        auto *titulo = new QLabel(colunas[c].second, grupo);
        titulo->setStyleSheet("font-weight: 700;");
        grade->addWidget(titulo, 0, c + 1);
    }
    auto *val = new QDoubleValidator(0.0, 99999999.99, 2, this);
    val->setLocale(portugues);
    for (int f = 0; f < formas.size(); ++f) {
        grade->addWidget(new QLabel(formas[f], grupo), f + 1, 0, Qt::AlignTop);
        for (int c = 0; c < colunas.size(); ++c) {
            CelulaMaquina cel;
            cel.forma = formas[f];
            cel.nomeMaquina = colunas[c].second;
            cel.esperado = esperado(formas[f], colunas[c].first);
            cel.contado = new QLineEdit(grupo);
            cel.contado->setPlaceholderText(QStringLiteral("valor contado"));
            cel.contado->setValidator(val);
            cel.info = new QLabel(grupo);
            auto *caixaCel = new QVBoxLayout;
            caixaCel->addWidget(cel.contado);
            caixaCel->addWidget(cel.info);
            grade->addLayout(caixaCel, f + 1, c + 1);
            celulas << cel;
            connect(cel.contado, &QLineEdit::textChanged, this, [this]() { somarMaquinas(); });
        }
    }
    const int pos = ui->verticalLayout->indexOf(ui->Lbl_Obs);
    ui->verticalLayout->insertWidget(pos >= 0 ? pos : ui->verticalLayout->count(), grupo);

    for (QLineEdit *total : {ui->Ledit_Credito, ui->Ledit_Debito}) {
        total->setReadOnly(true);
        total->setFocusPolicy(Qt::NoFocus);
        total->setPlaceholderText(QStringLiteral("soma das máquinas"));
    }
    somarMaquinas();
}

void FechamentoCaixa::somarMaquinas()
{
    for (const QString &forma : {QStringLiteral("Crédito"), QStringLiteral("Débito")}) {
        double soma = 0;
        bool completo = true;
        for (const CelulaMaquina &cel : celulas) {
            if (cel.forma != forma)
                continue;
            bool ok = false;
            const double v = portugues.toDouble(cel.contado->text(), &ok);
            QString info = QStringLiteral("esperado ") + portugues.toString(cel.esperado, 'f', 2);
            QString cor = QStringLiteral("color: rgb(100, 116, 139);");
            if (ok) {
                soma += v;
                const double dif = v - cel.esperado;
                info += std::abs(dif) < 0.005 ? QStringLiteral(" · confere")
                        : (dif > 0 ? QStringLiteral(" · sobrando ") : QStringLiteral(" · faltando ")) + portugues.toString(std::abs(dif), 'f', 2);
                cor = std::abs(dif) < 0.005 ? QStringLiteral("color: rgb(22, 101, 52);")
                                            : QStringLiteral("color: rgb(185, 28, 28); font-weight: 700;");
            } else {
                completo = false;
            }
            cel.info->setText(info);
            cel.info->setStyleSheet(cor);
        }
        QLineEdit *total = forma == QStringLiteral("Crédito") ? ui->Ledit_Credito : ui->Ledit_Debito;
        // só soma quando todas as máquinas foram preenchidas, para não fechar com uma esquecida
        total->setText(completo ? portugues.toString(soma, 'f', 2) : QString());
    }
}

QString FechamentoCaixa::detalheMaquinas() const
{
    QStringList linhas;
    for (const CelulaMaquina &cel : celulas) {
        const double v = portugues.toDouble(cel.contado->text());
        linhas << QStringLiteral("%1 %2: contado %3, esperado %4, diferença %5")
                      .arg(cel.nomeMaquina, cel.forma, portugues.toString(v, 'f', 2),
                           portugues.toString(cel.esperado, 'f', 2), portugues.toString(v - cel.esperado, 'f', 2));
    }
    return linhas.isEmpty() ? QString() : QStringLiteral("Por maquininha: ") + linhas.join(QStringLiteral("; "));
}

QMap<QString, double> FechamentoCaixa::valoresInformados() const
{
    QMap<QString, double> m;
    m["Dinheiro"] = portugues.toDouble(ui->Ledit_Dinheiro->text());
    m["Crédito"] = portugues.toDouble(ui->Ledit_Credito->text());
    m["Débito"] = portugues.toDouble(ui->Ledit_Debito->text());
    m["Pix"] = portugues.toDouble(ui->Ledit_Pix->text());
    m["Ticket Alimentação"] = portugues.toDouble(ui->Ledit_Voucher->text());
    return m;
}

void FechamentoCaixa::recalcularDiferencas()
{
    double totalContado = 0, totalEsperado = 0;
    bool completo = true;
    // "Sobrando 5,00" / "Faltando 5,00" / "Confere": um número solto com sinal confundia
    auto escrever = [&](QLabel *lbl, double dif, bool fora) {
        if (std::abs(dif) < 0.005) {
            lbl->setText(QStringLiteral("Confere"));
            lbl->setStyleSheet("color: rgb(22, 101, 52); font-weight: 700;");
            return;
        }
        lbl->setText((dif > 0 ? QStringLiteral("Sobrando ") : QStringLiteral("Faltando "))
                     + portugues.toString(std::abs(dif), 'f', 2));
        lbl->setStyleSheet(fora ? "color: rgb(185, 28, 28); font-weight: 700;" : "color: rgb(161, 98, 7);");
    };
    auto pintar = [&](QLabel *lbl, const QString &forma, const QString &texto) {
        bool ok = false;
        const double informado = portugues.toDouble(texto, &ok);
        const double esperado = resumoAtual.esperadoPorForma.value(forma, 0.0);
        totalEsperado += esperado;
        if (texto.trimmed().isEmpty() || !ok) {
            completo = false;
            lbl->setText("—");
            lbl->setStyleSheet("color: rgb(100, 116, 139);");
            return;
        }
        totalContado += informado;
        const double dif = informado - esperado;
        escrever(lbl, dif, !caixaServ.dentroDaTolerancia(dif, esperado));
    };
    pintar(ui->Lbl_DifDinheiro, "Dinheiro", ui->Ledit_Dinheiro->text());
    pintar(ui->Lbl_DifCredito, "Crédito", ui->Ledit_Credito->text());
    pintar(ui->Lbl_DifDebito, "Débito", ui->Ledit_Debito->text());
    pintar(ui->Lbl_DifPix, "Pix", ui->Ledit_Pix->text());
    pintar(ui->Lbl_DifVoucher, "Ticket Alimentação", ui->Ledit_Voucher->text());

    if (!lblTotalContado)
        return;
    // o total só aparece com tudo preenchido, para não mostrar uma falta que é só campo em branco
    if (!completo) {
        lblTotalContado->setText(QStringLiteral("preencha todos"));
        lblTotalResultado->setText("—");
        lblTotalResultado->setStyleSheet("color: rgb(100, 116, 139);");
        return;
    }
    lblTotalContado->setText(portugues.toString(totalContado, 'f', 2));
    const double dif = totalContado - totalEsperado;
    escrever(lblTotalResultado, dif, !caixaServ.dentroDaTolerancia(dif, totalEsperado));
}

double FechamentoCaixa::dinheiroQueFica() const
{
    bool ok = false;
    const double v = portugues.toDouble(ledFica ? ledFica->text() : QString(), &ok);
    return ok ? v : 0.0;
}

void FechamentoCaixa::atualizarDeposito()
{
    if (!lblDeposito)
        return;
    bool ok = false;
    const double contado = portugues.toDouble(ui->Ledit_Dinheiro->text(), &ok);
    if (!ok) {
        lblDeposito->clear();
        return;
    }
    const double levar = contado - dinheiroQueFica();
    lblDeposito->setText(levar < -0.005 ? QStringLiteral("Maior que o dinheiro contado.")
                                        : QStringLiteral("Levar para depósito: R$ ") + portugues.toString(levar, 'f', 2));
}

void FechamentoCaixa::on_Btn_Fechar_clicked()
{
    if (idCaixa <= 0)
        return;

    bool okD = false, okC = false, okB = false, okP = false, okV = false;
    portugues.toDouble(ui->Ledit_Dinheiro->text(), &okD);
    portugues.toDouble(ui->Ledit_Credito->text(), &okC);
    portugues.toDouble(ui->Ledit_Debito->text(), &okB);
    portugues.toDouble(ui->Ledit_Pix->text(), &okP);
    portugues.toDouble(ui->Ledit_Voucher->text(), &okV);
    if (!okD || !okC || !okB || !okP || !okV) {
        QMessageBox::warning(this, "Fechar caixa", "Informe o valor contado em todas as formas de pagamento.");
        return;
    }

    const auto confirma = QMessageBox::question(
        this, "Fechar caixa",
        "Confirmar o fechamento do caixa com os valores contados?\nDepois de fechado ele não pode ser reaberto.",
        QMessageBox::Yes | QMessageBox::No, QMessageBox::No);
    if (confirma != QMessageBox::Yes)
        return;

    const auto r = caixaServ.fecharCaixa(idCaixa, ui->Ledit_Pin->text(), valoresInformados(),
                                         ui->PTEdit_Obs->toPlainText(), dinheiroQueFica(),
                                         detalheMaquinas());
    if (!r.ok) {
        QMessageBox::warning(this, "Fechar caixa", r.msg);
        ui->Ledit_Pin->clear();
        ui->Ledit_Pin->setFocus();
        return;
    }

    fechouOk = true;
    RelatorioCaixaJanela rel(idCaixa, this);
    rel.exec();
    accept();
}

void FechamentoCaixa::reject()
{
    if (obrigatorio_ && !fechouOk)
        return;
    QDialog::reject();
}

void FechamentoCaixa::on_Btn_Cancelar_clicked()
{
    reject();
}
