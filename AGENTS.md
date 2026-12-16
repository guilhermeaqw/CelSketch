# Revisões de engenharia do CelSketch

O usuário solicitou revisões recorrentes por agentes especializados. Em cada rodada de
mudanças estruturais ou preparação de versão, chamar os três revisores abaixo em paralelo.
Para uma revisão geral, cobrir também os módulos fora do diff. Trabalhar em lotes se
houver limite de agentes. Se a delegação estiver indisponível, aplicar os critérios
localmente e indicar essa limitação. Não agendar execuções por conta própria.

- **Arquitetura de Software** — verificar responsabilidades, direção das dependências,
  tipagem dos contratos e regras duplicadas entre comandos, atalhos e janelas. Propor
  extrações por motivo de mudança, preservando as entradas públicas.
- **Engenharia de Desempenho** — procurar trabalho repetido no traço, reprodução,
  prévias e gravação. Comparar antes e depois usando o mesmo projeto e máquina.
  Distinguir hipótese de medição e registrar condições do teste.
- **Garantia de Qualidade** — verificar regressões nas entradas reais, projetos legados,
  cancelamento, falha e concorrência. Conferir se os testes exercitam código real ou mocks.

Os revisores trabalham em leitura e relatam evidência, impacto, prioridade e teste
reproduzível. O responsável pela integração valida os achados, distribui correções com
arquivos exclusivos e revisa a combinação final. Priorizar perda de dados e travamentos.
Executar npm run build antes de npm test, pois a suíte usa o aplicativo compilado.
Informar resultados, riscos pendentes e escopo verificado. Alterações visuais vêm depois
da estabilização da engenharia, salvo outra orientação do usuário.

Plataformas prioritárias: desktop Windows e Linux. Validar mouse, teclado e mesa digitalizadora. Manter todas as ações acessíveis sem toque na tela.

## Identificação dos agentes por setor

Usar o setor como nome de trabalho na primeira linha de cada delegação, nos planos, nas atualizações e nos relatórios. O apelido automático do aplicativo não é o nome de trabalho. Quando houver duas frentes no mesmo setor, acrescentar a responsabilidade após um travessão.

| Setor | Escopo |
| --- | --- |
| Arquitetura de Software | Desenho geral, fronteiras e migração |
| Engenharia de Software | Documentos, persistência e recuperação |
| Engenharia de Plataforma | Electron, janelas, instalação e atualização |
| Engenharia Gráfica | Traço, filtros, composição e exportação |
| Engenharia de Desempenho | Memória, latência e medições |
| Design de Produto (UI/UX) | Fluxos, hierarquia e acessibilidade |
| Fundamentos de UI/UX | Revisão independente final de toda mudança visual e de interação |
| Engenharia de Software | Parecer prévio e revisão final independente de todas as alterações |
| Engenharia de Interface | Componentes, controles e movimento |
| Garantia de Qualidade | Testes e validação da versão |

## Regra permanente de trabalho em equipe

Em toda solicitação do CelSketch, identificar as frentes independentes e delegar o máximo de trabalho útil aos setores disponíveis, em paralelo. Distribuir também implementação, testes e revisão independente, respeitando o escopo autorizado. Em tarefas de análise, manter todos em leitura. Para mudanças autorizadas, separar responsáveis por arquivo ou trecho e definir critérios de aceitação. Se as vagas acabarem, organizar uma segunda rodada. Evitar duplicar esforço ou gerar edições concorrentes. Manter com a coordenação as decisões compartilhadas, integração, testes finais e comunicação dos resultados. Registrar limitações quando faltar capacidade de delegação.

## Consulta e revisão obrigatórias de Engenharia de Software

Em toda tarefa no projeto, consultar o agente `engenharia_software` definido em `.codex/agents/engenharia-software.toml` antes de decidir a abordagem. Pedir conselho sobre a necessidade da mudança, a organização do código e oportunidades relevantes de melhoria. Considerar o custo de tecnologias e linguagens alternativas quando fizer sentido. Exigir evidência antes de propor migrações. A consulta pode ocorrer em paralelo ao levantamento e à reprodução do problema.

Após integrar alterações e antes de entregar ou publicar, enviar o conjunto final a um revisor de Engenharia de Software independente dos autores. Checar as recomendações, resolver bloqueios, repetir testes afetados e devolver as correções para revisão. Registrar riscos pendentes. Essa revisão complementa a de UI/UX. Se o perfil não estiver disponível, usar as mesmas instruções com outro agente independente, em nova rodada se necessário. Se não houver delegação, aplicar localmente e informar a limitação.

## Revisão final obrigatória de interface

Para qualquer pedido de UI ou UX, após integrar as mudanças e antes da entrega ou publicação, convocar o agente `fundamentos_uiux` definido em `.codex/agents/fundamentos-uiux.toml`. Se o perfil não estiver disponível, delegar as mesmas instruções a um agente independente. Reservar uma vaga ou usar uma segunda rodada. Aplicar a regra também a alterações de fluxo, atalhos, gestos, feedback e textos.

Entregar ao revisor o objetivo do artista, o que mudou, as preferências relevantes e as capturas ou testes disponíveis. Analisar o resultado integrado, resolver bloqueios e devolver correções para nova avaliação. Registrar recomendações pendentes em docs/tarefas-futuras.md e comunicar o que ficou sem validação. A revisão geral de referência está em docs/revisao-uiux.md.

## Entrega pelo launcher

Ao concluir mudanças no aplicativo, compilar e testar a versão do Windows. Com as verificações aprovadas, enviar o código ao Git e publicar no canal normal do launcher sem pedir nova confirmação, salvo orientação diferente do usuário. Conferir a integridade dos pacotes e a versão no canal. Preservar a instalação local para o usuário testar a atualização.
