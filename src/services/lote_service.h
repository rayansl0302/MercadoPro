#ifndef LOTE_SERVICE_H
#define LOTE_SERVICE_H

#include <QDate>
#include <QList>
#include <QString>
#include "../dto/Lote_dto.h"
#include "../repository/lote_repository.h"

// Validade por lote. O operador digita a validade de cada lote que chega; o sistema estima o que resta de cada
// um pelo estoque atual, supondo que o que chegou primeiro sai primeiro, e avisa o que vence ou venceu.
class Lote_service
{
public:
    struct Resultado {
        bool ok = false;
        QString msg;
        qlonglong id = 0;
    };

    // Registra um lote. A validade não pode estar no passado distante (erro de digitação do ano) e a quantidade
    // precisa ser maior que zero.
    Resultado registrar(qlonglong idProduto, const QDate &validade, double quantidade, const QString &observacao);
    Resultado remover(qlonglong id);

    // lotes do produto, com o restante estimado (do que chegou primeiro para o último)
    QList<LoteDTO> lotesDoProduto(qlonglong idProduto);

    // Lotes com saldo estimado que vencem em até `diasAte` dias a partir de hoje (já vencidos entram sempre).
    // diasAte < 0: todos os lotes com saldo. Ordenados pela validade.
    QList<VencimentoDTO> vencimentos(int diasAte, const QDate &hoje = QDate::currentDate());

    // Quantos lotes venceram ou vencem em até `diasAviso` dias (alerta da tela inicial).
    ResumoVencimentosDTO resumo(int diasAviso, const QDate &hoje = QDate::currentDate());

    // Distribui o estoque atual entre os lotes (dados do que chegou primeiro para o último): o estoque é o que
    // chegou por último, então o lote mais velho é o primeiro a ficar sem saldo. Exposto para teste.
    static void alocarRestante(QList<LoteDTO> &lotes, double estoqueAtual);

    // Limite de datas aceito na digitação (evita 2062 por 2026): até 15 anos à frente.
    static constexpr int kMaxAnosFrente = 15;
    // Aviso (tela inicial e notificação ao entrar): lotes que vencem em até tantos dias, a tempo de fazer promoção.
    static constexpr int kDiasAviso = 15;

private:
    Lote_repository repo;
};

#endif // LOTE_SERVICE_H
