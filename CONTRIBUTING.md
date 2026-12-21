# Contribuindo com o CelSketch

Este guia reúne o que a integração contínua exige e as convenções que o código já segue. Para entender a organização das pastas, veja o [mapa de módulos](docs/modulos.md).

## Preparar o ambiente

Use **Node.js 24**. Os testes unitários carregam os arquivos `.ts` direto no Node, sem compilar, e dependem dessa versão.

```bash
npm install
npm run dev
```

`npm run dev` sobe o Vite na porta 5173, compila o processo principal e abre o Electron apontando para ele.

## Antes de abrir um pull request

Rode, nesta ordem:

```bash
npm run audit:modules
npm run build
npm test
```

O workflow [windows.yml](.github/workflows/windows.yml) repete esses passos no Windows, empacota o app, exercita o editor empacotado e compara a latência da caneta com o último build aprovado da `main`. Um pull request que piora essa latência é reprovado.

Os testes de integração comparam pixels e são calibrados no Windows. Em Linux ou macOS alguns falham mesmo sem alteração no código. Nesse caso, compare a lista de falhas com a da `main` na mesma máquina.

## Regras conferidas automaticamente

| Regra | Onde é conferida |
| :--- | :--- |
| Nenhum arquivo de código em `src/`, `electron/` ou `scripts/` passa de 300 linhas. | `npm run audit:modules` |
| Não há ciclos de importação em tempo de execução. Importações só de tipo não contam. | `npm run audit:modules` |
| TypeScript em modo `strict`, sem variáveis ou importações sem uso. | `npm run build` |
| Os canais de IPC de janela e de referências têm handler registrado, e os testes simulam todos os canais chamados na inicialização. | `npm run test:unit` |

Quando um arquivo se aproxima das 300 linhas, extraia uma responsabilidade para outro módulo. Evite juntar instruções na mesma linha só para caber no limite.

## Convenções do código

- **Módulos testados no Node** importam os vizinhos com a extensão, como `./memoryBudget.ts`, e usam apenas sintaxe de TypeScript que pode ser apagada (sem `enum` nem `namespace`). Sem isso o `require` do teste falha.
- **Bibliotecas pesadas** entram por `import()` no ponto de uso, como `ag-psd`, `jszip`, `gifenc` e `sql.js`. Assim ficam fora do carregamento inicial.
- **Trabalho demorado** vai para um worker (`*.worker.ts`), com um módulo fino na thread principal que cria o worker, repassa o resultado e o encerra.
- **Caches reconstruíveis** se registram no governador de memória (`src/utils/memoryGovernor.ts`) e respeitam a fatia do perfil ativo. O documento do usuário nunca entra nesses caches.
- **Canais de IPC** novos entram no módulo da sua capacidade em `electron/` (por exemplo `fileIpc`, `windowIpc`, `updateIpc`, `recoveryIpc`) e no `preload.ts`. Um handler que lê ou grava arquivos deve conferir a janela de origem com `isEditor` antes de agir.
- **Textos da interface** ficam em português do Brasil. Mensagens de commit seguem o histórico: em inglês e no imperativo.
- **Comentários** explicam o motivo de uma decisão, não o que a linha faz.

## Onde colocar os testes

| Tipo | Nome do arquivo | Como roda |
| :--- | :--- | :--- |
| Unitário | `scripts/<assunto>.test.cjs` | `npm run test:unit`, em Node puro |
| Integração | `scripts/<assunto>.electron.test.cjs` | `npm run test:integration`, um Electron por arquivo |
| Ponta a ponta | `scripts/e2e/<fluxo>.cjs`, chamado por `scripts/test-e2e.cjs` | `npm run test:e2e`, sobre o build |
| Benchmark | `scripts/bench-<assunto>.cjs` | Manual, ou pelo workflow |
| QA de um cenário | `scripts/qa-<assunto>.cjs` | Manual, com o Electron |

O executor encontra os testes unitários e de integração pelo sufixo, então basta criar o arquivo com o nome certo. Um fluxo novo de ponta a ponta precisa ser chamado em `scripts/test-e2e.cjs`.

## Mudanças que afetam desempenho

As metas estão em [docs/arquitetura.md](docs/arquitetura.md): até 10 ms de trabalho do app no percentil 95 a 60 Hz, e até 5 ms a 120 Hz.

1. Meça antes e depois na mesma máquina, com a mesma escala e frequência de tela.
2. Registre mediana, percentil 95, pior pausa e memória. Diga o que o teste não cobre.
3. Guarde o resultado em `docs/desempenho-<versão>.md` e acrescente a linha no [índice](docs/README.md).

`npm run bench:perf` é determinístico e não precisa do Electron. Os demais benchmarks estão descritos em [docs/desempenho.md](docs/desempenho.md).

## Publicar uma versão

1. Atualize `version` no `package.json`.
2. Crie `release-notes/<versão>.md` com as novidades, escritas para quem usa o app. Sem esse arquivo o Launcher mostra apenas "Atualização do CelSketch \<versão\>.".
3. Envie para a `main` do repositório oficial. Se os jobs passarem e a versão for maior que a do último lançamento, o workflow publica o instalador, o portátil e o pacote de atualização do Launcher.

## Documentação

Documentos novos vão em `docs/` e ganham uma linha no [índice](docs/README.md). Medições levam a versão no nome do arquivo e não são reescritas depois: uma medição nova vira um arquivo novo.
