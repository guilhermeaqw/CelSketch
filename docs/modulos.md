# Mapa de módulos

Estado em 21/12/2026, versão 1.30.8. Este documento descreve como o código está organizado hoje. A motivação e as etapas da migração estão em [arquitetura.md](arquitetura.md).

## Visão geral

O CelSketch é um app Electron com três janelas que compartilham o mesmo bundle da interface. O parâmetro `mode` da URL escolhe qual delas montar em `src/main.tsx`.

```mermaid
flowchart LR
  subgraph Principal ["Processo principal · electron/"]
    M["main.ts"] --> W[Janelas]
    M --> IPC[IPC por capacidade]
    IPC --> FS[Arquivos e recuperação]
    IPC --> UP[Atualização]
  end
  subgraph Interface ["Interface · src/"]
    L[Launcher]
    E[Editor]
    R[Referências]
  end
  W --> L & E & R
  L & E & R -->|window.harmonyAPI| P["preload.ts"]
  P --> IPC
  E --> S["Store · Zustand"]
  E --> ST[Palco e pintura]
  ST --> T[Tiles]
  ST --> U[Renderização e caches]
  S --> SAVE[Salvamento em worker]
  SAVE --> P
```

| Janela | `mode` | Componente raiz |
| :--- | :--- | :--- |
| Launcher | `launcher` | `src/components/LauncherApp.tsx` |
| Editor | sem parâmetro | `src/App.tsx` |
| Referências | `reference` | `src/components/ReferenceWindow.tsx` |

## Processo principal · `electron/`

Compilado com `tsconfig.electron.json` para `dist-electron/`. A interface só o alcança por `window.harmonyAPI`, exposto em `preload.ts`.

| Grupo | Arquivos | Responsabilidade |
| :--- | :--- | :--- |
| Entrada | `main.ts`, `diagnostics.ts` | Instância única, abertura por arquivo, flags gráficas e registro dos canais. |
| Janelas | `launcherWindow.ts`, `referenceWindow.ts`, `windowIpc.ts`, `windowNavigation.ts`, `*Placement.ts` | Criação, posição lembrada por monitor e bloqueio de navegação externa. |
| Arquivos | `fileIpc.ts`, `fileImportIpc.ts`, `fileExportIpc.ts`, `frameIpc.ts`, `saveTarget.ts`, `atomicFileWriter.ts`, `writableBuffer.ts` | Salvar, importar e exportar. A gravação é atômica e nunca sobrescreve o último projeto bom por cópia. |
| Recuperação | `recovery.ts`, `recoveryIpc.ts` | Backups por cena, com operações ordenadas mesmo quando as chamadas se sobrepõem. |
| Atualização | `updater.ts`, `updateIpc.ts`, `updateRelease.ts`, `updateTransfer.ts`, `updateResume.ts`, `updateFs.ts`, `windowsUpdateInstaller.ts`, `releaseRequests.ts` | Consulta ao GitHub Releases, download com verificação SHA-256 e troca do `app.asar`. |
| Apoio | `activityLog.ts`, `monitor.ts`, `systemFonts.ts`, `shellIpc.ts`, `launcherPrefs.ts`, `recentReferenceProjects.ts` | Registro de eventos da janela, tarefas longas e chamadas de IPC, amostras de CPU e memória, fontes do sistema e preferências. |

## Interface · `src/`

### Estado · `src/store/`

Um único store Zustand, `useHarmonyStore`, montado a partir de fatias em `slices/`. Cada fatia cuida de um assunto: camadas, cels e traços, câmera, reprodução, abas de cena, projeto e filtros de camada.

| Arquivo | Papel |
| :--- | :--- |
| `useHarmonyStore.ts` | Junta as fatias e o estado inicial. |
| `types.ts`, `sceneTypes.ts`, `toolTypes.ts` | Tipos do estado. Os tipos do documento ficam em `src/types/harmony.ts`. |
| `historyBudget.ts` | Desfazer e refazer: até 256 etapas e 128 MiB estimados por cena. |
| `sceneMemory.ts`, `storeHelpers.ts` | Snapshot e troca de cena entre abas. |
| `panelDock.ts`, `panelLayout.ts` | Encaixe e layout dos painéis. |
| `userPreferences.ts` | Preferências salvas no `localStorage`. |

Componentes leem o store com seletores, usando `useShallow` quando pegam vários campos. Código fora do React usa `useHarmonyStore.getState()`.

### Palco · `src/components/stage/` e `src/components/canvas/`

`CanvasStage.tsx` apenas compõe hooks. Cada hook de `stage/` é dono de uma parte do palco.

| Parte | Arquivos principais |
| :--- | :--- |
| Cena e superfícies | `useStageScene.ts`, `useStageSurfaces.ts`, `paintStageScene.ts`, `renderStage.tsx` |
| Entrada do ponteiro | `usePointerPress.tsx`, `usePointerMotion.tsx`, `usePointerRelease.tsx`, `useStageSampling.ts`, `canvas/pointerInput.ts`, `canvas/penPressure.ts` |
| Pintura | `createPaintPress.tsx`, `createPaintDrag.tsx`, `useStagePaint.ts`, `useStrokeSession.ts`, `paintLiveDraft.ts`, `commitDraftStroke.ts` |
| Outras ferramentas | `createToolPress.tsx`, `createToolDrag.tsx`, `useStageBucket.ts`, `useStageSelection.ts`, `useStageTransform.ts`, `useStageCrop.ts`, `useStageRulers.ts` |
| Navegação | `useStageNavigation.ts`, `prepareZoom.ts`, `canvas/infiniteView.ts` |
| Composição ao vivo | `canvas/liveComposition.ts`, `canvas/bandSurfaces.ts`, `createBandPainter.ts`, `createLayerPainter.ts` |
| Reprodução | `playbackStage.ts`, `canvas/playbackCache.ts`, `canvas/playbackInvalidation.ts` |
| Timelapse | `canvas/useTimelapseCapture.ts` |

### Motor de tiles · `src/tiles/`

Limita o trabalho de cada quadro ao trecho novo do traço em vez de repintar a tela inteira.

| Arquivo | Papel |
| :--- | :--- |
| `stageTiles.ts` | Decide se a pilha de camadas permite repintura local e calcula as regiões. |
| `tileRuns.ts`, `sparseDirty.ts` | Cobertura por linhas, limitada pela altura da vista e não pelo comprimento do traço. |
| `strokeChain.ts`, `ribbonSegment.ts`, `dabAppend.ts` | Acréscimo incremental de fitas e carimbos sobre o traço em andamento. |
| `draftRestore.ts`, `sealedDraft.ts`, `replay.ts` | Rascunho ao vivo, restauração e estimativa do custo de refazer. |
| `postRegion.ts`, `postHalo.ts` | Pós-produção aplicada só na região alterada. |
| `projection.ts`, `gpuComposition.ts` | Caminhos experimentais de composição. Quem chama precisa aceitar `null` e recorrer ao caminho comum. |

### Renderização, pincéis e caches · `src/utils/`

A pasta é plana e reúne cerca de 150 módulos. Os grupos abaixo ajudam a localizar.

| Grupo | Arquivos principais |
| :--- | :--- |
| Renderização de quadros | `canvasRenderer.ts`, `frameRenderer.ts`, `strokePainter.ts`, `imageStroke.ts`, `adjustmentStack.ts` |
| Resolução de camadas | `layerResolver.ts` é a fachada pública de `layerState.ts`, `imageCache.ts` e `frameIndex.ts`. |
| Pincéis | `paintBrush.ts`, `pressureInk.ts`, `brushGeometry.ts`, `brushProgram.ts`, `brushCatalog.ts`, `incrementalDabs.ts`, `softAirbrush.ts`, `smudgeRegion.ts`, `stamp*.ts` |
| Memória | `memoryGovernor.ts`, `memoryBudget.ts`, `memoryIdle.ts`, `bitmapBudget.ts`, `layerBitmapGovernor.ts` |
| Caches derivados | `layerHistoryCache.ts`, `filteredImageCache.ts`, `previewCache.ts`, `brushTipCache.ts`, `exportFrameCache.ts` |
| Fim do traço | `liveAdoption.ts`, `undoTiles.ts`, `deferredWork.ts` |
| Preenchimento e seleção | `floodFill.ts`, `fillRaster.ts`, `smartFill*.ts`, `selectionUtils.ts`, `magicWand*.ts`, `maskContours.ts` |
| Filtros e pós-produção | `webglFilters.ts`, `webglPostProcess.ts`, `filterShaders.ts`, `postShaders.ts`, `blur*.ts`, `levels*.ts`, `hsvUtils.ts`, `tonalCurve.ts` |
| Projeto e arquivos | `projectCodec.ts`, `projectSave.ts`, `backgroundSave.ts`, `openProject.ts`, `importer.ts`, `exporter.ts`, `psdDocument.ts`, `gifExport.ts`, `videoExport.ts`, `encodeTimelapse.ts` |
| Workers | `blur.worker.ts`, `levels.worker.ts`, `projectPack.worker.ts`, `pureRef.worker.ts`, `clipPreview.worker.ts`, `visualAttention.worker.ts` |

O governador de memória define um teto global para caches reconstruíveis, por perfil: 320 MiB em `eco`, 640 MiB em `normal` e 768 MiB em `alto`. Cada cache tem a sua fatia. O despejo roda em tempo ocioso e nunca no meio de um traço.

### Painéis e janelas · `src/components/`

| Pasta ou arquivo | Conteúdo |
| :--- | :--- |
| `timeline/` e `TimelinePanel.tsx` | Linha do tempo: trilhas, régua, gestos, menus e reprodução. |
| `rightpanel/` e `RightPanel.tsx` | Pincel, cor, câmera, preenchimento, degradê, seleção e texto. |
| `reference/` e `ReferenceWindow.tsx` | Pranchas de referência: itens, grupos, anotações, vídeo, GIF e sincronização com o editor. |
| `PanelWorkspace.tsx`, `DockablePanel.tsx` | Espaço de trabalho com painéis encaixáveis. |
| `TitleBar.tsx`, `TitleMenu.tsx`, `render*Menus.tsx` | Barra de título e menus. |
| `LauncherApp.tsx`, `WelcomeScreen.tsx`, `ProjectGrid.tsx`, `ClientFolders.tsx` | Launcher e biblioteca de projetos. |
| `*Modal.tsx` | Diálogos, carregados sob demanda por `src/LazyModalHost.tsx`. |

A roda de ferramentas executa presets, ferramentas e ações por `src/commands/editorCommands.ts`, sempre ligada à cena ativa.

## Formato do projeto

Um `.celsketch` é um ZIP. O `scene.json` guarda o documento comprimido com DEFLATE. As imagens ficam em `assets/`, sem recompressão e sem duplicatas, e o JSON aponta para elas com o prefixo `@asset:`. A leitura e a gravação estão em `src/utils/projectCodec.ts`.

Em memória, cada imagem é uma data URL em `Stroke.imageDataUrl`. O empacotamento para salvar roda em `projectPack.worker.ts`.

## Testes e ferramentas · `scripts/`

| Padrão | Quantidade | Uso |
| :--- | ---: | :--- |
| `*.test.cjs` | 145 | Testes unitários em Node. |
| `*.electron.test.cjs` | 34 | Testes de integração, um Electron por arquivo. |
| `e2e/` e `test-e2e.cjs` | | Ponta a ponta sobre o build. |
| `bench*.cjs` | 10 | Benchmarks. `bench-perf.cjs` dispensa o Electron. |
| `qa-*.cjs` | 58 | Roteiros de QA de um cenário. O número no nome costuma remeter à versão 1.26.x em que surgiu. |
| `interaction/`, `stroke-checks/`, `tiles/` | | Módulos compartilhados pelos benchmarks e roteiros. |
| `compositor/` | | Protótipo C++ de composição, fora do app. |
| `audit-modules.cjs` | | Limite de linhas e ciclos de importação. |
| `publish-launcher.ps1` | | Publicação do lançamento pelo workflow. |
