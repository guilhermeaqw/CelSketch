# Finalização de traços · Windows · 1.26.56

O teste abre uma cópia em memória de um projeto de 924 × 1013. Adiciona 500 camadas com três marcas de 50 pontos em cada, uma camada de ajuste e uma camada de desenho. O painel totalizou 533 linhas. O pincel Kuro recebe pressão variável em lotes simulados, com 20 traços curtos, três traços de 650 amostras e outros 20 curtos. Cada traço longo dura 5,2 s.

| Medida | 1.26.55 | 1.26.56 |
|---|---:|---:|
| Soltura dos três traços em ms | 203, 66, 57 | 30, 25, 27 |
| Mediana em ms | 66 | 27 |
| Maior intervalo entre quadros durante os traços em ms | 109 | 200 |
| Pico amostrado do processo de renderização em MiB | 656 | 644 |
| Após repouso em MiB | 652 | 639 |
| Heap JS estimado em MiB | 69 | 73 |

A soltura mede até o segundo requestAnimationFrame. A memória residente foi amostrada a cada 150 ms durante os lotes. Os valores excluem a memória do processo GPU e a abertura. O heap é uma estimativa do navegador, já incluída na memória do processo. Há variação entre execuções. A pausa de 200 ms durante o movimento merece análise separada. A medição não cobre o atraso físico da mesa, o monitor ou 500 imagens raster em 4K.

Para repetir com um projeto com traços, definir CEL_TEST_FILE e executar `electron scripts/bench-interaction.cjs caminho/app.asar --layers --adjust --stack=500 --memory --pen --repeat` para cada versão, separadamente. O teste rejeita rodadas com solturas ausentes. Um ensaio preliminar perdeu eventos durante a abertura e foi descartado.

Com mouse e 353 linhas (mesmo comando com --stack=320 e sem --pen e --repeat), a soltura de um traço longo passou de 85 para 49 ms e o pico de 546 para 533 MiB. O maior intervalo durante esse traço foi de 85 para 127 ms. É uma amostra única. Os limites de cache permanecem iguais.
