#include "promocaovolumedialog.h"

#include "dto/Produto_dto.h"
#include "services/Produto_service.h"
#include "services/precotaxa_service.h"

#include <QDialogButtonBox>
#include <QHBoxLayout>
#include <QHeaderView>
#include <QLabel>
#include <QLineEdit>
#include <QListWidget>
#include <QLocale>
#include <QMessageBox>
#include <QPushButton>
#include <QSpinBox>
#include <QTableWidget>
#include <QVBoxLayout>

namespace {
const QLocale ptBR(QLocale::Portuguese, QLocale::Brazil);

QString reais(double v) { return ptBR.toString(v, 'f', 2); }

// "15", "15,00", "R$ 1.234,50" -> número; NaN se não for número
double lerPreco(QString t)
{
    t.remove(QStringLiteral("R$")).remove(' ');
    if (t.contains(','))
        t.remove('.').replace(',', '.');
    bool ok = false;
    const double v = t.toDouble(&ok);
    return ok ? v : qQNaN();
}

// Formulário do combo: escolhe o produto (ou vem fixo na alteração), a quantidade do grupo e o preço do grupo.
class FormVolume : public QDialog
{
public:
    FormVolume(QWidget *parent, const QList<ProdutoDTO> &candidatos, const PromocaoVolumeDTO *existente)
        : QDialog(parent), lista(candidatos)
    {
        setWindowTitle(existente ? QStringLiteral("Alterar promoção por volume") : QStringLiteral("Nova promoção por volume"));
        resize(520, existente ? 320 : 560);
        auto *lay = new QVBoxLayout(this);

        if (existente) {
            idFixo = existente->idProduto;
            unitario = existente->precoUnitario;
            auto *nome = new QLabel(QStringLiteral("<b>%1</b>").arg(existente->descricao.toHtmlEscaped()), this);
            nome->setWordWrap(true);
            lay->addWidget(nome);
        } else {
            busca = new QLineEdit(this);
            busca->setPlaceholderText(QStringLiteral("Buscar produto por nome ou código de barras..."));
            busca->setClearButtonEnabled(true);
            lay->addWidget(busca);
            lw = new QListWidget(this);
            for (int i = 0; i < lista.size(); ++i) {
                auto *it = new QListWidgetItem(QStringLiteral("%1   —   R$ %2").arg(lista.at(i).descricao, reais(PrecoTaxa::comTaxa(lista.at(i).preco))), lw);
                it->setData(Qt::UserRole, i);
                it->setData(Qt::UserRole + 1, (lista.at(i).descricao + ' ' + lista.at(i).codigoBarras).toLower());
            }
            lay->addWidget(lw, 1);
            connect(busca, &QLineEdit::textChanged, this, [this](const QString &t) {
                const QString termo = t.trimmed().toLower();
                for (int i = 0; i < lw->count(); ++i)
                    lw->item(i)->setHidden(!termo.isEmpty() && !lw->item(i)->data(Qt::UserRole + 1).toString().contains(termo));
            });
            connect(lw, &QListWidget::currentRowChanged, this, [this]() { atualizar(); });
        }

        info = new QLabel(this);
        info->setWordWrap(true);
        lay->addWidget(info);

        auto *linha = new QHBoxLayout;
        linha->addWidget(new QLabel(QStringLiteral("A cada"), this));
        qtd = new QSpinBox(this);
        qtd->setRange(2, 999);
        qtd->setValue(existente ? existente->quantidade : 3);
        linha->addWidget(qtd);
        linha->addWidget(new QLabel(QStringLiteral("unidades, o grupo custa R$"), this));
        preco = new QLineEdit(this);
        preco->setPlaceholderText(QStringLiteral("Ex.: 15,00"));
        if (existente)
            preco->setText(reais(existente->precoCombo));
        linha->addWidget(preco, 1);
        lay->addLayout(linha);

        resumo = new QLabel(this);
        resumo->setWordWrap(true);
        lay->addWidget(resumo);

        auto *botoes = new QDialogButtonBox(QDialogButtonBox::Ok | QDialogButtonBox::Cancel, this);
        botoes->button(QDialogButtonBox::Ok)->setText(QStringLiteral("Salvar"));
        botoes->button(QDialogButtonBox::Cancel)->setText(QStringLiteral("Cancelar"));
        lay->addWidget(botoes);
        connect(botoes, &QDialogButtonBox::rejected, this, &QDialog::reject);
        connect(botoes, &QDialogButtonBox::accepted, this, [this]() { confirmar(); });
        connect(preco, &QLineEdit::textChanged, this, [this]() { atualizar(); });
        connect(qtd, QOverload<int>::of(&QSpinBox::valueChanged), this, [this]() { atualizar(); });
        atualizar();
    }

    qlonglong produtoId = 0;
    int quantidade = 0;
    double precoCombo = 0;

private:
    void atualizar()
    {
        if (idFixo == 0) {
            if (!lw->currentItem()) {
                unitario = 0;
                info->setText(QStringLiteral("Escolha o produto na lista."));
            } else {
                const ProdutoDTO &p = lista.at(lw->currentItem()->data(Qt::UserRole).toInt());
                unitario = PrecoTaxa::comTaxa(p.preco);
                info->setText(QStringLiteral("Preço normal na gôndola: <b>R$ %1</b> cada").arg(reais(unitario)));
            }
        } else {
            info->setText(QStringLiteral("Preço normal na gôndola: <b>R$ %1</b> cada").arg(reais(unitario)));
        }
        const double combo = lerPreco(preco->text());
        if (unitario <= 0 || qIsNaN(combo) || combo <= 0) {
            resumo->setText(QString());
            return;
        }
        const int n = qtd->value();
        const double avulso = n * unitario;
        resumo->setText(combo >= avulso - 0.004
            ? QStringLiteral("<span style='color:#B91C1C'>O combo precisa sair mais barato que levar %1 avulsos (R$ %2).</span>").arg(n).arg(reais(avulso))
            : QStringLiteral("Levando %1: <b>R$ %2</b> (economiza R$ %3, R$ %4 cada). Levando %5, paga o combo + %6 no preço normal; 1 ou %7 unidade(s) saem sem desconto.")
                  .arg(n).arg(reais(combo), reais(avulso - combo), reais(combo / n)).arg(n + 1).arg(1).arg(n - 1));
    }

    void confirmar()
    {
        qlonglong id = idFixo;
        if (id == 0) {
            if (!lw->currentItem()) {
                QMessageBox::information(this, windowTitle(), QStringLiteral("Escolha o produto."));
                return;
            }
            id = lista.at(lw->currentItem()->data(Qt::UserRole).toInt()).id;
        }
        const double combo = lerPreco(preco->text());
        if (qIsNaN(combo) || combo <= 0) {
            QMessageBox::information(this, windowTitle(), QStringLiteral("Informe o preço do grupo."));
            return;
        }
        produtoId = id;
        quantidade = qtd->value();
        precoCombo = combo;
        accept();
    }

    QList<ProdutoDTO> lista;
    qlonglong idFixo = 0;
    double unitario = 0;
    QLineEdit *busca = nullptr;
    QListWidget *lw = nullptr;
    QLabel *info = nullptr;
    QSpinBox *qtd = nullptr;
    QLineEdit *preco = nullptr;
    QLabel *resumo = nullptr;
};
} // namespace

PromocaoVolumeDialog::PromocaoVolumeDialog(QWidget *parent)
    : QDialog(parent)
{
    setWindowTitle(QStringLiteral("Promoção por volume"));
    resize(820, 520);
    auto *lay = new QVBoxLayout(this);

    auto *explica = new QLabel(QStringLiteral(
        "Exemplo: 1 por R$ 6 e 3 por R$ 15. A cada grupo fechado de 3 unidades o cliente paga o preço do grupo; "
        "as unidades que sobram (1, 2, 4, 5...) saem pelo preço normal. O desconto entra sozinho na venda."), this);
    explica->setWordWrap(true);
    lay->addWidget(explica);

    tabela = new QTableWidget(0, 4, this);
    tabela->setHorizontalHeaderLabels({QStringLiteral("Produto"), QStringLiteral("Preço normal"),
                                       QStringLiteral("Combo"), QStringLiteral("Cada (no combo)")});
    tabela->horizontalHeader()->setSectionResizeMode(0, QHeaderView::Stretch);
    tabela->setSelectionBehavior(QAbstractItemView::SelectRows);
    tabela->setSelectionMode(QAbstractItemView::SingleSelection);
    tabela->setEditTriggers(QAbstractItemView::NoEditTriggers);
    lay->addWidget(tabela, 1);

    auto *linha = new QHBoxLayout;
    auto *bAdd = new QPushButton(QStringLiteral("Adicionar produto..."), this);
    auto *bAlt = new QPushButton(QStringLiteral("Alterar"), this);
    auto *bRem = new QPushButton(QStringLiteral("Remover promoção"), this);
    auto *bFechar = new QPushButton(QStringLiteral("Fechar"), this);
    linha->addWidget(bAdd);
    linha->addWidget(bAlt);
    linha->addWidget(bRem);
    linha->addStretch();
    linha->addWidget(bFechar);
    lay->addLayout(linha);

    connect(bAdd, &QPushButton::clicked, this, [this]() { adicionar(); });
    connect(bAlt, &QPushButton::clicked, this, [this]() { alterar(); });
    connect(bRem, &QPushButton::clicked, this, [this]() { remover(); });
    connect(bFechar, &QPushButton::clicked, this, &QDialog::accept);
    connect(tabela, &QTableWidget::cellDoubleClicked, this, [this]() { alterar(); });
    recarregar();
}

int PromocaoVolumeDialog::linhaSelecionada() const
{
    const int linha = tabela->currentRow();
    return linha >= 0 && linha < combos.size() ? linha : -1;
}

void PromocaoVolumeDialog::recarregar()
{
    combos = PromocaoVolume_service().listar();
    tabela->setRowCount(combos.size());
    for (int i = 0; i < combos.size(); ++i) {
        const PromocaoVolumeDTO &p = combos.at(i);
        const QStringList cel = {p.descricao, QStringLiteral("R$ ") + reais(p.precoUnitario),
                                 QStringLiteral("%1 por R$ %2").arg(p.quantidade).arg(reais(p.precoCombo)),
                                 QStringLiteral("R$ ") + reais(p.precoCombo / p.quantidade)};
        for (int c = 0; c < cel.size(); ++c) {
            auto *it = new QTableWidgetItem(cel.at(c));
            if (c > 0)
                it->setTextAlignment(Qt::AlignRight | Qt::AlignVCenter);
            tabela->setItem(i, c, it);
        }
    }
}

void PromocaoVolumeDialog::adicionar()
{
    Produto_Service produtos;
    const QList<ProdutoDTO> candidatos = produtos.listarParaEtiquetas(false);
    FormVolume f(this, candidatos, nullptr);
    if (f.exec() != QDialog::Accepted)
        return;
    const auto r = PromocaoVolume_service().definir(f.produtoId, f.quantidade, f.precoCombo);
    if (!r.ok) {
        QMessageBox::warning(this, windowTitle(), r.msg);
        return;
    }
    recarregar();
}

void PromocaoVolumeDialog::alterar()
{
    const int linha = linhaSelecionada();
    if (linha < 0) {
        QMessageBox::information(this, windowTitle(), QStringLiteral("Selecione um produto da lista."));
        return;
    }
    const PromocaoVolumeDTO p = combos.at(linha);
    FormVolume f(this, {}, &p);
    if (f.exec() != QDialog::Accepted)
        return;
    const auto r = PromocaoVolume_service().definir(p.idProduto, f.quantidade, f.precoCombo);
    if (!r.ok) {
        QMessageBox::warning(this, windowTitle(), r.msg);
        return;
    }
    recarregar();
}

void PromocaoVolumeDialog::remover()
{
    const int linha = linhaSelecionada();
    if (linha < 0) {
        QMessageBox::information(this, windowTitle(), QStringLiteral("Selecione um produto da lista."));
        return;
    }
    const PromocaoVolumeDTO p = combos.at(linha);
    if (QMessageBox::question(this, windowTitle(), QStringLiteral("Remover a promoção por volume de \"%1\"?").arg(p.descricao)) != QMessageBox::Yes)
        return;
    const auto r = PromocaoVolume_service().remover(p.idProduto);
    if (!r.ok)
        QMessageBox::warning(this, windowTitle(), r.msg);
    recarregar();
}
