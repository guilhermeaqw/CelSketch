# Balde de tinta e pintura · Windows · 1.26.57

## Preenchimento

Executar `node scripts/qa-fill57.cjs`. O teste compara a função de preenchimento com a revisão 1c25f2d, usando o mesmo renderizador. Foram 250 casos pseudoaleatórios e 20 cenários Full HD e 4K com os mesmos recortes e pixels. Os tempos representam a mediana de três execuções da função. Ficam fora o PNG do histórico, o clique e a apresentação na tela.

| Caso 4K | 1.26.56 (ms) | 1.26.57 (ms) |
|---|---:|---:|
| Todas as camadas, expansão 1 e fechamento 10 | 255,0 | 213,7 |
| Área opaca | 342,5 | 120,6 |
| Fechar abertura de dois pixels | 215,6 | 143,8 |
| Expandir três pixels | 56,9 | 51,2 |
| Seleção | 84,4 | 83,0 |

Em outra execução, o caso padrão passou de 238,6 para 169,9 ms. O cenário de abertura sem fechamento variou de 61,3 a 226,6 ms na versão nova, contra 220,4 e 215,0 ms na anterior. Há variação e casos sem ganho. O fechamento usa uma máscara de um byte por pixel e uma linha de inteiros em lugar de cinco máscaras, economizando cerca de 31,6 MiB temporários em 4K. O custo total da operação inclui as imagens de entrada e saída.

## Traços

No mesmo ensaio de 533 linhas da [rodada anterior](desempenho-1.26.56.md), a versão empacotada registrou 28, 25 e 36 ms após soltar a caneta simulada. Os maiores intervalos entre quadros foram 61, 36 e 67 ms. Pico amostrado do processo de renderização de 577 MiB. O pico anterior de 200 ms não reapareceu nessa execução. A mediana da soltura se manteve próxima da anterior.

Para diagnóstico, a opção `--trace` de scripts/bench-interaction.cjs grava um rastreamento na pasta temporária do ensaio de camadas. No rastreamento da 1.26.56, uma tarefa do processo gráfico atingiu 101 ms, incluindo 84 ms em IDXGISwapChain1::Present1. A instrumentação também tem custo. Essa amostra não explica sozinha o pico histórico. Repetir em outras GPUs, escalas e com mesa física.
