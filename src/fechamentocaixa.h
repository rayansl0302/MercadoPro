#ifndef FECHAMENTOCAIXA_H
#define FECHAMENTOCAIXA_H

#include <QDialog>
#include <QLabel>
#include <QLineEdit>
#include <QLocale>
#include <QMap>
#include "services/caixa_service.h"

namespace Ui {
class FechamentoCaixa;
}

class FechamentoCaixa : public QDialog
{
    Q_OBJECT

public:
    // idCaixaAlvo = 0: fecha o caixa aberto deste terminal. Com um id, fecha aquele caixa (ex.: turno
    // esquecido aberto em outro computador), sempre com o PIN de quem o abriu.
    explicit FechamentoCaixa(QWidget *parent = nullptr, qlonglong idCaixaAlvo = 0, bool obrigatorio = false);
    ~FechamentoCaixa();
    bool fechou() const { return fechouOk; }
    qlonglong idCaixaFechado() const { return idCaixa; }

    void reject() override;     // no modo obrigatório só fecha depois de o caixa ser fechado

private slots:
    void on_Btn_Fechar_clicked();
    void on_Btn_Cancelar_clicked();
    void recalcularDiferencas();
    void atualizarDeposito();

private:
    Ui::FechamentoCaixa *ui;
    QLocale portugues;
    Caixa_service caixaServ;
    ResumoCaixaDTO resumoAtual;
    qlonglong idCaixa = 0;
    bool fechouOk = false;
    bool obrigatorio_ = false;

    QMap<QString, double> valoresInformados() const;
    double dinheiroQueFica() const;
    QLineEdit *ledFica = nullptr;
    QLabel *lblDeposito = nullptr;
    QLabel *lblTotalContado = nullptr;
    QLabel *lblTotalResultado = nullptr;

    // com duas ou mais maquininhas: uma coluna por máquina em Crédito e Débito; o "Contado" vira a soma
    struct CelulaMaquina {
        QString forma;
        QString nomeMaquina;
        double esperado = 0;
        QLineEdit *contado = nullptr;
        QLabel *info = nullptr;
    };
    QList<CelulaMaquina> celulas;
    void montarColunasMaquinas();
    void organizarEmColunas();
    void somarMaquinas();
    QString detalheMaquinas() const;
};

#endif // FECHAMENTOCAIXA_H
