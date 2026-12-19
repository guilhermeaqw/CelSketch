function completeReport(report, { lastSavedPayload, lastExportedGifBytes, copies }) {
  const savedBytes = lastSavedPayload instanceof Uint8Array ? lastSavedPayload : null;
  report.zipCodec = {
    savedAsBinary: Boolean(savedBytes),
    isValidZipHeader: Boolean(
      savedBytes &&
        savedBytes.length > 40 &&
        savedBytes[0] === 0x50 &&
        savedBytes[1] === 0x4b &&
        savedBytes[2] === 0x03 &&
        savedBytes[3] === 0x04
    ),
    byteLength: savedBytes ? savedBytes.length : 0
  };

  report.gifExport = {
    exported: Boolean(lastExportedGifBytes && lastExportedGifBytes.length > 64),
    isValidGif89a: Boolean(
      lastExportedGifBytes &&
        lastExportedGifBytes.length > 64 &&
        String.fromCharCode(...lastExportedGifBytes.slice(0, 6)) === 'GIF89a'
    ),
    byteLength: lastExportedGifBytes ? lastExportedGifBytes.length : 0
  };

  report.copies=copies;
  const checks = {
    copies: copies.join(',')==='png,jpeg,psd', errors: report.errors.length === 0,
    ...Object.fromEntries(Object.entries(report.launcher).map(([k, v]) => ['launcher.' + k, Boolean(v)])),
    ...Object.fromEntries(Object.entries(report.editor).map(([k, v]) => ['editor.' + k, Boolean(v)])),
    gif: report.gifExport.isValidGif89a, zip: report.zipCodec.isValidZipHeader,
    webgl: report.webglBenchmark.hasWebGL2,
    ...Object.fromEntries(Object.entries(report.reference).map(([k, v]) => ['reference.' + k, Boolean(v)]))
  };
  report.failed = Object.keys(checks).filter(k => !checks[k]);
  report.ok =
    copies.join(',')==='png,jpeg,psd' &&
    report.errors.length === 0 &&
    report.launcher.hasTitle &&
    report.launcher.hasOpenBtn &&
    report.launcher.hasHeroCard &&
    report.launcher.hasTabs &&
    report.editor.postProcessOpened &&
    report.editor.blurModalOpened &&
    report.editor.hsvModalOpened &&
    report.editor.levelsModalOpened &&
    report.editor.settingsOpened &&
    report.editor.recPopoverOpen &&
    report.editor.guiasPopoverOpen &&
    report.editor.brushHudVisible &&
    report.editor.hasGroupedTools &&
    report.editor.shapesFlyoutHasNewTools &&
    report.editor.lastLayerDeleteUndo &&
    report.editor.insertedAboveActive &&
    report.editor.clipMaskToggled &&
    report.editor.clipMaskVisualFeedback &&
    report.editor.contextMenuHasMerge &&
    report.editor.mergedSelectedOk &&
    report.editor.liquifyWorked &&
    report.editor.fillFlyoutHasEnclose &&
    report.editor.encloseFillOnEmptyLayerWorked &&
    report.editor.encloseFillOpenGapWorked &&
    report.editor.oneClickSilhouetteWorked &&
    report.editor.smartFillBrushWorked &&
    report.editor.deleteAndRefillWorked &&
    report.editor.specificLayerRefWorked &&
    report.editor.notesChecklistWorked &&
    report.editor.notesDockedMultiChecklistWorked &&
    report.editor.welcomeCleanSidebar &&
    report.editor.newProjectModalOpened &&
    report.editor.perSceneRefBoardIsolated &&
    report.editor.radialWorked &&
    report.editor.illustrationWorked &&
    report.editor.gifOptSliderWorked &&
    report.gifExport.isValidGif89a &&
    report.editor.timelineVirtualized &&
    report.zipCodec.isValidZipHeader &&
    report.webglBenchmark.hasWebGL2 &&
    report.reference.rendered &&
    report.reference.hasRotateHandle &&
    report.reference.flippedWithF1 &&
    report.reference.rotated15 &&
    report.reference.resetRot0 &&
    report.reference.decodedGifFrames === 2 &&
    report.reference.groupCreated &&
    report.reference.groupDuplicated;
}

module.exports = { completeReport };
