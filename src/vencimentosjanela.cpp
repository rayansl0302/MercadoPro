#include "vencimentosjanela.h"
#include "lotesprodutodialog.h"
#include "services/saidausoproprio_service.h"
#include "services/sessao_service.h"

#include <QColor>
#include <QComboBox>
#include <QHBoxLayout>
#include <QHeaderView>
#include <QLabel>
#include <QLocale>
#include <QMessageBox>
#include <QPushButton>
#include <QTableWidget>
#include <QVBoxLayout>

namespace {
QLocale ptBR() { return QLocale(QLocale::Portuguese, QLocale::Brazil); }
QString dinheiro(double v) { return ptBR().toCurrencyString(v, "R$ "); }
enum Coluna { Produto, Validade, Situacao, Resta, Custo, Obs, kColunas };
constexpr int kSoVencidos = -1000;   // valor do combo: só lotes já vencidos (-1 = todos os lotes com saldo)
}

VencimentosJanela::VencimentosJanela(QWidget *parent)
    : QDialog(parent)
{
    setWindowTitle("Vencimentos");
    setModal(true);
    setMinimumSize(860, 520);

    auto *titulo = new QLabel("<b>Validades</b><br>Lotes que já venceram ou vencem no prazo escolhido. "
                              "O que resta de cada lote é estimado pelo estoque atual (o que chegou primeiro sai primeiro).");
    titulo->setTextFormat(Qt::RichText);
    titulo->setWordWrap(true);

    cbPrazo_ = new QComboBox;
    cbPrazo_->addItem("Já vencidos", kSoVencidos);
    cbPrazo_->addItem("Vencidos e que vencem em 7 dias", 7);
    cbPrazo_->addItem("Vencidos e que vencem em 15 dias", 15);
    cbPrazo_->addItem("Vencidos e que vencem em 30 dias", 30);
    cbPrazo_->addItem("Vencidos e que vencem em 60 dias", 60);
    cbPrazo_->addItem("Vencidos e que vencem em 90 dias", 90);
    cbPrazo_->addItem("Todos os lotes com saldo", -1);
    cbPrazo_->setCurrentIndex(3);
    connect(cbPrazo_, &QComboBox::currentIndexChanged, this, &VencimentosJanela::carregar);

    tabela_ = new QTableWidget(0, kColunas);
    tabela_->setHorizontalHeaderLabels({"Produto", "Validade", "Situação", "Resta (est.)", "Custo parado", "Observação"});
    tabela_->horizontalHeader()->setSectionResizeMode(QHeaderView::ResizeToContents);
    tabela_->horizontalHeader()->setSectionResizeMode(Produto, QHeaderView::Stretch);
    tabela_->setSelectionBehavior(QAbstractItemView::SelectRows);
    tabela_->setSelectionMode(QAbstractItemView::SingleSelection);
    tabela_->setEditTriggers(QAbstractItemView::NoEditTriggers);
    tabela_->verticalHeader()->setVisible(false);
    connect(tabela_, &QTableWidget::itemSelectionChanged, this, [this]() {
        const bool tem = tabela_->currentRow() >= 0;
        btnBaixa_->setEnabled(tem);
        btnLotes_->setEnabled(tem);
    });
    connect(tabela_, &QTableWidget::cellDoubleClicked, this, [this]() { abrirLotes(); });

    lblTotal_ = new QLabel;
    lblTotal_->setStyleSheet("font-weight: 700;");

    btnBaixa_ = new QPushButton("Dar baixa (vencido / estragado)");
    btnBaixa_->setToolTip("Tira a quantidade que resta do estoque, registra a perda e remove o lote.");
    btnLotes_ = new QPushButton("Ver os lotes do produto...");
    btnBaixa_->setEnabled(false);
    btnLotes_->setEnabled(false);
    auto *btnFechar = new QPushButton("Fechar");
    connect(btnBaixa_, &QPushButton::clicked, this, &VencimentosJanela::darBaixa);
    connect(btnLotes_, &QPushButton::clicked, this, &VencimentosJanela::abrirLotes);
    connect(btnFechar, &QPushButton::clicked, this, &QDialog::accept);

    auto *acoes = new QHBoxLayout;
    acoes->addWidget(btnBaixa_);
    acoes->addWidget(btnLotes_);
    acoes->addStretch(1);
    acoes->addWidget(btnFechar);

    auto *layout = new QVBoxLayout(this);
    layout->setContentsMargins(20, 16, 20, 16);
    layout->addWidget(titulo);
    layout->addWidget(cbPrazo_);
    layout->addWidget(tabela_, 1);
    layout->addWidget(lblTotal_);
    layout->addLayout(acoes);

    carregar();
}

void VencimentosJanela::carregar()
{
    const int escolha = cbPrazo_->currentData().toInt();
    // "Já vencidos": busca até hoje e descarta o que vence hoje ou depois
    const QList<VencimentoDTO> todos = servico_.vencimentos(escolha == kSoVencidos ? 0 : escolha);
    itens_.clear();
    for (const VencimentoDTO &v : todos) {
        if (escolha == kSoVencidos && v.lote.dias() >= 0)
            continue;
        itens_.append(v);
    }

    tabela_->setRowCount(0);
    double custo = 0;
    for (const VencimentoDTO &v : itens_) {
        const int r = tabela_->rowCount();
        tabela_->insertRow(r);
        const int dias = v.lote.dias();
        tabela_->setItem(r, Produto, new QTableWidgetItem(v.descricaoProduto));
        tabela_->setItem(r, Validade, new QTableWidgetItem(v.lote.dataValidade().toString("dd/MM/yyyy")));
        QString sit = dias < 0 ? QStringLiteral("VENCIDO há %1 dia(s)").arg(-dias)
                    : dias == 0 ? QStringLiteral("Vence HOJE")
                                : QStringLiteral("Vence em %1 dia(s)").arg(dias);
        auto *itSit = new QTableWidgetItem(sit);
        itSit->setForeground(QColor(dias < 0 ? "#B91C1C" : dias <= 7 ? "#B45309" : "#374151"));
        tabela_->setItem(r, Situacao, itSit);
        tabela_->setItem(r, Resta, new QTableWidgetItem(ptBR().toString(v.lote.restante, 'g', 10)));
        tabela_->setItem(r, Custo, new QTableWidgetItem(dinheiro(v.valorCusto())));
        tabela_->setItem(r, Obs, new QTableWidgetItem(v.lote.observacao));
        custo += v.valorCusto();
    }
    lblTotal_->setText(itens_.isEmpty() ? QStringLiteral("Nada neste prazo.")
                                        : QStringLiteral("%1 lote(s) · %2 em custo").arg(itens_.size()).arg(dinheiro(custo)));
    btnBaixa_->setEnabled(false);
    btnLotes_->setEnabled(false);
}

VencimentoDTO VencimentosJanela::selecionado() const
{
    const int r = tabela_->currentRow();
    return r >= 0 && r < itens_.size() ? itens_.at(r) : VencimentoDTO();
}

void VencimentosJanela::darBaixa()
{
    const VencimentoDTO v = selecionado();
    if (v.lote.id <= 0)
        return;
    const auto resp = QMessageBox::question(this, "Dar baixa",
        QStringLiteral("Dar baixa de %1 de \"%2\" (validade %3)?\nA quantidade sai do estoque como \"Vencido / estragado\" "
                       "(%4 em custo) e o lote é removido.")
            .arg(ptBR().toString(v.lote.restante, 'g', 10), v.descricaoProduto,
                 v.lote.dataValidade().toString("dd/MM/yyyy"), dinheiro(v.valorCusto())),
        QMessageBox::Yes | QMessageBox::No, QMessageBox::No);
    if (resp != QMessageBox::Yes)
        return;

    Sessao_service *sessao = Sessao_service::instancia();
    SaidaUsoProprio_service saidas;
    const auto r = saidas.registrar(v.lote.idProduto, v.lote.restante, QStringLiteral("Vencido / estragado"),
                                    QStringLiteral("Validade %1").arg(v.lote.dataValidade().toString("dd/MM/yyyy")),
                                    sessao->idOperador(), sessao->nomeOperador());
    if (!r.ok) {
        QMessageBox::warning(this, "Dar baixa", r.msg);
        return;
    }
    const auto rm = servico_.remover(v.lote.id);
    if (!rm.ok)
        QMessageBox::warning(this, "Dar baixa", "A baixa foi feita, mas não consegui remover o lote: " + rm.msg);
    carregar();
}

void VencimentosJanela::abrirLotes()
{
    const VencimentoDTO v = selecionado();
    if (v.lote.id <= 0)
        return;
    LotesProdutoDialog dlg(v.lote.idProduto, v.descricaoProduto, this);
    dlg.exec();
    carregar();
}
