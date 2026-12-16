#include "contapagardialogs.h"
#include "services/empresa_service.h"
#include "util/icones.h"

#include <QCheckBox>
#include <QComboBox>
#include <QDateEdit>
#include <QDialogButtonBox>
#include <QDoubleSpinBox>
#include <QFormLayout>
#include <QLabel>
#include <QLineEdit>
#include <QLocale>
#include <QPlainTextEdit>
#include <QPushButton>
#include <QSpinBox>
#include <QVBoxLayout>

namespace {
QLocale ptBR() { return QLocale(QLocale::Portuguese, QLocale::Brazil); }

QString dinheiro(double v) { return ptBR().toCurrencyString(v, "R$ "); }

QDoubleSpinBox *campoDinheiro()
{
    auto *sp = new QDoubleSpinBox;
    sp->setLocale(ptBR());
    sp->setDecimals(2);
    sp->setRange(0.0, 99999999.99);
    sp->setPrefix("R$ ");
    sp->setGroupSeparatorShown(true);
    sp->setButtonSymbols(QAbstractSpinBox::NoButtons);
    sp->setAlignment(Qt::AlignRight);
    return sp;
}

QDateEdit *campoData(const QDate &inicial)
{
    auto *d = new QDateEdit(inicial);
    d->setCalendarPopup(true);
    d->setDisplayFormat("dd/MM/yyyy");
    d->setLocale(ptBR());
    return d;
}
}

// ---------------- NovaContaDialog ----------------

NovaContaDialog::NovaContaDialog(const ContaPagarDTO &conta, QWidget *parent)
    : QDialog(parent)
    , idConta(conta.id)
{
    const bool edicao = conta.id > 0;
    setWindowTitle(edicao ? "Editar conta a pagar" : "Nova conta a pagar");
    setModal(true);
    setMinimumWidth(520);

    edDescricao = new QLineEdit(conta.descricao);
    edDescricao->setPlaceholderText("Ex.: Compra de mercadoria, Aluguel de outubro");
    edFornecedor = new QLineEdit(conta.fornecedor);
    edFornecedor->setPlaceholderText("Quem vai receber");
    cbCategoria = new QComboBox;
    cbCategoria->setEditable(true);
    cbCategoria->addItems(ContasPagar_service::categoriasSugeridas());
    cbCategoria->setCurrentText(conta.categoria.isEmpty() ? ContasPagar_service::categoriasSugeridas().first()
                                                          : conta.categoria);
    edDocumento = new QLineEdit(conta.documento);
    edDocumento->setPlaceholderText("Nº da nota ou do boleto (opcional)");
    spValor = campoDinheiro();
    spValor->setValue(conta.valor);
    const QDate venc = conta.dataVencimento().isValid() ? conta.dataVencimento() : QDate::currentDate();
    dtVencimento = campoData(venc);

    spParcelas = new QSpinBox;
    spParcelas->setRange(1, 120);
    spParcelas->setValue(1);
    spParcelas->setSuffix(" parcela(s)");
    cbPeriodicidade = new QComboBox;
    cbPeriodicidade->addItem("Mensal", int(ContasPagar_service::Periodicidade::Mensal));
    cbPeriodicidade->addItem("Quinzenal", int(ContasPagar_service::Periodicidade::Quinzenal));
    cbPeriodicidade->addItem("Semanal", int(ContasPagar_service::Periodicidade::Semanal));
    if (edicao) {
        spParcelas->setEnabled(false);
        cbPeriodicidade->setEnabled(false);
    }
    if (conta.status == kContaPaga) {
        // conta paga: valor e vencimento só mudam estornando o pagamento
        spValor->setEnabled(false);
        dtVencimento->setEnabled(false);
        spValor->setToolTip("Para mudar o valor ou o vencimento, estorne o pagamento antes.");
        dtVencimento->setToolTip("Para mudar o valor ou o vencimento, estorne o pagamento antes.");
    }

    edObservacao = new QPlainTextEdit(conta.observacao);
    edObservacao->setMaximumHeight(64);

    const EmpresaDTO empresa = Empresa_service::instancia()->ativa();
    auto *lblEmpresa = new QLabel(edicao ? QString() : QStringLiteral("Esta conta será lançada na empresa <b>%1</b>.")
                                                           .arg(empresa.apelido));
    lblEmpresa->setTextFormat(Qt::RichText);
    lblEmpresa->setStyleSheet("color: #142D45;");
    lblEmpresa->setVisible(!edicao);

    auto *form = new QFormLayout;
    formulario = form;
    form->addRow("Descrição *", edDescricao);
    form->addRow("Fornecedor", edFornecedor);
    form->addRow("Categoria", cbCategoria);
    form->addRow("Documento", edDocumento);
    lblValor = new QLabel("Valor total *");
    form->addRow(lblValor, spValor);
    form->addRow(edicao ? "Vencimento *" : "1º vencimento *", dtVencimento);
    form->addRow("Parcelas", spParcelas);
    chValorPorParcela = new QCheckBox("O valor informado é de cada parcela (conta recorrente)");
    chValorPorParcela->setToolTip("Marque para contas que se repetem com o mesmo valor, como salário ou aluguel:\n"
                                  "o valor digitado é lançado em todas as parcelas, sem dividir.");
    chValorPorParcela->setVisible(!edicao);
    form->addRow(QString(), chValorPorParcela);
    form->addRow("Intervalo", cbPeriodicidade);
    form->addRow("Observação", edObservacao);

    if (!edicao) {
        // compra avulsa / nota que já foi paga (ex.: em espécie): a conta nasce paga, sem passar pela baixa
        chJaPaga = new QCheckBox("Já foi paga (compra avulsa ou nota paga na hora)");
        cbFormaPaga = new QComboBox;
        cbFormaPaga->addItems(ContasPagar_service::formasDePagamento());
        dtPagamento = campoData(QDate::currentDate());
        dtPagamento->setMaximumDate(QDate::currentDate());
        cbOrigem = new QComboBox;
        cbOrigem->addItem("Caixa (registra uma sangria no caixa aberto)", int(ContasPagar_service::OrigemDinheiro::Caixa));
        cbOrigem->addItem("Cofre / dinheiro da loja", int(ContasPagar_service::OrigemDinheiro::Cofre));
        cbOrigem->addItem("Do bolso do dono", int(ContasPagar_service::OrigemDinheiro::Bolso));
        lblLimite = new QLabel(QStringLiteral("Acima de %1 é preciso o PIN do gerente.")
                                   .arg(dinheiro(ContasPagar_service::kLimiteSemGerente)));
        lblLimite->setStyleSheet("color: #5B6B7F;");
        form->addRow(chJaPaga);
        form->addRow("Forma de pagamento", cbFormaPaga);
        form->addRow("Data do pagamento", dtPagamento);
        form->addRow("De onde saiu o dinheiro", cbOrigem);
        form->addRow(lblLimite);
        connect(chJaPaga, &QCheckBox::toggled, this, &NovaContaDialog::atualizarModoPago);
        connect(cbFormaPaga, &QComboBox::currentTextChanged, this, &NovaContaDialog::atualizarModoPago);
        atualizarModoPago();
    }

    lblPrevia = new QLabel;
    lblPrevia->setWordWrap(true);
    lblPrevia->setStyleSheet("background: #EAF6EC; color: #107A2E; border-radius: 8px; padding: 8px 10px;");
    lblAviso = new QLabel;
    lblAviso->setWordWrap(true);
    lblAviso->setStyleSheet("color: #B91C1C;");

    auto *botoes = new QDialogButtonBox(QDialogButtonBox::Ok | QDialogButtonBox::Cancel);
    botoes->button(QDialogButtonBox::Ok)->setText(edicao ? "Salvar" : "Lançar");
    // o rótulo do botão acompanha a caixa "Já foi paga"
    if (!edicao)
        connect(chJaPaga, &QCheckBox::toggled, this, [botoes](bool paga) {
            botoes->button(QDialogButtonBox::Ok)->setText(paga ? "Lançar como paga" : "Lançar");
        });
    botoes->button(QDialogButtonBox::Cancel)->setText("Cancelar");
    connect(botoes, &QDialogButtonBox::accepted, this, &NovaContaDialog::confirmar);
    connect(botoes, &QDialogButtonBox::rejected, this, &QDialog::reject);

    auto *layout = new QVBoxLayout(this);
    layout->setContentsMargins(20, 16, 20, 16);
    layout->addWidget(lblEmpresa);
    layout->addLayout(form);
    layout->addWidget(lblPrevia);
    layout->addWidget(lblAviso);
    layout->addWidget(botoes);

    connect(spValor, &QDoubleSpinBox::valueChanged, this, &NovaContaDialog::atualizarPrevia);
    connect(dtVencimento, &QDateEdit::dateChanged, this, &NovaContaDialog::atualizarPrevia);
    connect(spParcelas, &QSpinBox::valueChanged, this, &NovaContaDialog::atualizarPrevia);
    connect(cbPeriodicidade, &QComboBox::currentIndexChanged, this, &NovaContaDialog::atualizarPrevia);
    connect(chValorPorParcela, &QCheckBox::toggled, this, &NovaContaDialog::atualizarPrevia);
    atualizarPrevia();
    edDescricao->setFocus();
}

void NovaContaDialog::marcarJaPaga(bool marcada)
{
    if (chJaPaga)
        chJaPaga->setChecked(marcada);
}

bool NovaContaDialog::jaPaga() const { return chJaPaga && chJaPaga->isChecked(); }
QString NovaContaDialog::formaPaga() const { return cbFormaPaga ? cbFormaPaga->currentText() : QString(); }

ContasPagar_service::OrigemDinheiro NovaContaDialog::origemDinheiro() const
{
    return cbOrigem ? ContasPagar_service::OrigemDinheiro(cbOrigem->currentData().toInt())
                    : ContasPagar_service::OrigemDinheiro::Caixa;
}

QDateTime NovaContaDialog::quandoPagou() const
{
    // a data escolhida com a hora atual (o pagamento de hoje fica com a hora real)
    return dtPagamento ? QDateTime(dtPagamento->date(), QTime::currentTime()) : QDateTime();
}

void NovaContaDialog::atualizarModoPago()
{
    const bool paga = jaPaga();
    cbFormaPaga->setEnabled(paga);
    dtPagamento->setEnabled(paga);
    lblLimite->setVisible(paga);
    // a origem do dinheiro só faz sentido para pagamento em Dinheiro (Pix, cartão etc. não mexem no caixa)
    const bool dinheiro = paga && cbFormaPaga->currentText() == QLatin1String("Dinheiro");
    cbOrigem->setVisible(dinheiro);
    if (auto *rotuloOrigem = formulario->labelForField(cbOrigem))
        rotuloOrigem->setVisible(dinheiro);
    // o resumo do que foi pago vira o motivo da sangria e aparece na lista: o texto do campo ajuda a preencher
    if (auto *rotulo = qobject_cast<QLabel *>(formulario->labelForField(edDescricao)))
        rotulo->setText(paga ? "O que foi pago * (resumo)" : "Descrição *");
    edDescricao->setPlaceholderText(paga ? "Ex.: Nota de farinha e fermento, Compra de gás, Conserto da balança"
                                         : "Ex.: Compra de mercadoria, Aluguel de outubro");
    // conta já paga: uma parcela só, valor total e o vencimento é o dia do pagamento
    dtVencimento->setEnabled(!paga);
    spParcelas->setEnabled(!paga);
    cbPeriodicidade->setEnabled(!paga);
    chValorPorParcela->setEnabled(!paga);
    if (paga) {
        spParcelas->setValue(1);
        chValorPorParcela->setChecked(false);
    }
}

int NovaContaDialog::parcelas() const { return spParcelas->value(); }

ContasPagar_service::Periodicidade NovaContaDialog::periodicidade() const
{
    return ContasPagar_service::Periodicidade(cbPeriodicidade->currentData().toInt());
}

ContaPagarDTO NovaContaDialog::conta() const
{
    ContaPagarDTO c;
    c.id = idConta;
    c.descricao = edDescricao->text().trimmed();
    c.fornecedor = edFornecedor->text().trimmed();
    c.categoria = cbCategoria->currentText().trimmed();
    c.documento = edDocumento->text().trimmed();
    // "valor de cada parcela": o serviço divide o total, então entregamos valor × parcelas (divide exato)
    c.valor = chValorPorParcela->isChecked() && idConta <= 0 ? qRound64(spValor->value() * 100.0) * spParcelas->value() / 100.0
                                                              : spValor->value();
    c.vencimento = dtVencimento->date().toString(Qt::ISODate);
    c.observacao = edObservacao->toPlainText().trimmed();
    return c;
}

void NovaContaDialog::atualizarPrevia()
{
    const int n = spParcelas->value();
    const bool porParcela = chValorPorParcela->isChecked();
    lblValor->setText(porParcela ? "Valor da parcela *" : "Valor total *");
    if (idConta > 0 || n <= 1 || spValor->value() <= 0) {
        lblPrevia->setVisible(false);
        return;
    }
    const QList<double> valores = ContasPagar_service::dividirValor(conta().valor, n);
    QStringList datas;
    const QDate primeiro = dtVencimento->date();
    for (int i = 0; i < qMin(n, 6); ++i) {
        QDate d = primeiro;
        switch (periodicidade()) {
        case ContasPagar_service::Periodicidade::Mensal: d = primeiro.addMonths(i); break;
        case ContasPagar_service::Periodicidade::Quinzenal: d = primeiro.addDays(15 * i); break;
        case ContasPagar_service::Periodicidade::Semanal: d = primeiro.addDays(7 * i); break;
        }
        datas << d.toString("dd/MM/yy");
    }
    QString texto = QStringLiteral("%1 parcelas de %2").arg(n).arg(dinheiro(valores.first()));
    if (!qFuzzyCompare(valores.first() + 1, valores.last() + 1))
        texto += QStringLiteral(" (a última de %1)").arg(dinheiro(valores.last()));
    texto += QStringLiteral(" — vencimentos: %1%2").arg(datas.join(", "), n > 6 ? QStringLiteral(", ...") : QString());
    lblPrevia->setText(texto);
    lblPrevia->setVisible(true);
}

void NovaContaDialog::confirmar()
{
    if (edDescricao->text().trimmed().size() < 2) {
        lblAviso->setText("Informe a descrição da conta.");
        edDescricao->setFocus();
        return;
    }
    if (spValor->value() <= 0) {
        lblAviso->setText("Informe um valor maior que zero.");
        spValor->setFocus();
        return;
    }
    accept();
}

// ---------------- BaixaContaDialog ----------------

BaixaContaDialog::BaixaContaDialog(const ContaPagarDTO &conta, QWidget *parent)
    : QDialog(parent)
{
    setWindowTitle("Baixar conta");
    setModal(true);
    setMinimumWidth(460);

    auto *resumo = new QLabel(QStringLiteral("<b>%1</b><br>%2 · vence em %3 · %4")
                                  .arg(conta.descricao.toHtmlEscaped(),
                                       conta.fornecedor.isEmpty() ? QStringLiteral("sem fornecedor")
                                                                  : conta.fornecedor.toHtmlEscaped(),
                                       conta.dataVencimento().toString("dd/MM/yyyy"), dinheiro(conta.valor)));
    resumo->setTextFormat(Qt::RichText);
    resumo->setWordWrap(true);
    resumo->setStyleSheet("background: #EAF6EC; color: #107A2E; border-radius: 8px; padding: 8px 10px;");

    spValor = campoDinheiro();
    spValor->setValue(conta.valor);
    cbForma = new QComboBox;
    cbForma->addItems(ContasPagar_service::formasDePagamento());
    dtPagamento = campoData(QDate::currentDate());
    dtPagamento->setMaximumDate(QDate::currentDate());

    auto *dica = new QLabel("Se pagou com juros ou desconto, informe o valor realmente pago.");
    dica->setStyleSheet("color: #5B6B7F;");

    auto *form = new QFormLayout;
    form->addRow("Valor pago", spValor);
    form->addRow("Forma de pagamento", cbForma);
    form->addRow("Data do pagamento", dtPagamento);

    auto *botoes = new QDialogButtonBox(QDialogButtonBox::Ok | QDialogButtonBox::Cancel);
    botoes->button(QDialogButtonBox::Ok)->setText("Confirmar pagamento");
    botoes->button(QDialogButtonBox::Ok)->setIcon(Icones::icone("check", QColor(Qt::white), 18));
    botoes->button(QDialogButtonBox::Cancel)->setText("Cancelar");
    connect(botoes, &QDialogButtonBox::accepted, this, [this]() {
        if (spValor->value() > 0)
            accept();
    });
    connect(botoes, &QDialogButtonBox::rejected, this, &QDialog::reject);

    auto *layout = new QVBoxLayout(this);
    layout->setContentsMargins(20, 16, 20, 16);
    layout->addWidget(resumo);
    layout->addLayout(form);
    layout->addWidget(dica);
    layout->addWidget(botoes);
    spValor->setFocus();
    spValor->selectAll();
}

double BaixaContaDialog::valorPago() const { return spValor->value(); }
QString BaixaContaDialog::forma() const { return cbForma->currentText(); }

QDateTime BaixaContaDialog::quando() const
{
    // a data escolhida com a hora atual (a baixa de hoje fica com a hora real)
    return QDateTime(dtPagamento->date(), QTime::currentTime());
}
