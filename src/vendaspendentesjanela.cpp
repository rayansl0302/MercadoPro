#include "vendaspendentesjanela.h"

#include <QDateTime>
#include <QHBoxLayout>
#include <QHeaderView>
#include <QLabel>
#include <QLineEdit>
#include <QLocale>
#include <QPushButton>
#include <QTableWidget>
#include <QVBoxLayout>

#include "infra/empresaativa.h"
#include "pagamentoaprazo.h"
#include "repository/contasreceber_repository.h"
#include "services/vendas_service.h"

namespace {
QString dinheiro(double v)
{
    return QLocale(QLocale::Portuguese, QLocale::Brazil).toCurrencyString(v, "R$ ");
}
}

VendasPendentesJanela::VendasPendentesJanela(QWidget *parent)
    : QDialog(parent)
{
    setWindowTitle(QStringLiteral("Vendas pendentes"));
    resize(820, 520);

    auto *layout = new QVBoxLayout(this);
    edtBusca = new QLineEdit(this);
    edtBusca->setPlaceholderText(QStringLiteral("Buscar pelo nome do cliente..."));
    layout->addWidget(edtBusca);

    tabela = new QTableWidget(0, 5, this);
    tabela->setHorizontalHeaderLabels({QStringLiteral("Venda"), QStringLiteral("Cliente"), QStringLiteral("Data"),
                                       QStringLiteral("Total"), QStringLiteral("Falta pagar")});
    tabela->setEditTriggers(QAbstractItemView::NoEditTriggers);
    tabela->setSelectionBehavior(QAbstractItemView::SelectRows);
    tabela->setSelectionMode(QAbstractItemView::SingleSelection);
    tabela->verticalHeader()->setVisible(false);
    tabela->horizontalHeader()->setSectionResizeMode(1, QHeaderView::Stretch);
    tabela->setColumnWidth(0, 80);
    tabela->setColumnWidth(2, 150);
    tabela->setColumnWidth(3, 110);
    tabela->setColumnWidth(4, 110);
    layout->addWidget(tabela);

    auto *rodape = new QHBoxLayout;
    lblTotal = new QLabel(this);
    lblTotal->setStyleSheet("font-weight: bold;");
    btnConfirmar = new QPushButton(QStringLiteral("Confirmar pagamento"), this);
    auto *btnFechar = new QPushButton(QStringLiteral("Fechar"), this);
    btnFechar->setAutoDefault(false);
    rodape->addWidget(lblTotal);
    rodape->addStretch();
    rodape->addWidget(btnConfirmar);
    rodape->addWidget(btnFechar);
    layout->addLayout(rodape);

    connect(edtBusca, &QLineEdit::textChanged, this, [this]() { filtrar(); });
    connect(tabela, &QTableWidget::itemDoubleClicked, this, [this]() { confirmarPagamento(); });
    connect(btnConfirmar, &QPushButton::clicked, this, [this]() { confirmarPagamento(); });
    connect(btnFechar, &QPushButton::clicked, this, &QDialog::reject);

    atualizar();
}

void VendasPendentesJanela::atualizar()
{
    ContasReceber_repository repo;
    vendas = repo.listarVendasPendentes(EmpresaAtiva::id());

    tabela->setRowCount(vendas.size());
    for (int i = 0; i < vendas.size(); ++i) {
        const VendaPrazoAbertaDTO &v = vendas.at(i);
        const QDateTime data = QDateTime::fromString(v.dataHora, "yyyy-MM-dd hh:mm:ss");
        const QStringList colunas{QString::number(v.idVenda), v.cliente,
                                  data.isValid() ? data.toString("dd/MM/yyyy hh:mm") : v.dataHora,
                                  dinheiro(v.valorFinal), dinheiro(v.saldo)};
        for (int c = 0; c < colunas.size(); ++c)
            tabela->setItem(i, c, new QTableWidgetItem(colunas.at(c)));
    }
    if (!vendas.isEmpty())
        tabela->selectRow(0);
    filtrar();
}

void VendasPendentesJanela::filtrar()
{
    const QString busca = edtBusca->text().trimmed();
    double total = 0;
    int quantas = 0;
    for (int i = 0; i < vendas.size(); ++i) {
        const bool mostra = busca.isEmpty() || vendas.at(i).cliente.contains(busca, Qt::CaseInsensitive);
        tabela->setRowHidden(i, !mostra);
        if (mostra) {
            total += vendas.at(i).saldo;
            ++quantas;
        }
    }
    lblTotal->setText(QStringLiteral("%1 pendente(s) · %2").arg(quantas).arg(dinheiro(total)));
    btnConfirmar->setEnabled(quantas > 0);
}

void VendasPendentesJanela::confirmarPagamento()
{
    const int linha = tabela->currentRow();
    if (linha < 0 || linha >= vendas.size() || tabela->isRowHidden(linha))
        return;
    const VendaPrazoAbertaDTO v = vendas.at(linha);

    const QLocale ptBR(QLocale::Portuguese, QLocale::Brazil);
    auto *pagamento = new pagamentoAPrazo(QString::number(v.idVenda), ptBR.toString(v.saldo, 'f', 2), v.cliente,
                                          QDateTime::currentDateTime().toString("yyyy-MM-dd hh:mm:ss"));
    pagamento->setAttribute(Qt::WA_DeleteOnClose);
    pagamento->setWindowModality(Qt::ApplicationModal);
    connect(pagamento, &pagamentoAPrazo::pagamentoPrazoConcluido, this, [this, id = v.idVenda]() {
        // o pagamento é do saldo inteiro: a venda deixa de ser pendente
        Vendas_service vendaServ;
        vendaServ.atualizarEstaPago(id, true);
        atualizar();
    });
    pagamento->show();
}
