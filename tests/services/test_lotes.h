#ifndef TEST_LOTES_H
#define TEST_LOTES_H

#include <QObject>

// Validade por lote: registro, estimativa do que resta de cada lote e aviso do que vence.
class TestLotes : public QObject
{
    Q_OBJECT
private slots:
    void alocar_restante_gasta_o_lote_mais_velho_primeiro();
    void registrar_valida_data_quantidade_e_produto();
    void lotes_do_produto_mostram_o_restante_estimado();
    void vencimentos_listam_vencidos_e_proximos_ordenados_pela_validade();
    void lote_sem_saldo_nao_entra_no_aviso();
    void produto_sem_controle_de_estoque_usa_a_quantidade_do_lote();
    void remover_lote_tira_do_aviso();
    void resumo_conta_vencidos_proximos_e_custo();
};

#endif // TEST_LOTES_H
