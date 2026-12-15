# CelSketch 1.26.45 · Desempenho de camadas

Em 1080p, a versão 1.26.44 conseguia manter 12 superfícies RGBA no orçamento de 96 MiB. Ao alternar entre 13 camadas preenchidas na mesma ordem, cada leitura podia expulsar a próxima camada necessária. O custo crescia com o total de traços.

A versão 1.26.45 reutiliza a composição de camadas contíguas estáveis, recicla primeiro entradas pouco reutilizadas e evita redesenhar controles ao alterar só o conteúdo do quadro. Máscaras e mesclagens especiais passam pelo compositor original. Solo e recorte invalidam a composição.

## Como reproduzir

Execute após compilar, informando o diretório do aplicativo ou o arquivo app.asar como primeiro argumento. O script imprime o caminho do relatório JSON temporário.

```powershell
./node_modules/.bin/electron scripts/bench-long45.cjs . --burst
./node_modules/.bin/electron scripts/bench-long45.cjs .
```

Windows, Ryzen 5 5500, Electron, janela de 1280 × 800, modo Animação. Mouse simulado, 30 traços por camada. O intervalo medido inclui o envio dos eventos e duas chamadas de requestAnimationFrame após soltar o botão. A opção --burst envia todos os movimentos juntos, permitindo que o navegador os combine.

| Média por traço no teste --burst | 1.26.44 | 1.26.45 |
| --- | ---: | ---: |
| 12ª camada | 20 ms | 12 ms |
| 13ª camada | 1.373 ms | 16 ms |
| 20ª camada | Sem medição | 13 ms |

A execução antiga não completou as 20 camadas. No teste com a correção, 600 traços tiveram mediana de 12 ms, percentil 95 de 18 ms e máximo de 181 ms. Na execução com movimentos intercalados, 600 traços tiveram mediana de 16 ms, percentil 95 de 32 ms e máximo de 189 ms. Cada série é uma observação local. Ainda faltam caneta física, sessões de várias horas e projetos densos com efeitos e recortes.

Na confirmação com o app.asar empacotado de 1.26.45, o mesmo teste --burst chegou a 600 traços. A média foi de 12 ms na 13ª camada e 14 ms na 20ª. A série teve percentil 95 de 17 ms, máximo de 188 ms e nenhum evento de janela sem resposta.
