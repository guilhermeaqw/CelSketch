# Desenho com pilhas grandes

O painel agrupa as linhas em blocos de 24 para o navegador ignorar o conteúdo distante da rolagem. O editor consulta a câmera e a presença de ajustes uma vez por versão da pilha. Ao confirmar traços consecutivos, reaproveita a posição da camada enquanto a ordem dos itens se mantém.

## Cenário

Execução isolada do Electron no Windows, com pressão simulada em intervalos de 8 ms. Cada sessão usa 24 ciclos entre três camadas. Em 18 ciclos são 15 traços e seis apagamentos curtos. Nos outros seis, um traço de 600 amostras e um apagamento de 120. Cada ciclo envia desfazer e refazer. A sessão termina trocando de aba e fechando o projeto de teste.

O parâmetro --stress requer --session e --pen. Para 1.002 camadas, usar --stack=1001 --proof com um arquivo de teste em CEL_TEST_FILE. Os desenhos são sintéticos. O teste não grava o projeto no arquivo original. O IPC de salvamento é simulado.

| Versão | Camadas | Tempo de CPU | Pico de RAM | Maior intervalo no traço | Intervalos > 50 ms | Soltura até dois quadros |
|---|---:|---:|---:|---:|---:|---:|
| 1.26.72 | 1.002 | 80,52 s | 393 MiB | 327 ms | 9 | 40 ms |
| 1.26.73 | 1.002 | 60,89 s | 348 MiB | 238 ms | 10 | 30 ms |
| 1.26.73 · pacote A | 1.502 | 67,98 s | 400 MiB | 940 ms | 10 | 952 ms |
| 1.26.73 · pacote B | 1.502 | 67,50 s | 439 MiB | 382 ms | 15 | 31 ms |

As quatro sessões foram feitas antes da divisão da prévia do Navegador, com esse painel fechado. No lote do pico de 940 ms houve duas tarefas longas de 689 e 939 ms, três leituras de pixels e uma escrita. O recebimento do arquivo de salvamento automático ocorreu cerca de quatro segundos depois. A repetição não reproduziu o mesmo pico. A captura das pilhas de leitura de pixels e dos quadros lentos estava desativada por engano nessas execuções. O parâmetro --stress agora ativa ambas.

Uma execução por linha. O tempo de CPU soma apenas os lotes de desenho e borracha do processo do editor. O pico de RAM é o conjunto residente amostrado desse processo. O maior intervalo entre callbacks de animação inclui espera pelo navegador e pelo sistema. O tempo após soltar é uma aproximação por dois callbacks, sem medir a latência física do monitor.

Apesar da economia de CPU, a contagem de intervalos longos não melhorou. Repetir com rastreamento gráfico, gravação em disco e mesa física antes de atribuir os atrasos a um componente específico.

## Navegador

A prévia agora cede tempo à interface entre grupos de recorte, pausa durante o traço e monta o primeiro quadro progressivamente. A janela pode responder enquanto a imagem termina. Os blocos usam um alvo de 3 ms, mas uma camada pesada ainda pode excedê-lo.

Com 1.502 camadas, o primeiro quadro da janela passou de 718 ms para 86 ms na compilação local e 158 ms no pacote Windows. A imagem completa passou de 718 ms para 1.238 e 1.268 ms respectivamente. As três leituras produziram a mesma assinatura de pixels (188211468, 145 × 159). O teste usa --navigator. Com --session --stress, também desenha após a abertura.

Com o Navegador aberto no pacote final, 390 traços, 63,35 s de CPU, pico de 410 MiB, 16 intervalos acima de 50 ms, pior intervalo de 267 ms e maior espera após soltar de 33 ms. O pico de 940 ms não reapareceu. Não houve gravação em disco nem confirmação de disparo de autosave nessa sessão.
