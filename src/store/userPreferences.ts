
export const USER_PREFS_KEY = 'celsketch_user_prefs';

export function loadUserPrefs(): Record<string, any> {
  try {
    const raw = localStorage.getItem(USER_PREFS_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

export const savedPrefs = loadUserPrefs();

export const PREF_KEYS = [
  'onionSkin',
  'onionPrev',
  'onionNext',
  'brushSmoothing',
  'brushSize',
  'brushMinSize',
  'brushOpacity', 'bucketOpacity',
  'eraserSize',
  'eraserMinSize',
  'eraserOpacity',
  'eraserPreset',
  'textFontFamily',
  'textFontSize',
  'textBold',
  'textItalic',
  'usePressure',
  'activeBrushPreset',
  'activeColor',
  'secondaryColor',
  'recentColors',
  'lastSelectionTool',
  'lastShapeTool',
  'lastFillTool',
  'shapeFilled',
  'polygonSides',
  'bucketReference',
  'bucketTolerance',
  'wandExpand', 'wandCloseGap', 'bucketExpand',
  'bucketCloseGap',
  'bucketBehind',
  'encloseMode',
  'encloseBridgeLines',
  'encloseAutoRescueGap',
  'liquifyMode',
  'liquifySize',
  'liquifyStrength',
  'showGrid',
  'showCameraFrame',
  'lightTable',
  'loopPlayback',
  'timelineCellWidth',
  'autoSaveEnabled',
  'autoSaveIntervalSec',
  'timelapseRootDir',
  'performanceMode',
  'customGraphics',
  'showBrushSizeHud'
] as const;
