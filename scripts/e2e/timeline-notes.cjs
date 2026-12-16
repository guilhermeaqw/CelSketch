module.exports = async function checkTimelineAndNotes(sleep) {
  // Test Horizontal Timeline Virtualization with 600 frames!
  const timeline = document.querySelector('.timeline-pane');
  const counter = timeline.querySelector('.timeline-counter');
  const frameLabel = counter.textContent;
  if (!frameLabel.startsWith('Quadro ')) throw new Error('Expected frame number by default');
  counter.click();
  await sleep(40);
  if (!counter.textContent.includes(':')) throw new Error('Expected timecode');
  counter.click();
  await sleep(40);
  if (counter.textContent !== frameLabel) throw new Error('Counter changed the current frame');
  const onionButton = timeline.querySelector('button[title^="Onion Skin:"]');
  if (!timeline.querySelector('.timeline-onion-range')) onionButton.click();
  await sleep(40);
  const numberRect = timeline.querySelector('[data-current=true] .timeline-ruler-number').getBoundingClientRect();
  const onionRange = timeline.querySelector('.timeline-onion-range');
  if (!onionRange || numberRect.bottom > onionRange.getBoundingClientRect().top) {
    throw new Error('Onion skin overlaps frame numbers');
  }
  const triggers = Array.from(timeline.querySelectorAll('button[popovertarget]'));
  if (triggers.length !== 3) throw new Error('Missing timeline controls');
  for (const trigger of triggers) {
    const panel = document.getElementById(trigger.getAttribute('popovertarget'));
    if (panel.getClientRects().length) throw new Error('Timeline menu initially visible');
    trigger.click();
    await sleep(80);
    const rect = panel.getBoundingClientRect();
    const anchor = trigger.getBoundingClientRect();
    const verticalGap = Math.min(Math.abs(rect.bottom - anchor.top), Math.abs(rect.top - anchor.bottom));
    if (verticalGap > 5 || rect.right < anchor.left || rect.left > anchor.right) {
      throw new Error('Timeline menu detached from ' + trigger.textContent);
    }
    if (!panel.matches(':popover-open') || rect.width < 1 || rect.left < 0 ||
        rect.right > innerWidth || rect.top < 0 || rect.bottom > innerHeight) {
      throw new Error('Timeline menu outside viewport: ' + trigger.textContent);
    }
    trigger.click();
  }
  const fpsTrigger = triggers.find(button => button.textContent.includes('fps'));
  fpsTrigger.click();
  const totalInput = timeline.querySelector('[title="Total de Frames da Cena"] input');
  if (totalInput) {
    const nativeSetter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
    totalInput.focus();
    nativeSetter.call(totalInput, '600');
    totalInput.dispatchEvent(new Event('input', { bubbles: true }));
    totalInput.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    totalInput.blur();
    await sleep(250);
  }
  fpsTrigger.click();
  const renderedRulerFrames = document.querySelectorAll('[title^="Frame "]').length;

  // v1.8.0 + v1.8.2 Test 1: Docked Checklist & Anotações panel + Custom Categories + Multiple Checklists (Scene + Global scopes)
  let notesChecklistWorked = false;
  let notesDockedMultiChecklistWorked = false;
  const notesBtn = document.querySelector('[data-notes-btn="true"]');
  if (notesBtn) {
    document.querySelector('[data-notes-btn]').click();
    await sleep(160);
    const notesPanel = document.querySelector('[data-notes-panel="true"]');
    const isDockedInWorkspace = Boolean(notesPanel && notesPanel.closest('.workspace-main'));
    if(!notesPanel?.querySelector('[data-notes-textarea]'))throw Error('Notas sem editor de texto');
    notesPanel.querySelector('[data-notes-tasks]').click();
    await sleep(80);
    notesPanel.querySelector('[data-notes-filters]').click();
    await sleep(80);
    const taskInput = document.querySelector('[data-new-task-input="true"]');
    const addTaskBtn = document.querySelector('[data-add-task-btn="true"]');
    if (notesPanel && taskInput && addTaskBtn) {
      const nativeSetter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
      // Create custom category ("Personagem")
      const newCatBtn = document.querySelector('[data-new-category-btn="true"]');
      newCatBtn && newCatBtn.click();
      await sleep(60);
      const newCatInput = document.querySelector('[data-new-category-input="true"]');
      const saveCatBtn = document.querySelector('[data-save-category-btn="true"]');
      if (newCatInput && saveCatBtn) {
        nativeSetter.call(newCatInput, 'Personagem');
        newCatInput.dispatchEvent(new Event('input', { bubbles: true }));
        await sleep(30);
        saveCatBtn.click();
        await sleep(80);
      }
      const customCatCreated = /Personagem/.test(notesPanel.innerText);
      // Reset filter back to "Todas" so all checklists remain visible
      const allCatChip = document.querySelector('[data-category-chip="all"]');
      allCatChip && allCatChip.click();
      await sleep(50);

      // Create a second checklist ("Revisão Final")
      const newListBtn = document.querySelector('[data-new-checklist-btn="true"]');
      newListBtn && newListBtn.click();
      await sleep(60);
      const newListInput = document.querySelector('[data-new-checklist-input="true"]');
      const saveListBtn = document.querySelector('[data-save-checklist-btn="true"]');
      if (newListInput && saveListBtn) {
        nativeSetter.call(newListInput, 'Revisão Final');
        newListInput.dispatchEvent(new Event('input', { bubbles: true }));
        await sleep(30);
        saveListBtn.click();
        await sleep(80);
      }
      const multiChecklistCount = document.querySelectorAll('[data-checklist-group]').length;
      notesDockedMultiChecklistWorked = Boolean(
        isDockedInWorkspace && customCatCreated && multiChecklistCount >= 2
      );

      // Add and complete a task in Scene checklist
      const firstTaskInput = document.querySelector('[data-new-task-input="true"]');
      const firstAddBtn = document.querySelector('[data-add-task-btn="true"]');
      if (firstTaskInput && firstAddBtn) {
        nativeSetter.call(firstTaskInput, 'Limpar lineart do personagem');
        firstTaskInput.dispatchEvent(new Event('input', { bubbles: true }));
        await sleep(40);
        firstAddBtn.click();
        await sleep(100);
      }
      const todoItem = document.querySelector('[data-checklist-item="todo"]');
      const checkBtn = todoItem && todoItem.querySelector('button');
      checkBtn && checkBtn.click();
      await sleep(80);
      const doneItem = document.querySelector('[data-checklist-item="done"]');

      // Switch to Global tab and add a global task accessible from any scene!
      const globalTab = document.querySelector('[data-notes-tab="global"]');
      globalTab && globalTab.click();
      await sleep(80);
      const globalInput = document.querySelector('[data-new-task-input="true"]');
      const globalAddBtn = document.querySelector('[data-add-task-btn="true"]');
      if (globalInput && globalAddBtn) {
        nativeSetter.call(globalInput, 'Revisar paleta geral do episodio');
        globalInput.dispatchEvent(new Event('input', { bubbles: true }));
        await sleep(40);
        globalAddBtn.click();
        await sleep(80);
      }
      const globalTaskVisible = Boolean(document.querySelector('[data-checklist-item="todo"]'));
      // Switch back to Scene tab and verify our completed scene task is still there
      const sceneTab = document.querySelector('[data-notes-tab="scene"]');
      sceneTab && sceneTab.click();
      await sleep(80);
      const sceneTaskPersisted = Boolean(document.querySelector('[data-checklist-item="done"]'));
      notesChecklistWorked = Boolean(todoItem && doneItem && globalTaskVisible && sceneTaskPersisted);
    }
    // Close notes panel cleanly
    document.querySelector('[data-notes-btn]').click();
    await sleep(80);
  }

  // v1.8.0 Test 2: Per-Scene Reference Board isolation across scene tabs!
  let perSceneRefBoardIsolated = false;
  const refBtn = document.querySelector('[data-ref-btn="true"]');
  if (refBtn) {
    document.querySelector('[data-ref-btn]').click();
    await sleep(220);
    const addRefNoteBtn = document.querySelector('[data-ref-window] button[title="Adicionar Nota de Texto"]');
    if (addRefNoteBtn) {
      addRefNoteBtn.click();
      await sleep(220);
      const scene1RefCount = document.querySelectorAll('[data-ref-window] [data-ref-item]').length;
      // Create a new blank scene tab (+) -> opens NewProjectModal inside Editor, then create -> its Reference Board MUST start completely empty (0 items)!
      const newSceneBtn = document.querySelector('button[title*="Nova cena em nova aba"]');
      if (newSceneBtn) {
        newSceneBtn.click();
        await sleep(220);
        const createBtn2 = document.querySelector('[data-new-project-create="true"]');
        if (createBtn2) {
          createBtn2.click();
          await sleep(240);
        }
        const scene2RefCount = document.querySelectorAll('[data-ref-window] [data-ref-item]').length;
        // Switch back to Scene 1 tab -> its Reference Board MUST restore its 1 item!
        const sceneTabs = Array.from(document.querySelectorAll('.center-pane .scene-strip > .panel-tab'));
        if (sceneTabs.length >= 2) {
          sceneTabs[0].click();
          await sleep(240);
          const scene1RestoredCount = document.querySelectorAll('[data-ref-window] [data-ref-item]').length;
          perSceneRefBoardIsolated = scene1RefCount === 1 && scene2RefCount === 0 && scene1RestoredCount === 1;
        }
      }
    }
    document.querySelector('[data-ref-btn]').click();
    await sleep(80);
  }
  return {
    renderedRulerFrames,
    notesChecklistWorked,
    notesDockedMultiChecklistWorked,
    perSceneRefBoardIsolated
  };
};
