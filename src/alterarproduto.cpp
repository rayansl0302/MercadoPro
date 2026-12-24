#include <QTabBar>
#include <QShowEvent>
#include <QResizeEvent>
#include "alterarproduto.h"
#include <QBoxLayout>
#include <QCheckBox>
#include <QLabel>
#include "services/precotaxa_service.h"
#include <QPushButton>
#include "saidausopropriodialog.h"
#include "lotesprodutodialog.h"
#include "promocoesdialog.h"
#include "ui_alterarproduto.h"
#include "mainwindow.h"
#include "QSqlQuery"
#include <QMessageBox>
#include <QDialogButtonBox>
#include <QPushButton>
#include <QDoubleValidator>
#include "util/NfUtilidades.h"
#include "util/codigobarrasutil.h"

AlterarProduto::AlterarProduto(QWidget *parent) :
    QDialog(parent),
    ui(new Ui::AlterarProduto)
{
    ui->setupUi(this);

    // produto sem controle de estoque (ovos, a granel...): venda e devolução não mexem na quantidade
    // a aba "Principal" é posicionada manualmente (sem layout): a caixa fica logo abaixo do grupo "Preços"
    chSemEstoque = new QCheckBox(QStringLiteral("Não controlar o estoque (ovos, a granel)"), ui->groupBox->parentWidget());
    chSemEstoque->setToolTip(QStringLiteral("Marcado: vender ou devolver não altera a quantidade, e o painel online não soma o produto no estoque."));
    // preço de venda com a taxa da maquininha mais cara (o cadastro guarda o preço base): logo abaixo do grupo Preços
    lblPrecoComTaxa = new QLabel(ui->groupBox->parentWidget());
    lblPrecoComTaxa->setWordWrap(true);
    lblPrecoComTaxa->setStyleSheet("color: #107A2E; font-weight: bold;");
    // produto de uso da loja (limpeza, sacolas...): o painel online não soma no estoque
    chUsoLoja = new QCheckBox(QStringLiteral("Produto de uso da loja (limpeza, sacolas...)"), ui->groupBox->parentWidget());
    chUsoLoja->setToolTip(QStringLiteral("Marcado: o painel online não soma o produto no valor do estoque; ele aparece numa seção separada."));
    // produto de balança (vendido por peso): entra no PDF para o balcão
    chBalanca = new QCheckBox(QStringLiteral("Produto de balança (vendido por peso)"), ui->groupBox->parentWidget());
    chBalanca->setToolTip(QStringLiteral("Marcado: o produto sai na lista impressa para o balcão (menu Exportar > Produtos de balança)."));
    chRevenda = new QCheckBox(QStringLiteral("Produto de revenda"), ui->groupBox->parentWidget());
    chRevenda->setToolTip(QStringLiteral("Marcado: o produto entra na lista de revenda do painel online (aba Revenda)."));
    // dar saída de estoque para uso próprio (consumo, limpeza, quebra...) sem sair do cadastro
    btnSaidaUsoProprio = new QPushButton(QStringLiteral("Saída para uso próprio..."), ui->groupBox->parentWidget());
    btnSaidaUsoProprio->setToolTip(QStringLiteral("Tira uma quantidade do estoque para uso da loja e registra o motivo."));
    connect(btnSaidaUsoProprio, &QPushButton::clicked, this, [this]() {
        SaidaUsoProprioDialog dlg(idAlt.toLongLong(), this);
        if (dlg.exec() == QDialog::Accepted && dlg.registrou()) {
            emit produtoAlterado();
            accept();
        }
    });
    // validade por lote: cada entrada de mercadoria tem a sua validade (biscoito, laticínio, enlatado...)
    btnValidades = new QPushButton(QStringLiteral("Validades / lotes..."), ui->groupBox->parentWidget());
    btnValidades->setToolTip(QStringLiteral("Registra a validade de cada lote que chegou e mostra o que está perto de vencer."));
    connect(btnValidades, &QPushButton::clicked, this, [this]() {
        LotesProdutoDialog dlg(idAlt.toLongLong(), ui->Ledit_AltDesc->text(), this);
        dlg.exec();
    });
    // promoção (de/por) só deste produto, sem passar pela tela de promoções
    btnPromocao = new QPushButton(QStringLiteral("Promoção (de/por)..."), ui->groupBox->parentWidget());
    btnPromocao->setToolTip(QStringLiteral("Coloca este produto em promoção (de/por) ou encerra a promoção dele. Vale o preço da promoção até a data final."));
    connect(btnPromocao, &QPushButton::clicked, this, [this]() {
        if (autorizarPreco && !autorizarPreco(QStringLiteral("Mudar a promoção de %1").arg(ui->Ledit_AltDesc->text())))
            return;
        if (PromocoesDialog::promocaoDoProduto(idAlt.toLongLong(), this)) {
            // o preço do cadastro mudou: fecha para não regravar o preço antigo que está na tela
            emit produtoAlterado();
            accept();
        }
    });
    // mesmo visual do cadastro de produto: janela larga, campos altos, grupo branco sobre fundo claro
    setStyleSheet(QStringLiteral(
        "AlterarProduto { background-color: #F2F7F4; }"
        "QLabel { color: #142D45; }"
        "QLineEdit, QComboBox { min-height: 28px; }"
        "QTabWidget::pane { background: transparent; border: none; top: 0px; }"
        "QGroupBox { background-color: white; border: 1px solid #d5dee9; border-radius: 10px; margin-top: 16px; padding: 16px 14px 12px 14px; font-weight: 700; }"
        "QGroupBox::title { subcontrol-origin: margin; left: 14px; padding: 0 6px; color: #142D45; background-color: #F2F7F4; }"));
    setMinimumWidth(580);
    resize(640, 700);
    reorganizarAbaPrincipal();
    util->setParent(this);
    db = QSqlDatabase::database();

    ui->Lbl_AltCEST->setVisible(false);
    ui->Ledit_AltCEST->setVisible(false);

    ui->tabWidget->setCurrentIndex(0);
    // validadores para os campos
    QDoubleValidator *DoubleValidador = new QDoubleValidator(0.0, 9999.99, 2);
    QIntValidator *intValidador = new QIntValidator(1,999);

    ui->Ledit_AltPreco->setValidator(DoubleValidador);
    connect(ui->Ledit_AltPreco, &QLineEdit::textChanged, this, [this]() { atualizarPrecoComTaxa(); });
    ui->Ledit_AltQuant->setValidator(DoubleValidador);
    ui->Ledit_AltPrecoFornecedor->setValidator(DoubleValidador);
    ui->Ledit_AltPercentualLucro->setValidator(DoubleValidador);
    QRegularExpression ncmRegex("^\\d{0,8}$");  // até 8 dígitos
    QRegularExpression cestRegex("^\\d{0,7}$"); // até 7 dígitos

    ui->Ledit_AltNCM->setValidator(new QRegularExpressionValidator(ncmRegex, this));
    ui->Ledit_AltCEST->setValidator(new QRegularExpressionValidator(cestRegex, this));
    ui->Ledit_AltCSOSN->setValidator(intValidador);
    ui->Ledit_AltPIS->setValidator(intValidador);

    ui->Btn_GerarCod->setIcon(QIcon(":/QEstoqueLOja/restart.svg"));

    ui->Ledit_AltDesc->setMaxLength(120);
    //add todas as unidades comerciais no combo box do header NFutilidades
    for (int i = 0; i < unidadesComerciaisCount; ++i) {
        ui->CBox_AltUCom->addItem(unidadesComerciais[i]);
    }
    //desativa campo cest
    ui->Ledit_AltCEST->setEnabled(false);
    produtoService = new Produto_Service();


}

void AlterarProduto::atualizarPrecoComTaxa()
{
    const QString texto = PrecoTaxa::textoPrecoDeVenda(portugues.toDouble(ui->Ledit_AltPreco->text()));
    lblPrecoComTaxa->setText(texto);
    reorganizarAbaPrincipal();
}

void AlterarProduto::showEvent(QShowEvent *e)
{
    QDialog::showEvent(e);
    reorganizarAbaPrincipal();
}

void AlterarProduto::resizeEvent(QResizeEvent *e)
{
    QDialog::resizeEvent(e);
    reorganizarAbaPrincipal();
}

void AlterarProduto::reorganizarAbaPrincipal()
{
    QWidget *aba = ui->groupBox->parentWidget();
    // campos esticados na largura da janela (as abas são posicionadas à mão, sem layout)
    const int mg = 18;
    const int fw = qMax(480, ui->tabWidget->width() - 2 * mg - 8);
    ui->Ledit_AltBarras->parentWidget()->setGeometry(mg, 22, fw, 34);
    ui->Ledit_AltDesc->parentWidget()->setGeometry(mg, 68, fw, 34);
    ui->CBox_AltUCom->setGeometry(mg, 114, 110, 34);
    ui->Ledit_AltQuant->parentWidget()->setGeometry(mg + 120, 114, fw - 120, 34);
    // sem fornecedor e margem (operador) sobra só o preço final: o grupo encolhe junto
    ui->groupBox->setGeometry(mg, 160, fw, ui->Ledit_AltPrecoFornecedor->isHidden() ? 90 : 190);
    ui->Check_AltNf->setGeometry(mg, 20, fw, 24);
    ui->Ledit_AltNCM->parentWidget()->setGeometry(mg, 56, fw, 34);
    ui->Lbl_AltNCMDesc->setGeometry(mg, 94, fw, 34);
    ui->Ledit_AltAliquota->parentWidget()->setGeometry(mg, 136, fw, 34);
    ui->Ledit_AltCSOSN->parentWidget()->setGeometry(mg, 180, fw, 34);
    ui->Ledit_AltPIS->parentWidget()->setGeometry(mg, 224, fw, 34);
    ui->Ledit_AltCEST->parentWidget()->setGeometry(mg, 268, fw, 34);
    const int x = ui->groupBox->x();
    const int w = ui->groupBox->width();
    // o conteúdo do grupo pode passar da borda (fonte maior no Windows): parte do ponto mais baixo
    int base = ui->groupBox->geometry().bottom();
    for (QWidget *filho : ui->groupBox->findChildren<QWidget *>())
        base = qMax(base, ui->groupBox->geometry().top() + filho->mapTo(ui->groupBox, QPoint(0, filho->height())).y());
    int y = base + 12;
    lblPrecoComTaxa->setVisible(!lblPrecoComTaxa->text().isEmpty());
    if (lblPrecoComTaxa->isVisibleTo(aba)) {
        const int h = qMax(20, lblPrecoComTaxa->heightForWidth(w));
        lblPrecoComTaxa->setGeometry(x, y, w, h);
        y += h + 10;
    }
    chSemEstoque->setGeometry(x, y, w, 24);
    chUsoLoja->setGeometry(x, y + 30, w, 24);
    chBalanca->setGeometry(x, y + 60, w, 24);
    chRevenda->setGeometry(x, y + 90, w, 24);
    btnSaidaUsoProprio->setGeometry(x, y + 124, 220, 34);
    btnValidades->setGeometry(x + 230, y + 124, 220, 34);
    btnPromocao->setGeometry(x, y + 168, 220, 34);
    ui->tabWidget->setMinimumHeight(y + 168 + 34 + ui->tabWidget->tabBar()->height() + 24);
}

AlterarProduto::~AlterarProduto()
{
    delete ui;
    delete util;
}

void AlterarProduto::TrazerInfo(const ProdutoDTO &produto)
{
    barrasAlt = produto.codigoBarras;
    quantidadeOriginal = produto.quantidade;
    precoOriginal = produto.preco;

    ui->Ledit_AltDesc->setText(produto.descricao);
    ui->Ledit_AltQuant->setText(portugues.toString(produto.quantidade, 'f', 2));
    ui->Ledit_AltPreco->setText(portugues.toString(produto.preco, 'f', 2));
    ui->Ledit_AltBarras->setText(produto.codigoBarras);
    ui->Check_AltNf->setChecked(produto.nf);
    if (chSemEstoque)
        chSemEstoque->setChecked(produto.semControleEstoque);
    if (chUsoLoja)
        chUsoLoja->setChecked(produto.usoLoja);
    if (chBalanca)
        chBalanca->setChecked(produto.balanca);
    if (chRevenda)
        chRevenda->setChecked(produto.revenda);
    ui->Ledit_AltPrecoFornecedor->setText(produto.precoFornecedor != 0.0
                                              ? portugues.toString(produto.precoFornecedor, 'f', 2)
                                              : QString());
    ui->Ledit_AltPercentualLucro->setText(portugues.toString(produto.percentLucro, 'f', 2));
    ui->CBox_AltUCom->setCurrentText(produto.uCom);
    ui->Ledit_AltNCM->setText(produto.ncm);
    ui->Ledit_AltCEST->setText(produto.cest);
    ui->Ledit_AltAliquota->setText(portugues.toString(produto.aliquotaIcms, 'f', 2));
    ui->Ledit_AltCSOSN->setText(produto.csosn);
    ui->Ledit_AltPIS->setText(produto.pis);
    ui->Lbl_AltNCMDesc->setText(util->get_Descricao_NCM(produto.ncm));
}

void AlterarProduto::esconderCustos()
{
    // os valores continuam carregados nos campos (para salvar sem mudar), só não aparecem
    for (QWidget *w : {static_cast<QWidget *>(ui->label_8), static_cast<QWidget *>(ui->Ledit_AltPrecoFornecedor),
                       static_cast<QWidget *>(ui->label_9), static_cast<QWidget *>(ui->Ledit_AltPercentualLucro)})
        w->setVisible(false);
    reorganizarAbaPrincipal();
}

void AlterarProduto::restringirAoPreco(std::function<bool(const QString &)> autorizar)
{
    autorizarPreco = std::move(autorizar);
    esconderCustos();
    setWindowTitle(QStringLiteral("Alterar preço"));

    for (QLineEdit *campo : std::initializer_list<QLineEdit *>{ui->Ledit_AltBarras, ui->Ledit_AltDesc, ui->Ledit_AltQuant,
                             ui->Ledit_AltPrecoFornecedor, ui->Ledit_AltPercentualLucro, ui->Ledit_AltNCM,
                             ui->Ledit_AltAliquota, ui->Ledit_AltCSOSN, ui->Ledit_AltPIS, ui->Ledit_AltCEST})
        campo->setReadOnly(true);
    for (QWidget *w : {static_cast<QWidget *>(ui->CBox_AltUCom), static_cast<QWidget *>(ui->Check_AltNf),
                       static_cast<QWidget *>(chSemEstoque), static_cast<QWidget *>(chUsoLoja),
                       static_cast<QWidget *>(chBalanca), static_cast<QWidget *>(chRevenda)})
        w->setEnabled(false);
    ui->Btn_GerarCod->setVisible(false);

    // o .ui fecha a janela no OK antes de salvar: aqui ela só fecha depois do PIN aceito
    disconnect(ui->Btn_AltAceitar, &QDialogButtonBox::accepted, this, nullptr);
    connect(ui->Btn_AltAceitar, &QDialogButtonBox::accepted, this, &AlterarProduto::on_Btn_AltAceitar_accepted);

    ui->Ledit_AltPreco->setFocus();
    ui->Ledit_AltPreco->selectAll();
}

 void AlterarProduto::on_Btn_AltAceitar_accepted()
 {
     ProdutoDTO p;

     // leitura da UI
     p.descricao = ui->Ledit_AltDesc->text();
     p.quantidade = portugues.toFloat(ui->Ledit_AltQuant->text());
     p.preco = portugues.toDouble(ui->Ledit_AltPreco->text());
     p.codigoBarras = ui->Ledit_AltBarras->text();
     p.nf = ui->Check_AltNf->isChecked();
     p.semControleEstoque = chSemEstoque && chSemEstoque->isChecked();
     p.usoLoja = chUsoLoja && chUsoLoja->isChecked();
     p.balanca = chBalanca && chBalanca->isChecked();
     p.revenda = chRevenda && chRevenda->isChecked();
     p.precoFornecedor = portugues.toDouble(ui->Ledit_AltPrecoFornecedor->text());
     p.percentLucro = portugues.toDouble(ui->Ledit_AltPercentualLucro->text());
     p.uCom = ui->CBox_AltUCom->currentText();
     p.ncm = ui->Ledit_AltNCM->text();
     p.cest = ui->Ledit_AltCEST->text();
     p.aliquotaIcms = portugues.toDouble(ui->Ledit_AltAliquota->text());
     p.csosn = ui->Ledit_AltCSOSN->text();
     p.pis = ui->Ledit_AltPIS->text();

     if (autorizarPreco) {
         if (qAbs(p.preco - precoOriginal) < 0.005) {   // nada a salvar
             accept();
             return;
         }
         p.quantidade = quantidadeOriginal;   // o operador não mexe no estoque por aqui
         if (!autorizarPreco(QStringLiteral("Alterar o preço de %1 de R$ %2 para R$ %3")
                                 .arg(p.descricao, portugues.toString(precoOriginal, 'f', 2),
                                      portugues.toString(p.preco, 'f', 2))))
             return;
     }

     auto res = produtoService->alterarVerificarCodigoBarras(p, barrasAlt, idAlt);

     if (!res.ok) {
         QMessageBox::warning(this, "Erro", res.msg);
         return;
     }

     // entrou mercadoria (a quantidade subiu): pergunta a validade do lote que chegou
     const double entrou = p.quantidade - quantidadeOriginal;
     if (entrou > 0.0001 && !p.semControleEstoque && idAlt.toLongLong() > 0) {
         QMessageBox::information(this, "Validade",
             QStringLiteral("Entraram %1 unidade(s). Informe a validade deste lote.").arg(portugues.toString(entrou, 'g', 10)));
         LotesProdutoDialog dlg(idAlt.toLongLong(), p.descricao, this);
         dlg.sugerirQuantidade(entrou);
         dlg.exec();
     }

     emit produtoAlterado();
     accept();
 }



void AlterarProduto::on_Btn_GerarCod_clicked()
{
    QString codigo = CodigoBarrasUtil::gerarNumeroCodigoBarrasNaoFiscal();
    ui->Ledit_AltBarras->setText(codigo);
}

void AlterarProduto::on_Ledit_AltNCM_editingFinished()
{
    QString texto = ui->Ledit_AltNCM->text();
    QString textoFormatado = portugues.toString(util->get_Aliquota_From_Csv(texto));
    ui->Ledit_AltAliquota->setText(textoFormatado);
    ui->Lbl_AltNCMDesc->setText(util->get_Descricao_NCM(texto));
}


void AlterarProduto::on_Ledit_AltPrecoFornecedor_textChanged(const QString &arg1)
{
    if (atualizando) return;

    double precoFornecedor = portugues.toDouble(arg1);
    float percentualLucro = portugues.toFloat(ui->Ledit_AltPercentualLucro->text());

    atualizando = true;
    double precoFinal = produtoService->calcularPrecoFinal(precoFornecedor, percentualLucro);
    ui->Ledit_AltPreco->setText(portugues.toString(precoFinal, 'f', 2));
    atualizando = false;
}

void AlterarProduto::on_Ledit_AltPercentualLucro_textChanged(const QString &arg1)
{
    if (atualizando) return;
    atualizando = true;

    bool ok1, ok2;
    double precoFornecedor = portugues.toDouble(ui->Ledit_AltPrecoFornecedor->text(), &ok1);
    double percentualLucro = portugues.toDouble(arg1, &ok2);

    if (ok1 && ok2) {
        double precoFinal = produtoService->calcularPrecoFinal(precoFornecedor, percentualLucro);
        ui->Ledit_AltPreco->setText(portugues.toString(precoFinal, 'f', 2));
    }

    atualizando = false;
}



void AlterarProduto::on_Ledit_AltPreco_textChanged(const QString &arg1)
{
    if (atualizando) return;
    atualizando = true;

    bool ok1, ok2;
    double precoFornecedor = portugues.toDouble(ui->Ledit_AltPrecoFornecedor->text(), &ok1);
    double precoFinal = portugues.toDouble(arg1, &ok2);

    if (ok1 && ok2 && precoFornecedor != 0.0) {
        double percentualLucro = produtoService->calcularPercentualLucro(precoFornecedor,
                                                                         precoFinal);
        ui->Ledit_AltPercentualLucro->setText(portugues.toString(percentualLucro, 'f', 2));
    }

    atualizando = false;
}

