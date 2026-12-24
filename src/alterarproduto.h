#ifndef ALTERARPRODUTO_H
#define ALTERARPRODUTO_H

#include <QDialog>
#include "mainwindow.h"
#include <QLocale>
#include <QSet>
#include <functional>
#include "util/ibptutil.h"
#include "../services/Produto_service.h"
#include "dto/Produto_dto.h"


namespace Ui {
class AlterarProduto;
}

class AlterarProduto : public QDialog
{
    Q_OBJECT

public:
    MainWindow *janelaPrincipal;
    QString idAlt;
    QString descAlt;
    QString precoAlt;
    QString quantAlt;
    QString barrasAlt;
    QString ucomAlt,precoFornAlt,porcentLucroAlt,ncmAlt,cestAlt,aliquotaImpAlt;
    QString csosnAlt, pisAlt;
    bool nfAlt;
    explicit AlterarProduto(QWidget *parent = nullptr);
    ~AlterarProduto();
    QLocale portugues;

    void TrazerInfo(const ProdutoDTO &produto);
    // operador sem perfil de gerente: só o preço fica editável, e mudar o preço pede autorizar()
    void restringirAoPreco(std::function<bool(const QString &)> autorizar);
private slots:
    void on_Btn_AltAceitar_accepted();

    void on_Btn_GerarCod_clicked();

    void on_Ledit_AltNCM_editingFinished();

    void on_Ledit_AltPrecoFornecedor_textChanged(const QString &arg1);

    void on_Ledit_AltPercentualLucro_textChanged(const QString &arg1);

    void on_Ledit_AltPreco_textChanged(const QString &arg1);

protected:
    Ui::AlterarProduto *ui;
    class QCheckBox *chSemEstoque = nullptr;
    class QCheckBox *chUsoLoja = nullptr;
    class QCheckBox *chBalanca = nullptr;
    class QCheckBox *chRevenda = nullptr;
    class QLabel *lblPrecoComTaxa = nullptr;   // "preço de venda com a taxa da maquininha"
    void atualizarPrecoComTaxa();
    void esconderCustos();   // preço de fornecedor e margem não aparecem para o operador
    void reorganizarAbaPrincipal();   // empilha aviso de taxa, caixas e botão abaixo do grupo Preços, sem sobrepor
    void showEvent(QShowEvent *e) override;
    void resizeEvent(QResizeEvent *e) override;
    class QPushButton *btnSaidaUsoProprio = nullptr;
    class QPushButton *btnValidades = nullptr;
    class QPushButton *btnPromocao = nullptr;
    double quantidadeOriginal = 0;   // estoque ao abrir: se subir ao salvar, pergunta a validade do que chegou

private:
    QSet<QString> generatedNumbers;
    bool atualizando = false;
    std::function<bool(const QString &)> autorizarPreco;   // vazio = sem restrição
    double precoOriginal = 0;
    IbptUtil *util = new IbptUtil();
    Produto_Service *produtoService;
    QSqlDatabase db;

signals:
    void produtoAlterado();
};

#endif // ALTERARPRODUTO_H
