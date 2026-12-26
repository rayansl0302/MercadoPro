#include "seletormaquinacartao.h"
#include "pagamentoaprazo.h"
#include "vendas.h"
#include "services/caixa_service.h"
#include "services/sessao_service.h"
#include <QMessageBox>
#include <QMetaType>
#include <QSqlError>
#include <QVariant>

pagamentoAPrazo::pagamentoAPrazo(QString id_venda, QString total, QString cliente, QString data, QWidget *parent)
    : pagamento(total, cliente, data, parent)
{
    idVenda = id_venda;
    //deixar a forma de pagamento a prazo inacessivel
    ui->CBox_FormaPagamento->removeItem(5);
    ui->Ledit_Desconto->setVisible(false);
    ui->label_9->setVisible(false);
    ui->CheckPorcentagem->setVisible(false);
    ui->Ledit_CpfCnpjCliente->setEnabled(false);
    ui->RadioBtn_EmitNfApenas->setVisible(false);
    ui->RadioBtn_EmitNfTodos->setVisible(false);
    ui->CBox_ModeloEmit->setVisible(false);

}

pagamentoAPrazo::~pagamentoAPrazo()
{

}

void pagamentoAPrazo::terminarPagamento()
{
    QDateTime dataIngles = portugues.toDateTime(dataGlobal, "yyyy-MM-dd hh:mm:ss");
    // inserir a venda

    // adicionar ao banco de dados
    if(!db.open()){
        qDebug() << "erro ao abrir banco de dados. botao aceitar venda.";
    }
    QSqlQuery query;

    const QString formaCartao = ui->CBox_FormaPagamento->currentText();
    if ((formaCartao == "Crédito" || formaCartao == "Débito") && !seletorMaquina->perguntar(this))
        return;

    QString troco = ui->Lbl_Troco->text();
    QString recebido = ui->Ledit_Recebido->text();
    QString forma_pagamento = ui->CBox_FormaPagamento->currentText();
    QString taxa = ui->Ledit_Taxa->text();
    QString valor_final = ui->Lbl_TotalTaxa->text();
    QString descontoInicial = ui->Ledit_Desconto->text();
    QString desconto;
    if (ui->CheckPorcentagem->isChecked()){
        desconto = portugues.toString((portugues.toFloat(descontoInicial)/100)*portugues.toFloat(totalGlobal));
    }
    else{
        desconto = descontoInicial;
    }

    // validar line edits

    // desconto
    bool conversionOkDesconto;
    // tentar converter para float e ser menor ou igual ao valor final
    qDebug() << "validar valor desconto";
    qDebug() << desconto;
    bool menorQueTotal = portugues.toFloat(desconto, &conversionOkDesconto) <= portugues.toFloat(totalGlobal);
    qDebug() << conversionOkDesconto;
    if (!menorQueTotal){
        conversionOkDesconto = false;
    }
    qDebug() << conversionOkDesconto;
    if (!conversionOkDesconto){
        // algo deu errado na conversao, desconto nao validado
        // inserir mensagem de erro e impedir insersao de venda
        QMessageBox::warning(this, "Erro", "Por favor, insira um desconto válido.");
        return;
    }

    // recebido
    qDebug() << "validar valor recebido";
    qDebug() << recebido;
    bool conversionOkRecebido;
    // testar se o recebido consegue ser convertido em float e se é maior ou igual ao valor final
    bool maiorQueTotal = portugues.toFloat(recebido, &conversionOkRecebido) >= portugues.toFloat(valor_final);
    qDebug() << conversionOkRecebido;
    if (!maiorQueTotal){
        // caso não seja maior ou igual que o total avalie como erro.
        conversionOkRecebido = false;
    }
    qDebug() << conversionOkRecebido;
    if (!conversionOkRecebido){
        // algo deu errado na conversao, recebido nao validado
        // inserir mensagem de erro e impedir insersao de venda
        QMessageBox::warning(this, "Erro", "Por favor, insira um valor recebido válido.");
        return;
    }

    // taxa
    qDebug() << "validar taxa";
    qDebug() << recebido;
    bool conversionOkTaxa;
    // testar se a taxa consegue ser converido em float
    portugues.toFloat(taxa, &conversionOkTaxa);
    qDebug() << conversionOkTaxa;
    if (!conversionOkTaxa){
        // algo deu errado na conversao, troco nao validado
        // inserir mensagem de erro e impedir insersao de venda
        QMessageBox::warning(this, "Erro", "Por favor, insira uma taxa válida.");
        return;
    }

    // recebimento entra no caixa aberto deste terminal como movimentação RECEBIMENTO
    Caixa_service caixaServ;
    auto caixaAberto = caixaServ.exigirCaixaAberto();
    if(!caixaAberto.ok){
        QMessageBox::warning(this, "Caixa", caixaAberto.msg);
        return;
    }

    query.prepare("INSERT INTO entradas_vendas (id_venda, total, data_hora, forma_pagamento, valor_recebido, troco, taxa, valor_final, desconto, id_caixa, id_operador_sessao, id_maquina, taxa_maquina) VALUES (:valor1, :valor2, :valor3, :valor4, :valor5, :valor6, :valor7, :valor8, :valor9, :idcaixa, :idoperadorsessao, :idmaquina, :taxamaquina)");
    query.bindValue(":valor1", idVenda);
    query.bindValue(":idcaixa", caixaAberto.id);
    // quem recebeu e o operador logado, e nao o dono do caixa.
    // -1 (sem sessao) vira NULL; 0 e o gerente do PIN geral, que e sessao valida.
    const qlonglong idOperadorSessao = Sessao_service::instancia()->idOperador();
    query.bindValue(":idoperadorsessao", idOperadorSessao >= 0
                                         ? QVariant(idOperadorSessao)
                                         : QVariant(QMetaType(QMetaType::LongLong)));
    // precisa converter para notacao usa para inserir no banco de dados
    query.bindValue(":valor2", QString::number(portugues.toFloat(totalGlobal)));
    // inserir a data do dateedit
    query.bindValue(":valor3", dataIngles.toString("yyyy-MM-dd hh:mm:ss"));
    //
    query.bindValue(":valor4", forma_pagamento);
    // precisa converter para notacao usa para inserir no banco de dados
    query.bindValue(":valor5", QString::number(portugues.toFloat(recebido), 'f', 2));
    query.bindValue(":valor6", QString::number(portugues.toFloat(troco), 'f', 2));
    // o cliente paga o valor cobrado: a taxa do cartão não é somada, é custo da loja (id_maquina/taxa_maquina)
    const bool cartao = (forma_pagamento == "Crédito" || forma_pagamento == "Débito");
    query.bindValue(":valor7", QString::number(0.0, 'f', 2));
    query.bindValue(":idmaquina", cartao && seletorMaquina->idMaquina() > 0 ? QVariant(seletorMaquina->idMaquina())
                                                                           : QVariant(QMetaType(QMetaType::LongLong)));
    query.bindValue(":taxamaquina", cartao ? QVariant(portugues.toDouble(taxa)) : QVariant(QMetaType(QMetaType::Double)));
    query.bindValue(":valor8", QString::number(portugues.toFloat(valor_final), 'f', 2));
    query.bindValue(":valor9", QString::number(portugues.toFloat(desconto), 'f', 2));
    if (query.exec()) {
        qDebug() << "Inserção bem-sucedida!";
        const qlonglong idEntrada = query.lastInsertId().toLongLong();
        auto reg = caixaServ.registrarRecebimento(idVenda.toLongLong(), idEntrada,
                                                  forma_pagamento, portugues.toDouble(valor_final));
        if(!reg.ok) {
            QSqlQuery desfazer(db);
            desfazer.prepare("DELETE FROM entradas_vendas WHERE id = :id");
            desfazer.bindValue(":id", idEntrada);
            desfazer.exec();
            QMessageBox::warning(this, "Caixa", reg.msg);
            db.close();
            return;
        }
    } else {
        qDebug() << "Erro na inserção: " << query.lastError().text();
        QMessageBox::warning(this, "Erro", "Não foi possível registrar o recebimento:\n" + query.lastError().text());
        db.close();
        return;
    }
    // inserir os produtos da venda

    if(ui->CheckImprimirCNF->isChecked()){
        Vendas::imprimirReciboVenda(idVenda.toLongLong());


    }

    db.close();
    emit pagamentoPrazoConcluido(); //sinal para atualizar tabelas

    // fechar as janelas
    this->close();

    this->deleteLater();
}
