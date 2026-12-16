# Memória ao alternar projetos

O editor libera as referências de imagens que não estão mais nas camadas abertas e descarta as superfícies filtradas correspondentes. A limpeza ocorre após fechar abas, em tempo ocioso. Exportações em andamento mantêm as próprias referências. Imagens exclusivas do histórico podem ser decodificadas novamente ao desfazer.

## Medição no Windows

Uma execução por versão e cenário, com perfil isolado. Cada sessão alternou três camadas por 12 ciclos de 15 traços de pincel e 6 de borracha. Foram enviados comandos de desfazer e refazer. O teste abriu outra aba, fechou a primeira e aguardou oito segundos antes da última amostra.

| Cenário | Versão | Início (MiB) | Pico (MiB) | Final (MiB) | Maior intervalo após soltar (ms) |
|---|---|---:|---:|---:|---:|
| Ilustração | 1.26.70 | 219 | 265 | 183 | 47 |
| Ilustração | 1.26.71 | 220 | 258 | 185 | 30 |
| 502 camadas sintéticas | 1.26.70 | 220 | 542 | 146 | 38 |
| 502 camadas sintéticas | 1.26.71 | 231 | 548 | 144 | 45 |

A memória é o conjunto de trabalho do processo de renderização, sem os demais processos ou a VRAM. O intervalo usa dois callbacks de animação após a entrada simulada. A coleta de lixo não foi forçada. As medições não demonstram ganho consistente nem permitem concluir se há vazamento em sessões longas.

## Reprodução

Defina CEL_TEST_FILE com o caminho de uma cópia local de um projeto. Após compilar, execute no diretório do projeto.

~~~powershell
node_modules/.bin/electron.cmd scripts/bench-interaction.cjs . --memory --session --pen
node_modules/.bin/electron.cmd scripts/bench-interaction.cjs . --memory --session --pen --proof --stack=501
~~~

A segunda execução substitui as camadas em memória por uma base e 501 camadas sintéticas. A próxima comparação deve isolar o custo de histórico, composição e salvamento automático, alternando a ordem das versões.
