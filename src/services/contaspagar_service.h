#ifndef CONTASPAGAR_SERVICE_H
#define CONTASPAGAR_SERVICE_H

#include <QObject>
#include <QList>
#include <functional>
#include "../dto/ContasPagar_dto.h"
#include "../repository/contaspagar_repository.h"

// Contas a pagar: lançamento (com parcelas), baixa, estorno e cancelamento. Cada conta pertence a uma
// empresa (CNPJ); o lançamento usa a empresa ativa.
class ContasPagar_service : public QObject
{
    Q_OBJECT
public:
    struct Resultado {
        bool ok = false;
        QString msg;
        qlonglong id = 0;          // primeira conta criada (lançamento) ou a conta afetada
        int quantidade = 0;        // parcelas criadas
    };

    enum class Periodicidade { Mensal, Quinzenal, Semanal };
    // De onde saiu o dinheiro de um pagamento em Dinheiro. Só "Caixa" mexe no caixa (vira sangria).
    enum class OrigemDinheiro { Caixa, Cofre, Bolso };

    explicit ContasPagar_service(QObject *parent = nullptr);

    // Estornar baixa é só do gerente (cancelar/excluir e editar conta são de todo operador). Quem registra o autorizador é o main.cpp
    // (o mesmo critério do cadastro de operadores); sem autorizador, tudo passa (testes).
    static void definirAutorizador(std::function<bool()> autorizador);

    static QStringList formasDePagamento();
    static QStringList categoriasSugeridas();

    // Lança uma conta; com parcelas > 1 divide o valor total (a diferença de centavos vai para a última
    // parcela) e gera os vencimentos a partir do primeiro, na periodicidade escolhida.
    // origem (opcional): quem pediu quando não foi um operador logado, ex.: "Painel: Maria". Vai para o log de acesso.
    Resultado lancar(const ContaPagarDTO &base, int parcelas = 1,
                     Periodicidade periodicidade = Periodicidade::Mensal, const QString &origem = QString());

    // Acima disto, lançar conta já paga exige gerente (a tela pede o PIN antes; o serviço confere de novo).
    static constexpr double kLimiteSemGerente = 500.0;

    // Compra avulsa / nota paga na hora: grava a conta já PAGA (uma parcela, vencimento = dia do pagamento).
    // origemDinheiro (só vale para forma Dinheiro): Caixa = tirado do caixa aberto de quem está logado, vira
    // uma sangria para o fechamento bater (sem caixa aberto, não deixa); Cofre e Bolso só lançam a conta paga,
    // com a origem anotada na observação.
    Resultado lancarJaPaga(const ContaPagarDTO &base, const QString &forma, const QDateTime &quando,
                           OrigemDinheiro origemDinheiro, const QString &origem = QString());

    Resultado alterar(const ContaPagarDTO &conta);
    Resultado baixar(qlonglong id, double valorPago, const QString &forma, const QDateTime &quando = QDateTime(),
                     const QString &origem = QString());
    Resultado estornarBaixa(qlonglong id);
    // origem (opcional): pedido vindo do painel (ex.: "Painel: Maria"); nesse caso quem autorizou foi o painel,
    // então não pede gerente na loja, e o log de acesso registra de onde veio.
    Resultado cancelar(qlonglong id, const QString &motivo, const QString &origem = QString());

    QList<ContaPagarDTO> listar(const FiltroContasPagarDTO &filtro);
    ContaPagarDTO getConta(qlonglong id);
    ResumoContasPagarDTO resumo(qlonglong idEmpresa);

    // Divisão em parcelas, exposta para teste: soma exata do total.
    static QList<double> dividirValor(double total, int parcelas);

private:
    ContasPagar_repository repo;
    static std::function<bool()> autorizador;
    static bool autorizado();
};

#endif // CONTASPAGAR_SERVICE_H
