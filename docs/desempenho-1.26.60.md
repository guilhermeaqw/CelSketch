# Prévia incremental de pressão · Windows

Em cada execução, 3 traços de 650 pontos com pressão simulada, Kuro e 533 camadas, incluindo 500 sintéticas e um ajuste. Usar uma cópia de teste com CEL_TEST_FILE e electron scripts/bench-interaction.cjs app.asar --stack=500 --layers --adjust --pen --repeat --memory. Repetir com --trace. Cada linha agrega só os três traços longos.

| Pacote | Rastro | Maior intervalo durante (ms) | Soltura (ms) | Pico do renderer (MiB) | CPU do processo gráfico (ms) | Chamadas stroke |
|---|---|---:|---|---:|---:|---:|
| 59 | Não | 479 | 27 / 32 / 195 | 661 | 13026 | 332545 |
| 60 | Não | 133 | 27 / 32 / 29 | 574 | 10118 | 126684 |
| 59 | Sim | 121 | 25 / 26 / 29 | 662 | 12836 | 345253 |
| 60 | Sim | 200 | 30 / 30 / 36 | 653 | 10327 | 117745 |

A mediana entre quadros permaneceu em 12 ms. O custo gráfico medido é CPU do processo GPU, e a RAM residente do renderer foi amostrada a cada 150 ms. A primeira execução coincidiu com busca de arquivos em segundo plano. Há variação entre sessões. A pausa de 200 ms coincidiu com CommandBufferService:PutChanged e 20 ms de CPU da thread. Investigar sincronização e apresentação com rastreamento do Windows, VRAM e caneta física.

Reutilizamos o campo de opacidade com 12 KiB fixos para até 511 segmentos. Mudanças grandes, estouro ou mudança de origem podem exigir redesenho integral. Em 225 prévias a maior diferença de alfa foi 5/255, com até 10 pixels alterados por prévia. Os três traços finais tiveram igualdade RGBA no teste ribbonInk.test.cjs contra 4888e27.
