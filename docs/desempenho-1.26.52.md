# Desempenho 1.26.52 — Windows

Editor empacotado, mouse simulado, Kuro, zoom 55%, aceleração habilitada. Teste isolado com CEL_TEST_FILE apontando para uma cópia local. Executar electron scripts/bench-interaction.cjs --layers e repetir com --layers --adjust. O segundo cenário cria um ajuste padrão antes da última camada. São 40 camadas extras com marcas. A captura de chamadas Canvas adiciona custo. Cada lote curto injeta 20 traços em 2,4 s e aguarda dois quadros. Uma rodada por cenário. O intervalo após soltar inclui dois callbacks de animação, sem medição física de caneta ou monitor.

| Cenário | 1.26.51 | 1.26.52 |
| --- | --- | --- |
| 62 camadas, primeiro lote | 2405 ms | 2409 ms |
| 63 com ajuste, primeiro lote | 59905 ms | 2437 ms |
| 63 com ajuste, drawImage no lote | 1536591 | 471 |

A 1.26.51 excedeu o limite de 95 segundos no cenário com ajuste antes de concluir a sequência. Sem comparação para o restante. Acompanhar a pausa de 217 ms após traço longo com ajuste e os 614 MiB de memória residente do renderer no último lote. Repetir com pressão física, curvas e desfoque ativos e observar memória após ociosidade.
