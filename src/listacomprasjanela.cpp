#include "listacomprasjanela.h"
#include "infra/apppath_service.h"
#include "services/Produto_service.h"
#include "services/config_service.h"
#include "services/escposprinter_service.h"
#include "util/escposcomandos.h"
#include <QCompleter>
#include <QDateTime>
#include <QDoubleSpinBox>
#include <QHBoxLayout>
#include <QHeaderView>
#include <QLabel>
#include <QLineEdit>
#include <QMessageBox>
#include <QPushButton>
#include <QSettings>
#include <QTableWidget>
#include <QVBoxLayout>

namespace {
constexpr int LarguraCupom = 42;
const char *kChave = "listaCompras/itens";

QByteArray linha(const QString &texto)
{
    return texto.toLocal8Bit() + '\n';
}
}

ListaComprasJanela::ListaComprasJanela(QWidget *parent)
    : QDialog(parent)
{
    setWindowTitle(QStringLiteral("Lista de compras"));
    resize(640, 520);

    auto *layout = new QVBoxLayout(this);
    layout->addWidget(new QLabel(QStringLiteral("Digite o produto e aperte Enter. Vale também um item que não está cadastrado."), this));

    auto *entrada = new QHBoxLayout;
    ledProduto = new QLineEdit(this);
    ledProduto->setPlaceholderText(QStringLiteral("Produto"));
    Produto_service produtos;
    QStringList nomes;
    for (const ProdutoDTO &p : produtos.listarParaEtiquetas(false))
        nomes << p.descricao.simplified();
    auto *completar = new QCompleter(nomes, this);
    completar->setCaseSensitivity(Qt::CaseInsensitive);
    completar->setFilterMode(Qt::MatchContains);
    ledProduto->setCompleter(completar);
    spinQtd = new QDoubleSpinBox(this);
    spinQtd->setRange(0.001, 99999);
    spinQtd->setDecimals(3);
    spinQtd->setValue(1);
    auto *btnAdicionar = new QPushButton(QStringLiteral("Adicionar"), this);
    entrada->addWidget(ledProduto, 1);
    entrada->addWidget(new QLabel(QStringLiteral("Qtd:"), this));
    entrada->addWidget(spinQtd);
    entrada->addWidget(btnAdicionar);
    layout->addLayout(entrada);

    tabela = new QTableWidget(0, 2, this);
    tabela->setHorizontalHeaderLabels({QStringLiteral("Produto"), QStringLiteral("Qtd")});
    tabela->horizontalHeader()->setSectionResizeMode(0, QHeaderView::Stretch);
    tabela->setSelectionBehavior(QAbstractItemView::SelectRows);
    tabela->setEditTriggers(QAbstractItemView::NoEditTriggers);
    layout->addWidget(tabela, 1);

    auto *botoes = new QHBoxLayout;
    auto *btnRemover = new QPushButton(QStringLiteral("Remover item"), this);
    auto *btnLimpar = new QPushButton(QStringLiteral("Limpar lista"), this);
    auto *btnImprimir = new QPushButton(QStringLiteral("Imprimir lista"), this);
    botoes->addWidget(btnRemover);
    botoes->addWidget(btnLimpar);
    botoes->addStretch();
    botoes->addWidget(btnImprimir);
    layout->addLayout(botoes);

    // Enter só adiciona: nenhum botão vira o padrão da janela
    for (QPushButton *b : {btnAdicionar, btnRemover, btnLimpar, btnImprimir})
        b->setAutoDefault(false);

    connect(ledProduto, &QLineEdit::returnPressed, this, [this]() { adicionar(); });
    connect(btnAdicionar, &QPushButton::clicked, this, [this]() { adicionar(); });
    connect(btnRemover, &QPushButton::clicked, this, [this]() {
        if (tabela->currentRow() >= 0) {
            tabela->removeRow(tabela->currentRow());
            salvar();
        }
    });
    connect(btnLimpar, &QPushButton::clicked, this, [this]() {
        if (tabela->rowCount() == 0
            || QMessageBox::question(this, QStringLiteral("Lista de compras"), QStringLiteral("Apagar todos os itens da lista?"),
                                     QMessageBox::Yes | QMessageBox::No, QMessageBox::No) != QMessageBox::Yes)
            return;
        tabela->setRowCount(0);
        salvar();
    });
    connect(btnImprimir, &QPushButton::clicked, this, [this]() { imprimir(); });

    // itens guardados: "quantidade<TAB>nome"
    for (const QString &item : QSettings(AppPath_service::configPath(), QSettings::IniFormat).value(kChave).toStringList())
        incluirLinha(item.section('\t', 1), item.section('\t', 0, 0).toDouble());
    ledProduto->setFocus();
}

void ListaComprasJanela::adicionar()
{
    const QString nome = ledProduto->text().simplified();
    if (nome.isEmpty())
        return;
    incluirLinha(nome, spinQtd->value());
    salvar();
    spinQtd->setValue(1);
    ledProduto->clear();
    ledProduto->setFocus();
}

void ListaComprasJanela::incluirLinha(const QString &nome, double quantidade)
{
    const int r = tabela->rowCount();
    tabela->insertRow(r);
    tabela->setItem(r, 0, new QTableWidgetItem(nome));
    // 'g' evita "1,000" para quantidades inteiras
    auto *qtd = new QTableWidgetItem(QString::number(quantidade, 'g', 8).replace('.', ','));
    qtd->setData(Qt::UserRole, quantidade);
    tabela->setItem(r, 1, qtd);
}

void ListaComprasJanela::salvar() const
{
    QStringList itens;
    for (int r = 0; r < tabela->rowCount(); ++r)
        itens << QString::number(tabela->item(r, 1)->data(Qt::UserRole).toDouble()) + '\t' + tabela->item(r, 0)->text();
    QSettings(AppPath_service::configPath(), QSettings::IniFormat).setValue(kChave, itens);
}

void ListaComprasJanela::imprimir()
{
    if (tabela->rowCount() == 0) {
        QMessageBox::information(this, QStringLiteral("Lista de compras"), QStringLiteral("A lista está vazia."));
        return;
    }
    Config_service config;
    const QString impressora = config.carregarTudo().impressoraNomeDispositivo.trimmed();
    if (impressora.isEmpty()) {
        QMessageBox::warning(this, QStringLiteral("Impressora"),
                             QStringLiteral("Nenhuma impressora térmica selecionada. Escolha em Configurações."));
        return;
    }

    QByteArray dados;
    dados += EscPosComandos::inicializar();
    dados += QByteArray("\x1B\x74\x10", 3);
    dados += EscPosComandos::alinharCentro();
    dados += EscPosComandos::bold(true);
    dados += linha(QStringLiteral("LISTA DE COMPRAS"));
    dados += EscPosComandos::bold(false);
    dados += linha(QDateTime::currentDateTime().toString(QStringLiteral("dd/MM/yyyy HH:mm")));
    dados += EscPosComandos::alinharEsquerda();
    dados += linha(QString(LarguraCupom, QLatin1Char('=')));
    for (int r = 0; r < tabela->rowCount(); ++r) {
        // "[ ] 2 x NOME", quebrando o nome comprido em mais de uma linha
        QString texto = QStringLiteral("[ ] ") + tabela->item(r, 1)->text() + QStringLiteral(" x ") + tabela->item(r, 0)->text();
        dados += linha(texto.left(LarguraCupom));
        for (int i = LarguraCupom; i < texto.size(); i += LarguraCupom - 4)
            dados += linha(QStringLiteral("    ") + texto.mid(i, LarguraCupom - 4));
    }
    dados += linha(QString(LarguraCupom, QLatin1Char('=')));
    dados += EscPosComandos::feed(4);
    dados += EscPosComandos::cortar();

    EscPosPrinter_service impressoraServ;
    const auto resultado = impressoraServ.imprimirRaw(impressora, dados);
    if (!resultado.ok)
        QMessageBox::warning(this, QStringLiteral("Impressora"),
                             resultado.msg.isEmpty() ? QStringLiteral("Não foi possível imprimir a lista.") : resultado.msg);
}
