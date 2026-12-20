# Navegador e soltura da caneta

Teste local do código em desenvolvimento com uma cópia de icon-test65, zoom de 55% e pincel Kuro. Cada execução usa uma janela oculta, uma sequência de 2.500 amostras sintéticas em 20 s por ferramenta e mais 1,2 s de observação. Sem salvamento físico. Intervalos em ms.

| Navegador | Gesto | p95 durante | Máximo durante | Até o segundo quadro após soltar | Maior intervalo do lote |
|---|---|---:|---:|---:|---:|
| Fechado | Pincel | 6 | 55 | 23 | 61 |
| Fechado | Borracha | 6 | 24 | 11 | 24 |
| Aberto | Pincel | 6 | 48 | 29 | 206 |
| Aberto | Borracha | 6 | 12 | 11 | 194 |

Uma rodada por condição. A segunda execução conferiu a ferramenta ativa após os atalhos. A primeira enviou os mesmos atalhos sem verificar o título. Não houve leituras via CanvasRenderingContext2D.getImageData nos lotes. A instrumentação não cobre leituras internas do Chromium, WebGL nem workers. Não reproduzimos o pico de 940 ms.

Para repetir, defina CEL_TEST_FILE para uma cópia de projeto, compile e rode o comando abaixo com e sem --navigator.

    npx --no-install electron scripts/bench-interaction.cjs . --hidden --pen --stress --read-probe --long --navigator

O relatório preserva as três primeiras leituras e até nove outras de maior duração acima de 4 ms. Comparar a duração de cada etapa de composição do Navegador e a atividade da fila gráfica antes de atribuir causalidade.
