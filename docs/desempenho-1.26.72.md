# Camadas e memória durante o desenho

No Windows, o teste de 502 camadas sintéticas alterna entre três delas e simula 252 traços de caneta em 12 ciclos com pincel, borracha, desfazer e refazer. Em seguida abre outra aba, fecha a primeira e espera oito segundos. Uma execução por versão, com o monitor fechado e IPC de salvamento simulado.

| Versão | Início | Após os traços | Pico amostrado | Após fechar | CPU do editor durante os lotes |
|---|---:|---:|---:|---:|---:|
| 1.26.71 | 231 MiB | 530 MiB | 548 MiB | 144 MiB | 40,89 s |
| 1.26.72 em desenvolvimento | 170 MiB | 275 MiB | 281 MiB | 136 MiB | 25,02 s |

Os lotes duraram cerca de 40,5 s nas duas execuções. CPU é o tempo acumulado de processamento do renderizador. A memória é o conjunto residente desse processo, amostrado a cada 150 ms. O coletor novo encerra a amostragem antes de calcular as estatísticas. As duas execuções tiveram um intervalo acima de 50 ms durante o desenho.

## Isolamento

Em ensaios exploratórios de 84 traços, desabilitar o histórico ainda resultou em 513 MiB. Ocultar o painel reduziu o consumo para perto de 266 MiB. A versão nova mantém nomes, posições e alvos de arraste, montando miniaturas e controles das listas longas sob demanda. A medição longa precedeu um ajuste para preservar o alvo durante a captura da caneta.

O monitor em Exibir → Painéis mede a cadência da interface e o maior intervalo entre quadros de cada amostra. A CPU inclui os processos do app. No Windows, GPU indica o motor mais ocupado do processo gráfico, atualizado a cada dois segundos. O sinal — indica leitura indisponível. O monitor tem custo próprio.

Falta testar sessões de várias horas, gravação automática real em disco, mesa física e outras configurações de hardware.
