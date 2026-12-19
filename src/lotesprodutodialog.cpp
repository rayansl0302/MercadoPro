#include "lotesprodutodialog.h"

#include <algorithm>
#include <QColor>
#include <QDateEdit>
#include <QDialogButtonBox>
#include <QDoubleSpinBox>
#include <QFormLayout>
#include <QHBoxLayout>
#include <QHeaderView>
#include <QLabel>
#include <QLineEdit>
#include <QLocale>
#include <QMessageBox>
#include <QPushButton>
#include <QTableWidget>
#include <QVBoxLayout>

namespace {
QLocale ptBR() { return QLocale(QLocale::Portuguese, QLocale::Brazil); }
enum Coluna { Validade, Situacao, Chegou, Resta, Obs, kColunas };

QString situacao(int dias)
{
    if (dias < 0)
        return QStringLiteral("VENCIDO há %1 dia(s)").arg(-dias);
    if (dias == 0)
        return QStringLiteral("Vence HOJE");
    return QStringLiteral("Vence em %1 dia(s)").arg(dias);
}
}

LotesProdutoDialog::LotesProdutoDialog(qlonglong idProduto, const QString &descricao, QWidget *parent)
    : QDialog(parent)
    , idProduto_(idProduto)
{
    setWindowTitle("Validades do produto");
    setModal(true);
    setMinimumWidth(640);

    auto *titulo = new QLabel(QStringLiteral("<b>%1</b><br>Registre a validade de cada lote que chegar. "
                                             "O que chegou primeiro é considerado o primeiro a sair.")
                                  .arg(descricao.toHtmlEscaped()));
    titulo->setTextFormat(Qt::RichText);
    titulo->setWordWrap(true);

    validade_ = new QDateEdit;
    validade_->setCalendarPopup(true);
    validade_->setDisplayFormat("dd/MM/yyyy");
    validade_->setLocale(ptBR());
    // a validade nunca vem preenchida: o operador precisa digitar a do lote (um erro aqui é o biscoito vencendo sem aviso)
    validade_->setMinimumDate(QDate::currentDate().addYears(-2));
    validade_->setSpecialValueText("— informe a validade —");
    validade_->setDate(validade_->minimumDate());
    quantidade_ = new QDoubleSpinBox;
    quantidade_->setLocale(ptBR());
    quantidade_->setDecimals(3);
    quantidade_->setRange(0.0, 9999999.0);
    quantidade_->setGroupSeparatorShown(true);
    observacao_ = new QLineEdit;
    observacao_->setPlaceholderText("Nº do lote ou fornecedor (opcional)");

    auto *btnAdicionar = new QPushButton("Adicionar lote");
    btnAdicionar->setDefault(true);
    connect(btnAdicionar, &QPushButton::clicked, this, &LotesProdutoDialog::adicionar);

    auto *form = new QFormLayout;
    form->addRow("Validade do lote *", validade_);
    form->addRow("Quantidade que chegou *", quantidade_);
    form->addRow("Observação", observacao_);

    lblAviso_ = new QLabel;
    lblAviso_->setWordWrap(true);
    lblAviso_->setStyleSheet("color: #B91C1C;");

    tabela_ = new QTableWidget(0, kColunas);
    tabela_->setHorizontalHeaderLabels({"Validade", "Situação", "Chegou", "Resta (estimado)", "Observação"});
    tabela_->horizontalHeader()->setSectionResizeMode(QHeaderView::Stretch);
    tabela_->horizontalHeader()->setSectionResizeMode(Obs, QHeaderView::Stretch);
    tabela_->setSelectionBehavior(QAbstractItemView::SelectRows);
    tabela_->setSelectionMode(QAbstractItemView::SingleSelection);
    tabela_->setEditTriggers(QAbstractItemView::NoEditTriggers);
    tabela_->verticalHeader()->setVisible(false);
    tabela_->setMinimumHeight(180);

    auto *btnRemover = new QPushButton("Remover lote selecionado");
    connect(btnRemover, &QPushButton::clicked, this, &LotesProdutoDialog::removerSelecionado);
    auto *botoes = new QDialogButtonBox(QDialogButtonBox::Close);
    botoes->button(QDialogButtonBox::Close)->setText("Fechar");
    connect(botoes, &QDialogButtonBox::rejected, this, &QDialog::accept);
    connect(botoes, &QDialogButtonBox::accepted, this, &QDialog::accept);

    auto *rodape = new QHBoxLayout;
    rodape->addWidget(btnRemover);
    rodape->addStretch(1);
    rodape->addWidget(botoes);

    auto *layout = new QVBoxLayout(this);
    layout->setContentsMargins(20, 16, 20, 16);
    layout->addWidget(titulo);
    layout->addLayout(form);
    layout->addWidget(btnAdicionar, 0, Qt::AlignLeft);
    layout->addWidget(lblAviso_);
    layout->addWidget(tabela_);
    layout->addLayout(rodape);

    carregar();
}

void LotesProdutoDialog::sugerirQuantidade(double quantidade)
{
    quantidade_->setValue(quantidade);
    validade_->setFocus();
}

void LotesProdutoDialog::carregar()
{
    const QList<LoteDTO> lotes = servico_.lotesDoProduto(idProduto_);
    tabela_->setRowCount(0);
    // mais urgente primeiro
    QList<LoteDTO> ordenados = lotes;
    std::sort(ordenados.begin(), ordenados.end(), [](const LoteDTO &a, const LoteDTO &b) { return a.validade < b.validade; });
    for (const LoteDTO &l : ordenados) {
        const int r = tabela_->rowCount();
        tabela_->insertRow(r);
        const int dias = l.dias();
        auto *itValidade = new QTableWidgetItem(l.dataValidade().toString("dd/MM/yyyy"));
        itValidade->setData(Qt::UserRole, l.id);
        tabela_->setItem(r, Validade, itValidade);
        auto *itSit = new QTableWidgetItem(l.restante > 0.0001 ? situacao(dias) : QStringLiteral("já vendido"));
        if (l.restante > 0.0001 && dias < 0)
            itSit->setForeground(QColor("#B91C1C"));
        else if (l.restante > 0.0001 && dias <= 30)
            itSit->setForeground(QColor("#B45309"));
        tabela_->setItem(r, Situacao, itSit);
        tabela_->setItem(r, Chegou, new QTableWidgetItem(ptBR().toString(l.quantidade, 'g', 10)));
        tabela_->setItem(r, Resta, new QTableWidgetItem(ptBR().toString(l.restante, 'g', 10)));
        tabela_->setItem(r, Obs, new QTableWidgetItem(l.observacao));
    }
}

void LotesProdutoDialog::adicionar()
{
    lblAviso_->clear();
    if (validade_->date() == validade_->minimumDate()) {
        lblAviso_->setText("Informe a validade do lote.");
        validade_->setFocus();
        return;
    }
    const auto r = servico_.registrar(idProduto_, validade_->date(), quantidade_->value(), observacao_->text());
    if (!r.ok) {
        lblAviso_->setText(r.msg);
        return;
    }
    registrou_ = true;
    validade_->setDate(validade_->minimumDate());
    quantidade_->setValue(0);
    observacao_->clear();
    carregar();
    validade_->setFocus();
}

void LotesProdutoDialog::removerSelecionado()
{
    const int linha = tabela_->currentRow();
    if (linha < 0)
        return;
    const qlonglong id = tabela_->item(linha, Validade)->data(Qt::UserRole).toLongLong();
    const auto resp = QMessageBox::question(this, "Remover lote",
        QStringLiteral("Remover o lote com validade %1?\nIsso só apaga o registro da validade; o estoque não muda.")
            .arg(tabela_->item(linha, Validade)->text()),
        QMessageBox::Yes | QMessageBox::No, QMessageBox::No);
    if (resp != QMessageBox::Yes)
        return;
    const auto r = servico_.remover(id);
    if (!r.ok) {
        QMessageBox::warning(this, "Remover lote", r.msg);
        return;
    }
    registrou_ = true;
    carregar();
}
