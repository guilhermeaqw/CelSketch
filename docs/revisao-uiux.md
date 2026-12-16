# Revisão final de UI/UX · CelSketch 1.26.57

**15 de dezembro de 2026 · Setor UI/UX · Fundamentos**

O editor dá prioridade à arte e mantém ferramenta, cor e camada próximas da área de desenho. A principal fragilidade é distinguir uma ação temporária de uma ação confirmada. Isso afeta a prévia do balde, o envio de referências e a possibilidade de desfazer ajustes de câmera.

**Parecer final.** A exportação de tela infinita incluía a prévia do balde. A coordenação reproduziu e corrigiu a falha. O teste em Electron confirmou a prévia no editor e PNG idêntico antes e durante o hover. O revisor aprovou a correção. A falha de comunicação das referências continua como risco pendente, sem perda reproduzida no fluxo normal.

**Base da análise.** Leitura do código da versão em trabalho e de três capturas reduzidas de uma sessão isolada em 1280 × 720. As capturas mostram a biblioteca, a criação e o editor. Além da inspeção, a coordenação executou scripts/qa-infinite.cjs em ambiente isolado. Os critérios abaixo são verificações pendentes, sem execução na instalação. Os caminhos de componentes são relativos a `src/components/`.

## P1 · Confiança no resultado e continuidade da edição

### Balde — prévia, confirmação e exportação

Em `CanvasStage.tsx:1603–1676, 1926, 2044–2054, 3261–3270`, parar no mesmo pixel agenda a prévia após 150 ms mais 35 ms, **185 ms nominais antes do cálculo**. O clique pode reutilizar o resultado para o mesmo pixel e parâmetros. A composição respeita a posição atrás da arte e considera o bloqueio alfa. A opção **Prévia por toque** oferece confirmação explícita em `RightPanel.tsx:975–981`. Preservar o clique direto e essa alternativa.

1. **Integridade da saída.** A exportação da área visível da tela infinita chama a pintura com `snapshot`. A condição de `preview` originalmente não excluía essa captura, ao contrário da mesa de luz e da casca de cebola. Verificar `CanvasStage.tsx:2060, 2180, 2341, 2470–2477` e `src/utils/exportInfiniteView.ts`. A versão corrigida exclui a máscara transitória na geração do arquivo. **Aceite:** com enquadramento fixo, comparar os pixels do PNG antes e durante uma prévia por toque persistente. Devem ser idênticos. Após aplicar, a região deve mudar e um único Desfazer deve recuperar o original.
2. **Leitura da prévia.** A máscara usa 45% da opacidade do pincel. Com opacidade de 10%, restam 4,5%, fáceis de perder sobre cor semelhante. Usar um contorno discreto de contraste adaptativo apenas na interface e explicar no painel “Paire para visualizar. Clique para preencher.” No modo por toque, manter a instrução de confirmação. **Aceite:** distinguir o limite em fundos claros, escuros e transparentes, inclusive com caneta sem detecção de proximidade pelo modo por toque. O clique rápido deve funcionar sem esperar a prévia.
3. **Fluidez.** Mudar de pixel reinicia a espera. Pequenas oscilações da caneta podem impedir a prévia, e o cálculo síncrono pode atrasar o próximo gesto. Medir antes de ajustar o atraso. **Aceite:** comparar mouse e caneta em Full HD e 4K, com seleção invertida, fechamento de lacunas, referência entre camadas e pintura atrás. Registrar mediana e p95 da pausa até a prévia e do clique até o resultado. Não admitir máscara antiga após sair, navegar, trocar camada ou quadro. Pairar não deve alterar histórico, cor recente ou documento.

### Outros riscos de alta prioridade

| Fluxo e evidência | Ajuste recomendado | Critério de validação |
|---|---|---|
| Referências · `ReferenceWindow.tsx:285–300` grava o JSON como enviado antes da resposta e ignora rejeições. A edição local pode existir sem confirmação da outra janela. | Separar pendente, confirmado e falha por cena. Permitir reenviar o mesmo conteúdo e ignorar respostas antigas. | Simular falha, editar novamente, alternar de cena e repetir o envio. Reabrir as duas janelas e conferir a última versão na cena correta. |
| Pintura · `CanvasStage.tsx:3080–3089, 4083–4092` pode manter o anel do pincel apesar de recusar a ação. | Mostrar cursor de impedimento e, na tentativa, explicar o motivo e a saída. Evitar alertas repetidos por amostra. | Em bloqueio, pasta oculta, solo alheio, câmera e ajuste, identificar o motivo sem criar traço. Ao liberar, o cursor volta imediatamente. |
| Câmera · `RightPanel.tsx:350–366, 402–417` e `src/store/slices/layerSlice.ts:309–334`. Zoom e rotação têm rótulos visuais soltos. Só o início por ponteiro cria histórico. | Associar rótulo, valor e unidade. Agrupar cada gesto ou sequência de teclas em uma etapa de histórico. | Ajustar pelas setas, mouse e caneta. Desfazer deve restaurar somente esse ajuste. Refazer deve repeti-lo. Focar sem mudar não cria etapa. |
| Exportação · `ExportModal.tsx:455–458`, `src/studio.css:77`, `src/graphite.css:130`. No painel claro, sucesso e erro têm contraste calculado de **1,63:1** e **2,59:1**. A mensagem é uma div comum. | Usar cores por tema, texto explícito e região persistente de status. Anunciar falha com alerta. | Alcançar 4,5:1 em ambos os temas. Leitor de tela anuncia progresso relevante, sucesso ou erro uma vez. Cancelar não anuncia sucesso. |
| Atalhos da biblioteca · `WelcomeScreen.tsx:372–385, 571–585`. A sobreposição não corresponde à proteção por papel de diálogo. | Usar diálogo modal, conter foco e suspender atalhos de fundo. | Tab e Shift+Tab permanecem no diálogo. Ctrl+N e Ctrl+O não abrem operações. Esc devolve o foco ao acionador. |
| Nós de pincel · `BrushNodes.tsx:235–240` inicia deslocamento com botão central. | Aceitar ponta no fundo vazio e Espaço + arraste, com cursor de mão. | Percorrer um grafo maior que a janela sem botão lateral, sem mover nós nem iniciar conexões. |

## P2 · Hierarquia, descoberta e precisão

### O que as três capturas confirmam

| Tela | Observação e proposta | Aceite em 1280 × 720 |
|---|---|---|
| Biblioteca vazia | Um bloco alto concentra a mensagem no rodapé e deixa as ações na barra lateral. Reduzir a altura e aproximar **Novo projeto** e **Abrir projeto** do convite inicial. | As duas ações aparecem sem rolagem. Busca sem resultado oferece limpar filtros e se distingue de biblioteca vazia. |
| Novo projeto | **Ilustração** exibe “Tempo · 24 fps · 60 quadros · 2,5 s”, apesar de o timelapse estar desmarcado. Em `NewProjectModal.tsx:229–233`, separar duração da animação da gravação do processo. | Ocultar o resumo temporal em Ilustração. Preservar FPS e quadros ao alternar entre modos. Timelapse continua independente. |
| Editor · Cor | A roda ocupa a altura disponível e o início dos controles fica cortado acima de Cores recentes. A barra de rolagem é visível. A captura não comprova inacessibilidade. | Adaptar a roda à altura, compactar espaços e manter o primeiro controle completo. Tab revela integralmente cada controle focado, sem sobreposição nem perda da camada ativa. |

### Edição e ferramentas auxiliares

| Área | Evidência e decisão | Aceite |
|---|---|---|
| Cor | `ColorWheel.tsx:188–194, 224–229` confirma também no cancelamento e na perda de captura. Guardar a cor inicial durante o gesto. | Interromper a caneta restaura a cor sem adicionar recente. Soltar normalmente confirma uma única vez. |
| Transformação | `CanvasStage.tsx:1310` atribui rotação ao exterior da seleção e `canvas/transformHelpers.ts:161` usa mão aberta. Acrescentar alça, cursor de rotação e ângulo. | Distinguir mover, girar e redimensionar antes de pressionar. Esc restaura a seleção e Enter confirma. |
| Camadas | `TimelinePanel.tsx:1181–1207` usa um span clicável com fonte de 8,5 px, reduzido a ↳ ou ! no modo compacto. | Botão focável com alvo de pelo menos 24 × 24 px, nome da base ou “Sem base” e ação explícita. Enter e Espaço permitem desativar o recorte. |
| Animação | `TimelinePanel.tsx:1833–1839` usa branco de 10 px sobre #3b82f6 em **Key**, cerca de 3,68:1. | Ampliar a legenda e atingir 4,5:1 nos dois temas, incluindo foco e seleção. |
| Painéis | `PanelWorkspace.tsx:199–200` e `PanelWorkspace.css:43–67` usam divisores de 7 px por ponteiro. | Ampliar a zona de captura sem cobrir botões. Separador focável anuncia orientação e valor. Setas ajustam dentro dos limites. |
| Pincéis e conexões | `BrushNodes.tsx:342–359` usa 76–92 px para até 128 valores. `BrushNodes.css:25–31` diferencia canais pequenos sobretudo por cor. | Oferecer entrada numérica e identificação por forma ou texto. Selecionar valores adjacentes com zoom reduzido e distinguir canais em escala de cinza. |
| Timelapse | `TimelapseStudio.tsx:96–105` posiciona a marca por clique ou arraste, sem alternativa de teclado. | Oferecer nove posições e ajuste fino por setas. Conferir alinhamento e margens entre prévia e vídeo exportado. |
| Atividades | `ActivityPanel.css:89–105` limita valores a 5ch e 11 px em largura reduzida. Há risco de quebra. | Usar abreviações uniformes e pelo menos 12 px. Comparar durações acima de 100 horas sem quebra, com valor completo acessível. |

## Fundamentos a preservar e roteiro de aceite

- **Atualização automática sem intervenção.** Manter instalação automática quando o editor estiver ocioso, sem exigir confirmação ou adiamento. Preservar progresso, anúncio da versão e aviso de reinício de `LauncherApp.tsx:365–372` e `LauncherUpdateOverlay.tsx:46–72`. Validar editor aberto, encerramento e falha de rede, sem interromper o trabalho.
- **Consistência.** Reaproveitar o diálogo nativo de fechamento sem salvar, a busca nomeada da biblioteca, os anúncios da paleta de comandos e de Configurações e os estados selecionados de Pós-produção. Testar salvar, cancelar e recuperar após erro com várias cenas abertas.
- **Contraste e foco.** No painel escuro #202023, texto principal e secundário calculam 14,49:1 e 7,18:1. A borda #39393a atinge apenas 1,41:1. Onde ela for a única pista de interação, reforçar o limite. Meta de 3:1 para indicadores essenciais e foco, 4,5:1 para texto comum. Conferir cores efetivas em repouso, foco, hover e seleção.
- **Cobertura.** Repetir em Windows e Linux, temas claro e escuro, 1280 × 720 e 1920 × 1080, escala de 100% e 150%. Percorrer criação → desenho → animação → salvar → reabrir → exportar com mouse, teclado e mesa. Verificar movimento reduzido e leitor de tela. Registrar versão, escala, dispositivo, resultado esperado, resultado observado e evidência por falha.

Esta revisão consolida achados e critérios de aceite. O teste de regressão de exportação cobre hover. A confirmação por toque e os demais critérios de interação seguem no roteiro.
